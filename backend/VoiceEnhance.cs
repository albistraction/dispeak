using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.WebSockets;
using System.Security.Cryptography;

namespace Circulo.Api;

/// Teto de sessões simultâneas de aprimoramento de voz no servidor (perfil
/// "Forte" — ver .claude/docs/arquitetura.md#aprimoramento-de-voz-no-backend-
/// perfil-forte). Cada sessão processa frames numa task dedicada
/// (`TaskCreationOptions.LongRunning`, ver `VoiceEnhanceRegistry.AcceptAsync`)
/// pra não competir com o ThreadPool do Kestrel — a inferência ONNX é
/// CPU-bound e cara (DeepFilterNet3 + Silero VAD a ~100 chamadas/segundo).
/// `VOICE_ENHANCE_MAX_SESSIONS` (padrão conservador: 8) calibra isso contra a
/// CPU real disponível em produção (Railway, vCPU compartilhada) — ver
/// Program.cs. Contador atômico simples: não há fila nem espera, uma
/// reserva que não cabe falha na hora (o cliente cai pro fallback local).
public sealed class VoiceEnhanceCapacityLimiter(int maxSessions)
{
    private int _reserved;
    public int MaxSessions { get; } = maxSessions;
    public int Reserved => Volatile.Read(ref _reserved);

    public bool TryReserve()
    {
        while (true)
        {
            var current = Volatile.Read(ref _reserved);
            if (current >= MaxSessions) return false;
            if (Interlocked.CompareExchange(ref _reserved, current + 1, current) == current) return true;
        }
    }

    /// Idempotente o bastante para nunca ficar negativo — chamar Release()
    /// mais vezes que TryReserve() nunca deveria acontecer (cada caminho de
    /// liberação em VoiceEnhanceRegistry é mutuamente exclusivo, ver
    /// PruneExpiredTickets/AcceptAsync), mas o Clamp é uma rede de segurança
    /// barata contra um bug futuro travar a capacidade em negativo pra sempre.
    public void Release()
    {
        while (true)
        {
            var current = Volatile.Read(ref _reserved);
            if (current <= 0) return;
            if (Interlocked.CompareExchange(ref _reserved, current - 1, current) == current) return;
        }
    }
}

/// Loop de processamento de UMA conexão de aprimoramento de voz — agrega os
/// dois processadores ONNX (um `DeepFilterNet3Processor`, um
/// `SileroVadProcessor`, ambos já por CONEXÃO) e lê frames binários do
/// WebSocket. Não possui estado de capacidade/registro: isso é
/// responsabilidade exclusiva de `VoiceEnhanceRegistry.AcceptAsync`, que
/// garante `try/finally` cobrindo todo o ciclo de vida (reserva de
/// capacidade, Dispose dos processadores, remoção do rastreamento interno) —
/// esta classe só processa frames até o socket fechar.
///
/// Protocolo binário (ver .claude/docs/arquitetura.md): 1 mensagem = 1 frame
/// de 20ms = cabeçalho de 8 bytes (uint32 sequence + uint32 timestampMs,
/// little-endian) + 1920 bytes PCM16LE mono 48kHz (960 amostras). O servidor
/// devolve o mesmo formato, ecoando sequence/timestampMs (o cliente usa isso
/// pra medir RTT) — separa as 960 amostras em 2 hops de 10ms/480 amostras pro
/// DF3, e passa as mesmas 480 amostras de cada hop pro VAD (que decide
/// internamente sua própria cadência, ver SileroVadProcessor).
public sealed class VoiceEnhanceSession(Guid roomId, Guid voiceSessionId, WebSocket socket, DeepFilterNet3Processor deepFilter, SileroVadProcessor vad, ILogger logger)
{
    // Abaixo deste limiar de probabilidade de fala, pula a inferência cara do
    // DF3 e devolve o hop original sem processar — otimização de CPU real em
    // silêncio (o alvo documentado no plano aprovado). Heurística simples
    // (limiar fixo, sem histerese/hold como o gate local em voice-settings.ts)
    // — pode cortar a primeira fração de uma palavra se a decisão do VAD
    // chegar atrasada por um hop; aceitável porque o pior caso é indistinguível
    // do comportamento do fallback local (que também tem um gate).
    private const float SpeechGateThreshold = 0.3f;
    private const int LatencySampleEvery = 50; // loga 1 em 50 frames (a cada ~1s a 20ms/frame)
    private readonly List<double> _latenciesMs = new(LatencySampleEvery);

    /// Sequência reservada de "mensagem de controle" do servidor pro cliente
    /// (nunca enviada pelo cliente) — usada só pelo aviso de drenagem
    /// graciosa (ver VoiceEnhanceRegistry.PrepareForShutdownAsync). Mensagem
    /// de controle = só o cabeçalho (8 bytes), sem payload PCM.
    public const uint ControlSequence = 0xFFFFFFFF;

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        var buffer = new byte[4096];
        try
        {
            while (socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
            {
                using var messageStream = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await socket.ReceiveAsync(buffer, cancellationToken);
                    if (result.MessageType == WebSocketMessageType.Close) return;
                    if (result.MessageType != WebSocketMessageType.Binary) break;
                    await messageStream.WriteAsync(buffer.AsMemory(0, result.Count), cancellationToken);
                } while (!result.EndOfMessage);

                // Mensagem malformada (tamanho errado) é descartada em
                // silêncio — NUNCA loga o conteúdo recebido, nem o tamanho
                // exato (poderia vazar padrão de fala/silêncio indiretamente).
                if (result.MessageType != WebSocketMessageType.Binary || messageStream.Length != VoiceEnhanceDsp.FrameTotalBytes) continue;

                var message = messageStream.ToArray();
                var sequence = BinaryPrimitives.ReadUInt32LittleEndian(message.AsSpan(0, 4));
                var timestampMs = BinaryPrimitives.ReadUInt32LittleEndian(message.AsSpan(4, 4));
                var pcm = message.AsSpan(VoiceEnhanceDsp.FrameHeaderBytes);

                var stopwatch = Stopwatch.StartNew();
                var outputPcm = ProcessFrame(pcm);
                stopwatch.Stop();
                RecordLatency(stopwatch.Elapsed.TotalMilliseconds);

                var response = new byte[VoiceEnhanceDsp.FrameTotalBytes];
                BinaryPrimitives.WriteUInt32LittleEndian(response.AsSpan(0, 4), sequence);
                BinaryPrimitives.WriteUInt32LittleEndian(response.AsSpan(4, 4), timestampMs);
                outputPcm.CopyTo(response.AsSpan(VoiceEnhanceDsp.FrameHeaderBytes));
                await socket.SendAsync(response, WebSocketMessageType.Binary, true, cancellationToken);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
        catch (WebSocketException error)
        {
            logger.LogInformation(error, "Aprimoramento de voz: WebSocket encerrado de forma anormal (sala {RoomId}, sessão {SessionId})", roomId, voiceSessionId);
        }
    }

    private byte[] ProcessFrame(ReadOnlySpan<byte> pcm1920)
    {
        var hop1Bytes = pcm1920[..(VoiceEnhanceDsp.HopSize * 2)];
        var hop2Bytes = pcm1920[(VoiceEnhanceDsp.HopSize * 2)..];
        var hop1 = new float[VoiceEnhanceDsp.HopSize];
        var hop2 = new float[VoiceEnhanceDsp.HopSize];
        VoiceEnhanceDsp.DecodePcm16(hop1Bytes, hop1);
        VoiceEnhanceDsp.DecodePcm16(hop2Bytes, hop2);

        var out1 = ProcessHopWithGate(hop1);
        var out2 = ProcessHopWithGate(hop2);

        var output = new byte[VoiceEnhanceDsp.FramePcmBytes];
        VoiceEnhanceDsp.EncodePcm16(out1, output.AsSpan(0, VoiceEnhanceDsp.HopSize * 2));
        VoiceEnhanceDsp.EncodePcm16(out2, output.AsSpan(VoiceEnhanceDsp.HopSize * 2));
        return output;
    }

    private float[] ProcessHopWithGate(float[] hop480)
    {
        // O VAD roda SEMPRE (alimenta seu próprio buffer de 512@16kHz,
        // cadência independente do hop de 10ms — ver SileroVadProcessor) para
        // nunca perder amostras de decisão, mesmo quando o resultado decide
        // pular o DF3 abaixo.
        var speechProbability = vad.SpeechProbability(hop480);
        if (speechProbability < SpeechGateThreshold) return hop480; // silêncio: devolve o hop original, sem rodar a inferência cara do DF3
        return deepFilter.ProcessHop(hop480);
    }

    private void RecordLatency(double elapsedMs)
    {
        _latenciesMs.Add(elapsedMs);
        if (_latenciesMs.Count < LatencySampleEvery) return;
        var sorted = _latenciesMs.OrderBy(value => value).ToArray();
        var p50 = sorted[sorted.Length / 2];
        var p95 = sorted[(int)(sorted.Length * 0.95)];
        logger.LogInformation("Aprimoramento de voz: {Count} frames processados, latência p50={P50Ms:F1}ms p95={P95Ms:F1}ms (sala {RoomId}, sessão {SessionId})", sorted.Length, p50, p95, roomId, voiceSessionId);
        _latenciesMs.Clear();
    }

    /// Envia a mensagem de controle de "degradando" (ver
    /// VoiceEnhanceRegistry.PrepareForShutdownAsync) — mesmo cabeçalho de 8
    /// bytes do protocolo normal, mas com `sequence = ControlSequence` e sem
    /// payload PCM; o cliente reconhece esse formato e cai pro fallback local
    /// antes do servidor fechar o socket de verdade.
    public static Task SendDegradingAsync(WebSocket socket, CancellationToken cancellationToken)
    {
        var header = new byte[VoiceEnhanceDsp.FrameHeaderBytes];
        BinaryPrimitives.WriteUInt32LittleEndian(header.AsSpan(0, 4), ControlSequence);
        return socket.SendAsync(header, WebSocketMessageType.Binary, true, cancellationToken);
    }
}

/// Emissão/consumo de ticket de uso único + roteamento da conexão de
/// aprimoramento de voz. Reaproveita `VoiceSignalingRegistry` só pra
/// confirmar que o `sessionId` informado é uma sessão de sinalização de voz
/// ativa na sala (nunca duplica o roster). Diferente de
/// `VoiceSignalingRegistry`, não há "vaga adormecida"/retomada: é um pipe
/// privado 1:1 por conexão, uma queda nunca afeta terceiros (a malha WebRTC
/// continua intocada) — o cliente simplesmente pede um ticket novo e
/// reconecta, ou degrada pro processamento local.
public sealed class VoiceEnhanceRegistry(VoiceSignalingRegistry signaling, VoiceEnhanceCapacityLimiter limiter, ILogger<VoiceEnhanceRegistry> logger)
{
    private const int TicketTtlSeconds = 20;
    public const int DrainingCloseCode = 4012; // diferente de 4009 (sinalização) e 4004/4010/4011 já usados por VoiceSignalingRegistry

    // Seam só para teste: encolhe o TTL do ticket sem esperar os 20s reais
    // (mesmo padrão de VoiceSignalingRegistry.LingerGraceOverrideForTests).
    // Zero (padrão) = comportamento de produção inalterado.
    internal TimeSpan TicketTtlOverrideForTests { private get; set; } = TimeSpan.Zero;
    private TimeSpan EffectiveTicketTtl => TicketTtlOverrideForTests > TimeSpan.Zero ? TicketTtlOverrideForTests : TimeSpan.FromSeconds(TicketTtlSeconds);

    public enum TicketOutcome { Issued, SessionNaoAtiva, CapacidadeEsgotada }
    public sealed record TicketResult(TicketOutcome Outcome, string? Token = null, int ExpiresInMs = 0);

    private sealed record PendingTicket(Guid RoomId, Guid VoiceSessionId, Guid UserId, DateTimeOffset ExpiresAt);
    private readonly ConcurrentDictionary<string, PendingTicket> _tickets = new(StringComparer.Ordinal);
    // Sessões FISICAMENTE conectadas a este processo — só pra alcançar com o
    // aviso de drenagem graciosa (ver PrepareForShutdownAsync). Não é um
    // roster (nada é consultado por sala/usuário aqui, diferente de
    // VoiceSignalingRegistry._rooms); a chave é o sessionId de sinalização de
    // voz, que identifica 1 conexão de aprimoramento por vez na prática.
    private readonly ConcurrentDictionary<Guid, WebSocket> _activeSockets = new();
    private volatile bool _draining;
    public bool IsDraining => _draining;

    /// Emite um ticket de uso único (TTL curto) depois de confirmar que
    /// `voiceSessionId` é uma sessão de sinalização de voz ativa do MESMO
    /// usuário nesta sala, e reservar uma vaga de capacidade. A reserva
    /// acontece AQUI (na emissão), não só quando o WebSocket conecta — isso
    /// evita que tickets emitidos em excesso (e nunca usados) furem o teto;
    /// `PruneExpiredTickets` libera a reserva de qualquer ticket que expirar
    /// sem ser consumido.
    public async Task<TicketResult> CreateTicketAsync(Guid roomId, Guid voiceSessionId, Guid userId, CancellationToken cancellationToken)
    {
        PruneExpiredTickets();
        if (!await signaling.IsSessionActiveInRoomAsync(roomId, voiceSessionId, userId, cancellationToken))
            return new TicketResult(TicketOutcome.SessionNaoAtiva);
        if (!limiter.TryReserve()) return new TicketResult(TicketOutcome.CapacidadeEsgotada);

        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var ttl = EffectiveTicketTtl;
        _tickets[token] = new PendingTicket(roomId, voiceSessionId, userId, DateTimeOffset.UtcNow.Add(ttl));
        return new TicketResult(TicketOutcome.Issued, token, (int)ttl.TotalMilliseconds);
    }

    /// Consumo atômico e de uso único: uma vez removido do dicionário, nunca
    /// mais pode ser resgatado — nem por uma segunda tentativa concorrente
    /// com o mesmo token.
    internal bool TryConsumeTicket(string token, Guid roomId, out Guid voiceSessionId)
    {
        PruneExpiredTickets();
        voiceSessionId = Guid.Empty;
        if (!_tickets.TryRemove(token, out var ticket) || ticket.RoomId != roomId || ticket.ExpiresAt <= DateTimeOffset.UtcNow) return false;
        voiceSessionId = ticket.VoiceSessionId;
        return true;
    }

    /// Libera a reserva de capacidade de qualquer ticket emitido e nunca
    /// consumido dentro do TTL — sem isso, um cliente que pede ticket e nunca
    /// abre o WebSocket (aba fechada, rede caiu antes do upgrade) prenderia
    /// aquela vaga pra sempre.
    private void PruneExpiredTickets()
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var (token, ticket) in _tickets)
        {
            if (ticket.ExpiresAt > now) continue;
            if (_tickets.TryRemove(token, out _)) limiter.Release();
        }
    }

    public async Task AcceptAsync(Guid roomId, string token, HttpContext context)
    {
        if (!TryConsumeTicket(token, roomId, out var voiceSessionId))
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }
        if (_draining)
        {
            // O ticket já reservou uma vaga de capacidade na emissão — como
            // esta conexão nunca vai abrir, devolve a vaga antes de rejeitar.
            limiter.Release();
            context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            return;
        }

        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        _activeSockets[voiceSessionId] = socket;
        // CPU-bound a ~100 chamadas/segundo: roda numa thread dedicada em vez
        // do ThreadPool do Kestrel (ver .claude/docs/arquitetura.md) — sem
        // isso, sessões de aprimoramento de voz competiriam por threads do
        // pool com o resto da API sob carga.
        var modelsPath = Path.Combine(AppContext.BaseDirectory, "VoiceEnhanceModels");
        using var deepFilter = new DeepFilterNet3Processor(Path.Combine(modelsPath, "deepfilter.onnx"));
        using var vad = new SileroVadProcessor(Path.Combine(modelsPath, "silero_vad.onnx"));
        var session = new VoiceEnhanceSession(roomId, voiceSessionId, socket, deepFilter, vad, logger);
        try
        {
            await Task.Factory.StartNew(
                () => session.RunAsync(context.RequestAborted),
                context.RequestAborted, TaskCreationOptions.LongRunning, TaskScheduler.Default).Unwrap();
        }
        finally
        {
            // try/finally cobre todo o ciclo de vida: libera a vaga de
            // capacidade, remove do rastreamento de drenagem — Dispose dos
            // processadores é feito pelo `using` acima, que corre mesmo se
            // RunAsync lançar. Pipe privado 1:1: nenhuma "vaga adormecida",
            // nenhum aviso a terceiros — uma queda aqui nunca afeta a malha
            // WebRTC P2P ou outros participantes.
            _activeSockets.TryRemove(voiceSessionId, out _);
            limiter.Release();
        }
    }

    /// Espelha `VoiceSignalingHostedService`/`VoiceSignalingRegistry.PrepareForShutdownAsync`
    /// (ver VoiceSignaling.cs:1134-1151) — avisa as sessões conectadas
    /// (mensagem de controle binária, ver `VoiceEnhanceSession.SendDegradingAsync`),
    /// espera `drainDelay` e só então fecha os sockets com um código dedicado.
    public async Task PrepareForShutdownAsync(TimeSpan drainDelay, CancellationToken cancellationToken)
    {
        _draining = true;
        var sockets = _activeSockets.Values.Where(socket => socket.State == WebSocketState.Open).ToArray();
        if (sockets.Length == 0) return;
        logger.LogInformation("Aprimoramento de voz: encerramento gracioso, avisando {Count} sessões conectadas", sockets.Length);
        await Task.WhenAll(sockets.Select(socket => TrySendDegradingAsync(socket, cancellationToken)));
        try { await Task.Delay(drainDelay, cancellationToken); } catch (OperationCanceledException) { }
        await Task.WhenAll(sockets.Select(async socket =>
        {
            if (socket.State != WebSocketState.Open) return;
            try { await socket.CloseOutputAsync((WebSocketCloseStatus)DrainingCloseCode, "Encerramento gracioso", CancellationToken.None); }
            catch (WebSocketException) { }
            catch (ObjectDisposedException) { }
        }));
    }

    private static async Task TrySendDegradingAsync(WebSocket socket, CancellationToken cancellationToken)
    {
        try { await VoiceEnhanceSession.SendDegradingAsync(socket, cancellationToken); }
        catch (WebSocketException) { }
        catch (ObjectDisposedException) { }
    }
}

/// Dá tempo real ao processo para avisar sessões de aprimoramento de voz
/// conectadas antes do host fechar os sockets — mesmo espírito de
/// `VoiceSignalingHostedService` (VoiceSignaling.cs:1134-1151), espelhado
/// aqui porque é um registry/protocolo separado.
public sealed class VoiceEnhanceHostedService(VoiceEnhanceRegistry enhance, ILogger<VoiceEnhanceHostedService> logger) : IHostedService
{
    private static readonly TimeSpan DrainDelay = TimeSpan.FromSeconds(3);

    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        logger.LogInformation("Encerramento gracioso do backend iniciado; drenando aprimoramento de voz por {Seconds}s", DrainDelay.TotalSeconds);
        try { await enhance.PrepareForShutdownAsync(DrainDelay, cancellationToken); }
        catch (Exception error) { logger.LogWarning(error, "Falha ao drenar aprimoramento de voz no encerramento; prosseguindo com o shutdown."); }
    }
}

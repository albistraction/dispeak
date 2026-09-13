using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

// Só para os testes concorrentes de retomada de sessão (RunAsync/
// TryClaimLingeringSeat) — exercitá-los de ponta a ponta exige um WebSocket
// falso e um jeito de invocar a mesma via interna que AcceptAsync usa, sem
// depender de HttpContext/TestServer real. Nenhum outro tipo interno do
// backend é exposto além dos dois usados por VoiceSignalingTests.cs.
[assembly: InternalsVisibleTo("Circulo.Api.Tests")]

namespace Circulo.Api;

public sealed class VoiceSignalingRegistry(ILogger<VoiceSignalingRegistry> logger)
{
    // Depois de uma queda de WebSocket, a vaga do participante fica "adormecida"
    // por essa janela: nem removida da sala (então ninguém recebe peer_left),
    // nem descartada. Se a mesma conta reconectar com o mesmo sessionId dentro
    // da janela (ver CreateTicket/resumeSessionId), o socket é só trocado por
    // baixo (Client.Rebind) e a malha WebRTC dos demais participantes nunca
    // fica sabendo que algo caiu — o RTCPeerConnection deles nunca foi tocado.
    // Um pouco maior que a janela de tolerância do cliente (12s) para sobrar
    // margem de rede no round-trip do resume.
    private const int LingerGraceSeconds = 15;

    public sealed record SignalingTicket(string Token, Guid SessionId);
    internal sealed record Ticket(Guid ChannelId, Guid SessionId, Guid UserId, string DisplayName, string? AvatarUrl, string AccentColor, DateTimeOffset ExpiresAt);
    private sealed record LingeringSeat(Guid ChannelId, Guid UserId, Client Client, CancellationTokenSource Cts, long GenerationAtLinger);
    private sealed class Client(Guid sessionId, Guid userId, string displayName, string? avatarUrl, string accentColor, WebSocket socket)
    {
        private readonly long _joinedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private long _lastSeen = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private int _level;
        private int _muted;
        private int _outputMuted;
        private int _screenSharing;
        private int _syncSession;

        public Guid SessionId { get; } = sessionId;
        public Guid UserId { get; } = userId;
        public string DisplayName { get; } = displayName;
        public string? AvatarUrl { get; } = avatarUrl;
        public string AccentColor { get; } = accentColor;
        public WebSocket Socket { get; private set; } = socket;
        public SemaphoreSlim SendLock { get; } = new(1, 1);
        public long LastSeen => Interlocked.Read(ref _lastSeen);

        /// Troca o socket físico por baixo de uma sessão retomada — o
        /// RTCPeerConnection da malha WebRTC nos outros participantes nunca
        /// soube que este socket caiu, então não há nada para reconstruir ali.
        public void Rebind(WebSocket socket) => Socket = socket;

        public void UpdatePresence(int level, bool muted, bool outputMuted, bool screenSharing = false, bool syncSession = false)
        {
            Volatile.Write(ref _level, Math.Clamp(level, 0, 100));
            Volatile.Write(ref _muted, muted ? 1 : 0);
            Volatile.Write(ref _outputMuted, outputMuted ? 1 : 0);
            Volatile.Write(ref _screenSharing, screenSharing ? 1 : 0);
            Volatile.Write(ref _syncSession, syncSession ? 1 : 0);
            Interlocked.Exchange(ref _lastSeen, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        }

        public void MarkLeft() => Interlocked.Exchange(ref _lastSeen, 0);

        public VoicePresence Snapshot(Guid channelId) => new(
            channelId,
            UserId,
            DisplayName,
            Volatile.Read(ref _level),
            Volatile.Read(ref _muted) == 1,
            Volatile.Read(ref _outputMuted) == 1,
            DateTimeOffset.FromUnixTimeMilliseconds(_joinedAt),
            DateTimeOffset.FromUnixTimeMilliseconds(LastSeen),
            AvatarUrl,
            AccentColor,
            Volatile.Read(ref _screenSharing) == 1,
            Volatile.Read(ref _syncSession) == 1);
    }

    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<Guid, Client>> _rooms = new();
    private readonly ConcurrentDictionary<string, Ticket> _tickets = new();
    private readonly ConcurrentDictionary<Guid, LingeringSeat> _lingering = new();
    // Uma vaga adormecida só pode ser reivindicada por UM ticket — a reserva
    // acontece aqui, na emissão do ticket (CreateTicket), não na hora de
    // aceitar o WebSocket. Sem isso, dois pedidos concorrentes de ticket com
    // o mesmo resumeSessionId (duas abas, um retry disparado enquanto o
    // primeiro ainda está em voo) podiam os dois ver a vaga como disponível
    // via TryGetValue (leitura, não reivindicação) e receber o MESMO
    // sessionId — o segundo socket a abrir substituía o primeiro na sala sem
    // nenhum aviso. A chave aqui é o token do ticket (opaco, de uso único),
    // não o sessionId: só quem emitiu esse ticket específico pode consumir
    // esta reserva.
    private readonly ConcurrentDictionary<string, LingeringSeat> _reservedTickets = new();
    private readonly ConcurrentDictionary<Guid, long> _roomGeneration = new();
    private volatile bool _draining;

    /// Snapshot autoritativo (pelo WebSocket, não só pelo datachannel P2P) do
    /// estado atual da sessão de player sincronizado por sala — `Payload` nulo
    /// significa "nenhuma sessão ativa". `Version` deduplica/ordena mensagens
    /// atrasadas. Replicado a quem entra/retoma via `signal_ready`.
    private sealed record SyncSnapshot(long Version, JsonElement? Payload);
    private readonly ConcurrentDictionary<Guid, SyncSnapshot> _syncSnapshots = new();

    /// True a partir do início do graceful shutdown (ver Program.cs, hosted
    /// service de encerramento) — usado pelo healthcheck de prontidão para
    /// parar de anunciar esta réplica como pronta antes do balanceador enviar
    /// tráfego novo para um processo que já está saindo.
    public bool IsDraining => _draining;

    private long BumpGeneration(Guid channelId) => _roomGeneration.AddOrUpdate(channelId, 1, (_, value) => value + 1);
    private long CurrentGeneration(Guid channelId) => _roomGeneration.GetValueOrDefault(channelId);

    public SignalingTicket CreateTicket(Guid channelId, AppUser user, Guid? resumeSessionId = null)
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var expired in _tickets.Where(entry => entry.Value.ExpiresAt <= now).Select(entry => entry.Key))
            _tickets.TryRemove(expired, out _);

        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var expiresAt = now.AddSeconds(45);
        // A reivindicação da vaga adormecida acontece AQUI, de forma atômica
        // (TryRemove), não só na hora de abrir o WebSocket — é isso que
        // impede dois pedidos concorrentes de ticket com o mesmo
        // resumeSessionId de ganharem os dois o mesmo sessionId (só um
        // TryRemove pode ter sucesso para a mesma chave). Um pedido que
        // perde a corrida simplesmente recebe uma sessão nova, nunca a
        // mesma sessão de outro ticket.
        var sessionId = resumeSessionId is { } candidate && TryClaimLingeringSeat(candidate, channelId, user.Id, token, expiresAt)
            ? candidate
            : Guid.NewGuid();
        _tickets[token] = new Ticket(channelId, sessionId, user.Id, user.DisplayName, user.AvatarUrl, user.AccentColor, expiresAt);
        return new SignalingTicket(token, sessionId);
    }

    /// Tenta mover uma vaga adormecida de `_lingering` (chaveada por sessionId,
    /// visível para qualquer pedido de retomada) para `_reservedTickets`
    /// (chaveada pelo token opaco e de uso único deste ticket específico).
    /// Devolve false sem efeito colateral observável se a vaga não existir,
    /// já tiver sido reivindicada por outro ticket, ou pertencer a outra
    /// sala/conta (nesse último caso, devolve a vaga para `_lingering` —
    /// outro pedido legítimo ainda pode reivindicá-la).
    internal bool TryClaimLingeringSeat(Guid sessionId, Guid channelId, Guid userId, string token, DateTimeOffset ticketExpiresAt)
    {
        if (!_lingering.TryRemove(sessionId, out var seat)) return false;
        if (seat.ChannelId != channelId || seat.UserId != userId)
        {
            _lingering.TryAdd(sessionId, seat); // não é o dono — devolve a vaga em vez de descartar
            return false;
        }
        // A janela de 15s original (`LingerGraceSeconds`) não vale mais: a
        // partir daqui, o prazo é o do próprio ticket (45s) — se ninguém
        // abrir o WebSocket com ele, a vaga se torna definitiva quando o
        // ticket expiraria de qualquer forma.
        seat.Cts.Cancel();
        seat.Cts.Dispose();
        var reservationCts = new CancellationTokenSource();
        var reserved = seat with { Cts = reservationCts };
        _reservedTickets[token] = reserved;
        logger.LogInformation("Sinalização: ticket emitido reivindicou a vaga adormecida da sessão {SessionId} na sala {ChannelId}", sessionId, channelId);
        var delay = ticketExpiresAt - DateTimeOffset.UtcNow;
        _ = Task.Delay(delay < TimeSpan.Zero ? TimeSpan.Zero : delay, reservationCts.Token).ContinueWith(task =>
        {
            reservationCts.Dispose();
            if (task.IsCanceled) return Task.CompletedTask; // o ticket foi consumido a tempo (RunAsync já tratou o Rebind)
            if (!_reservedTickets.TryRemove(token, out _)) return Task.CompletedTask;
            if (!_rooms.TryGetValue(channelId, out var room) || !room.TryGetValue(reserved.Client.SessionId, out var stillThere) || !ReferenceEquals(stillThere, reserved.Client))
                return Task.CompletedTask;
            logger.LogInformation("Sinalização: ticket reservado para a sessão {SessionId} expirou sem abrir o WebSocket; removendo da sala {ChannelId}", sessionId, channelId);
            RemoveClient(channelId, room, reserved.Client);
            return BroadcastPeerLeftAsync(room, reserved.Client);
        }, TaskScheduler.Default);
        return true;
    }

    public IReadOnlyList<VoicePresence> ListPresence()
    {
        var cutoff = DateTimeOffset.UtcNow.AddSeconds(-6).ToUnixTimeMilliseconds();
        return _rooms
            .SelectMany(room => room.Value.Values.Select(client => (ChannelId: room.Key, Client: client)))
            .Where(entry => entry.Client.Socket.State == WebSocketState.Open && entry.Client.LastSeen >= cutoff)
            .GroupBy(entry => entry.Client.UserId)
            .Select(group => group.OrderByDescending(entry => entry.Client.LastSeen).First())
            .Select(entry => entry.Client.Snapshot(entry.ChannelId))
            .OrderBy(member => member.JoinedAt)
            .ToArray();
    }

    public bool UpdatePresence(Guid channelId, Guid userId, int level, bool muted, bool outputMuted, bool screenSharing = false, bool syncSession = false)
    {
        if (!_rooms.TryGetValue(channelId, out var room)) return false;
        var updated = false;
        foreach (var client in room.Values.Where(client => client.UserId == userId && client.Socket.State == WebSocketState.Open))
        {
            client.UpdatePresence(level, muted, outputMuted, screenSharing, syncSession);
            updated = true;
        }
        return updated;
    }

    public void MarkUserLeft(Guid userId)
    {
        foreach (var client in _rooms.Values.SelectMany(room => room.Values).Where(client => client.UserId == userId))
            client.MarkLeft();
    }

    public async Task CloseRoomAsync(Guid channelId)
    {
        foreach (var ticket in _tickets.Where(entry => entry.Value.ChannelId == channelId).Select(entry => entry.Key))
            _tickets.TryRemove(ticket, out _);
        foreach (var (sessionId, seat) in _lingering.Where(entry => entry.Value.ChannelId == channelId).ToArray())
            if (_lingering.TryRemove(sessionId, out var removed)) { removed.Cts.Cancel(); removed.Cts.Dispose(); }
        foreach (var (reservedToken, seat) in _reservedTickets.Where(entry => entry.Value.ChannelId == channelId).ToArray())
            if (_reservedTickets.TryRemove(reservedToken, out var removed)) { removed.Cts.Cancel(); removed.Cts.Dispose(); }
        _roomGeneration.TryRemove(channelId, out _);
        _syncSnapshots.TryRemove(channelId, out _);
        if (!_rooms.TryRemove(channelId, out var room)) return;
        foreach (var client in room.Values)
        {
            client.MarkLeft();
            if (client.Socket.State != WebSocketState.Open) continue;
            try { await client.Socket.CloseOutputAsync((WebSocketCloseStatus)4004, "Sala removida", CancellationToken.None); }
            catch (WebSocketException) { }
            finally { client.Socket.Abort(); }
        }
    }

    /// Aviso + drenagem graciosa num graceful shutdown do processo (deploy,
    /// escalonamento). Primeiro avisa todo mundo (`server_draining`, o
    /// cliente reconecta na hora, sem esperar backoff), dá `drainDelay` para
    /// o aviso realmente chegar antes de fechar os sockets com um código
    /// diferente de "sala removida" (4004) — o cliente trata isso como queda
    /// transitória e tenta reconectar normalmente contra a próxima réplica.
    public async Task PrepareForShutdownAsync(TimeSpan drainDelay, CancellationToken cancellationToken)
    {
        _draining = true;
        var clients = _rooms.Values.SelectMany(room => room.Values).Where(client => client.Socket.State == WebSocketState.Open).ToArray();
        if (clients.Length == 0) return;
        logger.LogInformation("Sinalização: encerramento gracioso, avisando {Count} clientes conectados", clients.Length);
        await Task.WhenAll(clients.Select(client => TrySendAsync(client, new { type = "server_draining" }, cancellationToken)));
        try { await Task.Delay(drainDelay, cancellationToken); } catch (OperationCanceledException) { }
        await Task.WhenAll(clients.Select(async client =>
        {
            if (client.Socket.State != WebSocketState.Open) return;
            try { await client.Socket.CloseOutputAsync((WebSocketCloseStatus)ServerDrainingCloseCode, "Encerramento gracioso", CancellationToken.None); }
            catch (WebSocketException) { }
            catch (ObjectDisposedException) { }
        }));
    }

    /// Código de fechamento fora da faixa padrão do RFC 6455 (privado,
    /// 4000-4999 como o 4004 já usado para "sala removida"). O cliente
    /// distingue os dois: 4004 é definitivo, este é transitório.
    public const int ServerDrainingCloseCode = 4009;

    private Ticket? ConsumeTicket(string token, Guid channelId)
    {
        if (!_tickets.TryRemove(token, out var ticket) || ticket.ChannelId != channelId || ticket.ExpiresAt <= DateTimeOffset.UtcNow)
            return null;
        return ticket;
    }

    public async Task AcceptAsync(Guid channelId, string token, HttpContext context)
    {
        var ticket = ConsumeTicket(token, channelId);
        if (ticket is null)
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }
        // Réplica saindo (deploy em andamento): recusa sessão nova em vez de
        // aceitar e derrubar de novo em segundos. O cliente trata como falha
        // transitória de sinalização e tenta de novo com backoff.
        if (_draining)
        {
            context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            return;
        }

        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        await RunAsync(channelId, ticket, token, socket, context.RequestAborted);
    }

    /// Seam só para teste: dirige um ciclo completo de RunAsync sem precisar de
    /// HttpContext/TestServer, mantendo `Ticket` privado (o teste nunca precisa
    /// nomear esse tipo). Usado para colocar uma vaga em `_lingering` do jeito
    /// real — através de uma queda abrupta de verdade, não manipulando estado
    /// privado por reflection.
    internal Task<Guid> Test_RunSessionAsync(Guid channelId, Guid userId, string displayName, WebSocket socket, CancellationToken cancellationToken)
    {
        var ticket = new Ticket(channelId, Guid.NewGuid(), userId, displayName, null, "#68806e", DateTimeOffset.UtcNow.AddSeconds(45));
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        return RunAsync(channelId, ticket, token, socket, cancellationToken).ContinueWith(_ => ticket.SessionId, TaskScheduler.Default);
    }

    /// Seam de teste irmã da acima: dirige RunAsync com um sessionId/token
    /// explícitos, para simular a retomada de uma reserva já feita via
    /// TryClaimLingeringSeat (a única forma de o teste controlar o mesmo par
    /// sessionId+token que uma retomada real usaria).
    internal Task Test_ResumeSessionAsync(Guid channelId, Guid sessionId, Guid userId, string displayName, string token, WebSocket socket, CancellationToken cancellationToken)
    {
        var ticket = new Ticket(channelId, sessionId, userId, displayName, null, "#68806e", DateTimeOffset.UtcNow.AddSeconds(45));
        return RunAsync(channelId, ticket, token, socket, cancellationToken);
    }

    internal async Task RunAsync(Guid channelId, Ticket ticket, string token, WebSocket socket, CancellationToken cancellationToken)
    {
        var room = _rooms.GetOrAdd(channelId, _ => new ConcurrentDictionary<Guid, Client>());
        // A reserva já foi decidida de forma atômica em CreateTicket
        // (TryClaimLingeringSeat) — aqui só se resgata o que ESTE token
        // específico reservou, chave que nenhum outro ticket concorrente
        // pode ter recebido. Não há mais nenhuma corrida possível aqui.
        var resumedSeat = _reservedTickets.TryRemove(token, out var seat) ? seat : null;
        Client current;
        if (resumedSeat is not null)
        {
            // Retomada: o mesmo objeto Client continua vivo (presença, nível de
            // fala e JoinedAt originais preservados), só o socket físico troca.
            // Ninguém que já tinha essa sessionId no roster precisa saber de nada.
            resumedSeat.Cts.Cancel();
            resumedSeat.Cts.Dispose();
            current = resumedSeat.Client;
            current.Rebind(socket);
            logger.LogInformation("Sinalização: {UserId} retomou a sessão {SessionId} na sala {ChannelId} sem reconstruir a malha", ticket.UserId, ticket.SessionId, channelId);
        }
        else
        {
            current = new Client(ticket.SessionId, ticket.UserId, ticket.DisplayName, ticket.AvatarUrl, ticket.AccentColor, socket);
            logger.LogInformation("Sinalização: {UserId} entrou na sala {ChannelId} (sessão {SessionId})", ticket.UserId, channelId, ticket.SessionId);
        }
        var peers = room.Values.Where(client => client.SessionId != current.SessionId && client.Socket.State == WebSocketState.Open).ToArray();
        room[current.SessionId] = current;
        if (resumedSeat is null) BumpGeneration(channelId);

        // O roster atual sempre vai só para quem (re)conectou agora — em uma
        // retomada, os demais nunca perderam essa sessionId do roster deles,
        // então não há nada para "reenviar" para o grupo.
        await SendAsync(current, new
        {
            type = "signal_ready",
            sessionId = current.SessionId,
            peers = peers.Select(peer =>
            {
                var presence = peer.Snapshot(channelId);
                return new
                {
                    sessionId = peer.SessionId,
                    userId = peer.UserId,
                    displayName = peer.DisplayName,
                    level = presence.Level,
                    muted = presence.Muted,
                    outputMuted = presence.OutputMuted,
                    avatarUrl = presence.AvatarUrl,
                    accentColor = presence.AccentColor,
                    joinedAt = presence.JoinedAt,
                    lastSeen = presence.LastSeen
                };
            }),
            // Snapshot autoritativo da sessão sincronizada, se houver uma
            // ativa — quem acabou de (re)conectar não precisa esperar a malha
            // WebRTC/datachannel se formar para saber que já existe um filme
            // rolando e onde ele está.
            syncState = _syncSnapshots.TryGetValue(channelId, out var syncSnapshot) ? syncSnapshot.Payload : null,
        }, cancellationToken);

        // Numa retomada, só reanuncia a chegada se o roster da sala mudou
        // enquanto a vaga estava adormecida (alguém entrou nesse meio-tempo e
        // nunca soube desta sessionId) — evita reofertar/renegociar à toa com
        // quem já tinha um RTCPeerConnection perfeitamente vivo com ela.
        var shouldAnnounceJoin = resumedSeat is null || CurrentGeneration(channelId) != resumedSeat.GenerationAtLinger;
        if (shouldAnnounceJoin)
        {
            foreach (var peer in peers)
            {
                var presence = current.Snapshot(channelId);
                await TrySendAsync(peer, new
                {
                    type = "peer_joined",
                    sessionId = current.SessionId,
                    userId = current.UserId,
                    displayName = current.DisplayName,
                    level = presence.Level,
                    muted = presence.Muted,
                    outputMuted = presence.OutputMuted,
                    avatarUrl = presence.AvatarUrl,
                    accentColor = presence.AccentColor,
                    joinedAt = presence.JoinedAt,
                    lastSeen = presence.LastSeen
                }, cancellationToken);
            }
        }

        var buffer = new byte[16 * 1024];
        var closedCleanly = false;
        try
        {
            while (socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
            {
                using var payload = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await socket.ReceiveAsync(buffer, cancellationToken);
                    if (result.MessageType == WebSocketMessageType.Close)
                    {
                        // Fechamento normal (o próprio cliente saiu da sala de
                        // propósito, ex.: botão de desligar, troca de canal) não
                        // deixa a vaga adormecida — os demais participantes devem
                        // ver a saída na hora, sem manter um RTCPeerConnection
                        // morto por até 15s. Qualquer outro motivo (queda de rede,
                        // aba suspensa, exceção abaixo) linga para dar chance de
                        // retomada sem reconstruir a malha.
                        // Só o 1000 (NormalClosure) explícito do próprio cliente
                        // conta como saída intencional. Um 1001 ("going away",
                        // enviado pelo navegador sozinho ao fechar/recarregar a
                        // aba) some da mesma forma que uma queda de rede aos
                        // olhos do servidor, então também linga — cobre o caso
                        // comum de um F5 acidental que a pessoa desfaz na hora.
                        closedCleanly = result.CloseStatus == WebSocketCloseStatus.NormalClosure;
                        return;
                    }
                    if (result.MessageType != WebSocketMessageType.Text) break;
                    await payload.WriteAsync(buffer.AsMemory(0, result.Count), cancellationToken);
                } while (!result.EndOfMessage);

                if (result.MessageType != WebSocketMessageType.Text || payload.Length > 256_000) continue;
                await RouteSignalAsync(channelId, room, current, Encoding.UTF8.GetString(payload.ToArray()), cancellationToken);
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException error) { logger.LogInformation(error, "WebSocket WebRTC encerrado de forma anormal para {UserId}", ticket.UserId); }
        catch (JsonException error) { logger.LogInformation(error, "Sinalização WebRTC inválida de {UserId}", ticket.UserId); }
        finally
        {
            if (closedCleanly)
            {
                logger.LogInformation("Sinalização: {UserId} saiu da sala {ChannelId} (sessão {SessionId})", current.UserId, channelId, current.SessionId);
                RemoveClient(channelId, room, current);
                await BroadcastPeerLeftAsync(room, current);
            }
            else
            {
                BeginLingerOrRemove(channelId, room, current);
            }
        }
    }

    private void RemoveClient(Guid channelId, ConcurrentDictionary<Guid, Client> room, Client client)
    {
        room.TryRemove(client.SessionId, out _);
        if (room.IsEmpty) _rooms.TryRemove(channelId, out _);
        BumpGeneration(channelId);
        client.SendLock.Dispose();
    }

    private static async Task BroadcastPeerLeftAsync(ConcurrentDictionary<Guid, Client> room, Client client)
    {
        foreach (var peer in room.Values.Where(other => other.Socket.State == WebSocketState.Open))
            await TrySendAsync(peer, new { type = "peer_left", sessionId = client.SessionId, userId = client.UserId }, CancellationToken.None);
    }

    /// Não remove a vaga na hora: dá LingerGraceSeconds para a mesma conta
    /// reconectar (ver CreateTicket/resumeSessionId) sem que ninguém mais na
    /// sala fique sabendo que algo caiu. Só depois da janela sem retomada é
    /// que a saída vira definitiva (peer_left de verdade).
    private void BeginLingerOrRemove(Guid channelId, ConcurrentDictionary<Guid, Client> room, Client client)
    {
        var cts = new CancellationTokenSource();
        var seat = new LingeringSeat(channelId, client.UserId, client, cts, CurrentGeneration(channelId));
        if (!_lingering.TryAdd(client.SessionId, seat))
        {
            // Já existe uma vaga adormecida para essa sessionId (não deveria
            // acontecer em uso normal) — não arrisca vazar o CancellationTokenSource novo.
            cts.Dispose();
            return;
        }
        logger.LogInformation("Sinalização: {UserId} caiu da sala {ChannelId} (sessão {SessionId}); aguardando reconexão por {Grace}s", client.UserId, channelId, client.SessionId, LingerGraceSeconds);
        _ = Task.Delay(TimeSpan.FromSeconds(LingerGraceSeconds), cts.Token).ContinueWith(task =>
        {
            cts.Dispose();
            if (task.IsCanceled) return Task.CompletedTask; // retomado dentro da janela
            if (!_lingering.TryRemove(client.SessionId, out _)) return Task.CompletedTask;
            // Só remove/anuncia se ninguém tomou essa mesma sessionId de volta por
            // outro caminho enquanto o timer corria (ver comentário em RunAsync
            // sobre a corrida entre CreateTicket e a expiração do linger).
            if (!room.TryGetValue(client.SessionId, out var stillThere) || !ReferenceEquals(stillThere, client)) return Task.CompletedTask;
            logger.LogInformation("Sinalização: {UserId} não reconectou a tempo; removendo da sala {ChannelId}", client.UserId, channelId);
            RemoveClient(channelId, room, client);
            return BroadcastPeerLeftAsync(room, client);
        }, TaskScheduler.Default);
    }

    private async Task RouteSignalAsync(Guid channelId, ConcurrentDictionary<Guid, Client> room, Client sender, string raw, CancellationToken cancellationToken)
    {
        using var document = JsonDocument.Parse(raw);
        var root = document.RootElement;
        var type = root.TryGetProperty("type", out var typeElement) ? typeElement.GetString() : null;
        if (type == "presence_update")
        {
            var level = root.TryGetProperty("level", out var levelElement) && levelElement.TryGetInt32(out var value) ? value : 0;
            var muted = root.TryGetProperty("muted", out var mutedElement) && mutedElement.ValueKind is JsonValueKind.True or JsonValueKind.False && mutedElement.GetBoolean();
            var outputMuted = root.TryGetProperty("outputMuted", out var outputMutedElement) && outputMutedElement.ValueKind is JsonValueKind.True or JsonValueKind.False && outputMutedElement.GetBoolean();
            var screenSharing = root.TryGetProperty("screenSharing", out var screenSharingElement) && screenSharingElement.ValueKind is JsonValueKind.True or JsonValueKind.False && screenSharingElement.GetBoolean();
            var syncSession = root.TryGetProperty("syncSession", out var syncSessionElement) && syncSessionElement.ValueKind is JsonValueKind.True or JsonValueKind.False && syncSessionElement.GetBoolean();
            sender.UpdatePresence(level, muted, outputMuted, screenSharing, syncSession);
            var presence = sender.Snapshot(channelId);
            var update = new
            {
                type = "presence_state",
                sessionId = sender.SessionId,
                userId = sender.UserId,
                displayName = sender.DisplayName,
                level = presence.Level,
                muted = presence.Muted,
                outputMuted = presence.OutputMuted,
                screenSharing = presence.ScreenSharing,
                syncSession = presence.SyncSession,
                avatarUrl = presence.AvatarUrl,
                accentColor = presence.AccentColor,
                joinedAt = presence.JoinedAt,
                lastSeen = presence.LastSeen
            };
            await Task.WhenAll(room.Values
                .Where(client => client.SessionId != sender.SessionId && client.Socket.State == WebSocketState.Open)
                .Select(client => TrySendAsync(client, update, cancellationToken)));
            return;
        }
        if (type == "media_stop")
        {
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : null;
            var streamId = root.TryGetProperty("streamId", out var streamElement) ? streamElement.GetString() : null;
            if (kind is not ("screen" or "camera") || string.IsNullOrWhiteSpace(streamId) || streamId.Length > 180) return;
            var update = new
            {
                type = "media_stop",
                senderSessionId = sender.SessionId,
                kind,
                streamId
            };
            await Task.WhenAll(room.Values
                .Where(client => client.SessionId != sender.SessionId && client.Socket.State == WebSocketState.Open)
                .Select(client => TrySendAsync(client, update, cancellationToken)));
            return;
        }
        if (type == "sfu_media_state")
        {
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : null;
            var streamId = root.TryGetProperty("streamId", out var streamElement) ? streamElement.GetString() : null;
            var active = root.TryGetProperty("active", out var activeElement) &&
                activeElement.ValueKind is JsonValueKind.True or JsonValueKind.False && activeElement.GetBoolean();
            if (kind != "screen" || string.IsNullOrWhiteSpace(streamId) || streamId.Length > 180) return;

            JsonElement? tracks = null;
            string? sfuSessionId = null;
            if (active)
            {
                sfuSessionId = root.TryGetProperty("sfuSessionId", out var sessionElement) ? sessionElement.GetString() : null;
                if (string.IsNullOrWhiteSpace(sfuSessionId) || sfuSessionId.Length > 180 ||
                    !root.TryGetProperty("sfuTracks", out var tracksElement) || tracksElement.ValueKind != JsonValueKind.Array ||
                    tracksElement.GetArrayLength() is < 1 or > 4)
                    return;

                foreach (var track in tracksElement.EnumerateArray())
                {
                    var trackSessionId = track.TryGetProperty("sessionId", out var trackSession) ? trackSession.GetString() : null;
                    var trackName = track.TryGetProperty("trackName", out var trackNameElement) ? trackNameElement.GetString() : null;
                    var trackKind = track.TryGetProperty("kind", out var trackKindElement) ? trackKindElement.GetString() : null;
                    if (trackSessionId != sfuSessionId || string.IsNullOrWhiteSpace(trackName) || trackName.Length > 160 ||
                        trackKind is not ("audio" or "video"))
                        return;
                }
                tracks = tracksElement.Clone();
            }

            var update = new
            {
                type = "sfu_media_state",
                senderSessionId = sender.SessionId,
                senderUserId = sender.UserId,
                displayName = sender.DisplayName,
                kind,
                active,
                streamId,
                sfuSessionId,
                sfuTracks = tracks
            };
            await Task.WhenAll(room.Values
                .Where(client => client.SessionId != sender.SessionId && client.Socket.State == WebSocketState.Open)
                .Select(client => TrySendAsync(client, update, cancellationToken)));
            return;
        }
        if (type == "sync_state")
        {
            // Plano de controle confiável pelo WebSocket (não só pelo
            // datachannel P2P): quem acabou de entrar/retomar recebe o
            // snapshot atual da sessão sincronizada em `signal_ready` sem
            // precisar esperar a malha WebRTC terminar de se formar. O
            // datachannel continua sendo o caminho rápido para a posição a
            // cada heartbeat; aqui só viaja o essencial para alguém entrar no
            // meio (início/fim, mídia atual, posição no instante do envio).
            // `version` deduplica/ordena: uma mensagem atrasada nunca
            // sobrescreve um estado mais novo já aplicado.
            var active = root.TryGetProperty("active", out var activeElement) &&
                activeElement.ValueKind is JsonValueKind.True or JsonValueKind.False && activeElement.GetBoolean();
            var version = root.TryGetProperty("version", out var versionElement) && versionElement.TryGetInt64(out var v) ? v : 0;
            var mediaUrl = active && root.TryGetProperty("mediaUrl", out var mediaUrlElement) ? mediaUrlElement.GetString() : null;
            var id = active && root.TryGetProperty("id", out var idElement) ? idElement.GetString() : null;
            if (active && (string.IsNullOrWhiteSpace(id) || id.Length > 100 || string.IsNullOrWhiteSpace(mediaUrl) || mediaUrl.Length > 2000)) return;

            var snapshot = new SyncSnapshot(version, active ? root.Clone() : null);
            _syncSnapshots.AddOrUpdate(channelId, snapshot, (_, existing) => version >= existing.Version ? snapshot : existing);

            var relay = new { type = "sync_state", senderSessionId = sender.SessionId, active, payload = active ? root.Clone() : (JsonElement?)null };
            await Task.WhenAll(room.Values
                .Where(client => client.SessionId != sender.SessionId && client.Socket.State == WebSocketState.Open)
                .Select(client => TrySendAsync(client, relay, cancellationToken)));
            return;
        }
        if (type is not ("offer" or "answer" or "ice_candidate")) return;
        if (!root.TryGetProperty("targetSessionId", out var targetElement) || !targetElement.TryGetGuid(out var targetSessionId)) return;
        if (!room.TryGetValue(targetSessionId, out var target) || target.Socket.State != WebSocketState.Open) return;

        object forwarded;
        if (type == "ice_candidate")
        {
            if (!root.TryGetProperty("candidate", out var candidate)) return;
            forwarded = new { type, senderSessionId = sender.SessionId, candidate = candidate.Clone() };
        }
        else
        {
            if (!root.TryGetProperty("description", out var description)) return;
            forwarded = new { type, senderSessionId = sender.SessionId, description = description.Clone() };
        }
        await SendAsync(target, forwarded, cancellationToken);
    }

    private static Task SendAsync(Client client, object message, CancellationToken cancellationToken) =>
        SendRawAsync(client, JsonSerializer.Serialize(message), cancellationToken);

    private static async Task TrySendAsync(Client client, object message, CancellationToken cancellationToken)
    {
        try { await SendAsync(client, message, cancellationToken); }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
        catch (ObjectDisposedException) { }
    }

    private static async Task SendRawAsync(Client client, string message, CancellationToken cancellationToken)
    {
        await client.SendLock.WaitAsync(cancellationToken);
        try
        {
            if (client.Socket.State == WebSocketState.Open)
                await client.Socket.SendAsync(Encoding.UTF8.GetBytes(message), WebSocketMessageType.Text, true, cancellationToken);
        }
        finally { client.SendLock.Release(); }
    }
}

/// Dá tempo real ao processo para avisar quem está em chamada antes do host
/// fechar os sockets — sem isso, um `docker stop`/redeploy do Railway derruba
/// todo mundo sem aviso e sem chance de reconectar a tempo de preservar áudio.
/// `StopAsync` é aguardado pelo host até `HostOptions.ShutdownTimeout`
/// (configurado em Program.cs) antes de matar o processo de vez.
public sealed class VoiceSignalingHostedService(VoiceSignalingRegistry signaling, ILogger<VoiceSignalingHostedService> logger) : IHostedService
{
    private static readonly TimeSpan DrainDelay = TimeSpan.FromSeconds(3);

    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        logger.LogInformation("Encerramento gracioso do backend iniciado; drenando sinalização de voz por {Seconds}s", DrainDelay.TotalSeconds);
        try { await signaling.PrepareForShutdownAsync(DrainDelay, cancellationToken); }
        catch (Exception error) { logger.LogWarning(error, "Falha ao drenar sinalização de voz no encerramento; prosseguindo com o shutdown."); }
    }
}

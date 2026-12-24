using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

// Só para os testes (RunAsync/CreateTicketAsync/etc. e os testes de
// integração cross-instância) — exercitá-los de ponta a ponta exige um
// WebSocket falso e um jeito de invocar as mesmas vias internas que
// AcceptAsync usa, sem depender de HttpContext/TestServer real.
[assembly: InternalsVisibleTo("Circulo.Api.Tests")]

namespace Circulo.Api;

/// Visão AGREGADA (não por-frame) do roster de voz, consumida por
/// WorkspaceRealtimeRegistry para alimentar a presença global da sidebar
/// (ver Program.cs) sem reintroduzir polling. Só dispara em transições que
/// importam pra quem está FORA da sala (entrar/sair, mudar mudo/surdo/tela/
/// sessão sincronizada ou começar/parar de falar) — nunca a cada amostra de
/// nível (80ms), que já é tempo real só dentro da própria sala via
/// presence_update/malha P2P.
public enum VoiceRosterChangeKind { Joined, Updated, Left }
// Revision é monotônica POR CANAL (ver VoiceSignalingRegistry.NextRosterRevision)
// — o consumidor (Program.cs) entrega em ordem estrita via um único leitor de
// Channel<T>, mas Revision existe como segunda linha de defesa: se um cliente
// já aplicou uma revisão maior (ex.: por um resync concorrente), ele descarta
// uma revisão menor que chegue atrasada em vez de regredir o estado exibido.
//
// Epoch identifica a ORIGEM da numeração (um valor por processo, ver
// VoiceSignalingRegistry.RosterEpoch). A revisão reinicia em 1 num restart ou
// deploy; sem a época, o cliente que já tinha visto a revisão 40 descartava os
// Joined/Left novos (1, 2, 3…) como "atrasados" e a sidebar congelava com
// fantasmas. Época diferente = numeração nova, nunca comparada com a antiga.
public sealed record VoiceRosterChange(VoiceRosterChangeKind Kind, VoicePresence Presence, long Revision, string Epoch = "");

public sealed class VoiceSignalingRegistry
{
    private readonly ILogger<VoiceSignalingRegistry> logger;
    private readonly IVoiceRealtimeBackplane _backplane;
    // Registrada uma única vez por instância (não por sala) — o handler
    // consulta `_rooms` (sessões FISICAMENTE conectadas a este processo) na
    // hora de cada evento para saber se precisa entregar algo localmente.
    private readonly IDisposable _backplaneSubscription;
    // Identifica esta réplica no roster global e no protocolo de
    // transferência de sessão — nunca exposto ao cliente, só entre instâncias.
    private readonly string _instanceId;

    // Depois de uma queda de WebSocket, a vaga do participante fica "adormecida"
    // por essa janela: nem removida do roster (então ninguém recebe peer_left),
    // nem descartada. Se a mesma conta reconectar com o mesmo sessionId dentro
    // da janela (ver CreateTicketAsync/resumeSessionId) — na MESMA instância
    // ou numa OUTRA — a sessão é retomada sem que a malha WebRTC dos demais
    // participantes fique sabendo que algo caiu.
    private const int LingerGraceSeconds = 75;
    // Seam só para teste: encolhe a janela de linger sem esperar 75s reais.
    // Zero (padrão) = comportamento de produção inalterado.
    internal TimeSpan LingerGraceOverrideForTests { private get; set; } = TimeSpan.Zero;
    private TimeSpan EffectiveLingerGrace => LingerGraceOverrideForTests > TimeSpan.Zero ? LingerGraceOverrideForTests : TimeSpan.FromSeconds(LingerGraceSeconds);
    // Uma vaga "claimed" (ticket de retomada já emitido — TryClaimLingeringSessionAsync
    // rodou) nunca tem `ExpiresAt` além do prazo original de linger (é sempre
    // min(resto do linger, TTL do ticket) — ver TryClaimLingeringSessionAsync),
    // então o timer antigo de linger e o teto da reivindicação vencem quase no
    // MESMO instante quando a retomada acontece perto do fim da janela. Isso
    // não deixa tempo real para o handshake do WebSocket (rede + backend, mais
    // lento desde a migração pro Railway) terminar de chegar a RunAsync/
    // TryTransferSessionAsync — o timer antigo removia a sessão "claimed" na
    // hora, publicando peer_left para uma retomada que ia se completar
    // instantes depois. Este é um prazo FIXO adicional (independente do TTL da
    // reivindicação), calibrado com folga sobre o próprio SOCKET_OPEN_TIMEOUT_MS
    // do cliente (10s, ver app/room-client.tsx) para dar tempo real ao
    // handshake antes de considerar a retomada abandonada de verdade.
    private const int ClaimHandshakeGraceSeconds = 15;
    internal TimeSpan ClaimHandshakeGraceOverrideForTests { private get; set; } = TimeSpan.Zero;
    private TimeSpan EffectiveClaimHandshakeGrace => ClaimHandshakeGraceOverrideForTests > TimeSpan.Zero ? ClaimHandshakeGraceOverrideForTests : TimeSpan.FromSeconds(ClaimHandshakeGraceSeconds);
    // TTL do arrendamento da sessão no roster global — precisa ser maior que
    // qualquer intervalo real de renovação; o cliente envia heartbeat a cada
    // 5s e mensagens de sinalização/presença também renovam o lease.
    private static readonly TimeSpan DefaultSessionLeaseTtl = TimeSpan.FromSeconds(30);
    // Seam só para teste: encolhe o lease para provar a detecção de lease
    // perdido (RenewSessionAsync == false) sem esperar 30s reais.
    internal TimeSpan SessionLeaseTtlOverrideForTests { private get; set; } = TimeSpan.Zero;
    private TimeSpan SessionLeaseTtl => SessionLeaseTtlOverrideForTests > TimeSpan.Zero ? SessionLeaseTtlOverrideForTests : DefaultSessionLeaseTtl;
    // Fechamento com este código = o lease desta sessão expirou no roster
    // global (o servidor já não a anuncia a ninguém). O cliente reconecta SEM
    // resumeSessionId e entra de novo como sessão nova (peer_joined/Joined),
    // em vez de seguir "conectado" e invisível para a sala.
    public const int SessionLostCloseCode = 4012;
    private const int TicketTtlSeconds = 45;
    private static readonly TimeSpan MaxSyncSnapshotAge = TimeSpan.FromHours(12);

    // RetryResume=true não é um ticket consumível: significa que outra
    // tentativa já reivindicou (`claimed`) a mesma sessão. O cliente espera a
    // tentativa em voo em vez de criar uma identidade paralela.
    public sealed record SignalingTicket(string Token, Guid SessionId, bool RetryResume = false);

    private sealed class Client(Guid sessionId, Guid userId, string displayName, string? avatarUrl, string accentColor, string platform, WebSocket socket)
    {
        private readonly long _joinedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private long _lastSeen = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private int _level;
        private int _muted;
        private int _outputMuted;
        private int _screenSharing;
        private int _syncSession;
        private int _syncSessionConductor;
        private int _transferredAway;
        private int _evicted;
        private long _generation;
        // Último estado "significativo" já entregue ao hub de workspace
        // (RosterChanged) — evita reenviar um evento global a cada amostra
        // de nível (80ms); só quando algo que a sidebar realmente mostra muda.
        private int _globalMuted;
        private int _globalOutputMuted;
        private int _globalScreenSharing;
        private int _globalSyncSession;
        private int _globalSyncSessionConductor;
        private int _globalSpeaking;

        public Guid SessionId { get; } = sessionId;
        public Guid UserId { get; } = userId;
        // Os três campos trocam juntos (uma referência só): quem lê nunca vê o nome novo com a foto antiga.
        private sealed record Identity(string DisplayName, string? AvatarUrl, string AccentColor);
        private Identity _identity = new(displayName, avatarUrl, accentColor);
        public string DisplayName => Volatile.Read(ref _identity).DisplayName;
        public string? AvatarUrl => Volatile.Read(ref _identity).AvatarUrl;
        public string AccentColor => Volatile.Read(ref _identity).AccentColor;
        /// false = nada mudou (editar só a bio ou o banner não gera evento de voz).
        public bool UpdateIdentity(string displayName, string? avatarUrl, string accentColor)
        {
            var next = new Identity(displayName, avatarUrl, accentColor);
            return Interlocked.Exchange(ref _identity, next) != next;
        }
        // "web" ou "desktop" — ver VoiceTicketRecord.Platform. Só usado para a
        // exclusividade cross-plataforma (EvictOtherPlatformSessionsAsync);
        // nunca para distinguir abas/dispositivos da MESMA plataforma, que
        // continuam coexistindo livremente.
        public string Platform { get; } = platform;
        private long _socketBinding = 1;
        public WebSocket Socket { get; private set; } = socket;
        public SemaphoreSlim SendLock { get; } = new(1, 1);
        public long LastSeen => Interlocked.Read(ref _lastSeen);
        public DateTimeOffset JoinedAt => DateTimeOffset.FromUnixTimeMilliseconds(_joinedAt);
        public long Generation => Interlocked.Read(ref _generation);
        /// Marcado quando outra instância assume esta sessão via retomada
        /// cross-instância (`session_transfer_away`) — o loop de recepção
        /// desta réplica para de ler porque o socket foi fechado por fora,
        /// e o `finally` de `RunAsync` precisa saber para NÃO lingar nem
        /// anunciar `peer_left`: a posse só mudou de instância, a sessão
        /// continua viva do ponto de vista de todo mundo na sala.
        public bool TransferredAway => Volatile.Read(ref _transferredAway) == 1;
        /// Marcado por `EvictOtherPlatformSessionsAsync` quando uma sessão NOVA
        /// do mesmo usuário, em outra plataforma, assume exclusividade — assim
        /// como `TransferredAway`, avisa o `finally` de `RunAsync` desta sessão
        /// para NÃO lingar/remover/anunciar `peer_left` de novo (quem expulsou
        /// já fez a remoção definitiva).
        public bool Evicted => Volatile.Read(ref _evicted) == 1;
        public CancellationTokenSource? LingerCts { get; set; }
        private int _leftExplicitly;
        private LingerEpisode? _linger;
        /// A aba avisou que saiu (beacon de `pagehide`/DELETE com `sessionId`):
        /// o fechamento do socket que vem depois (1001 ao fechar a aba) não é
        /// queda de rede e não pode lingar 75s — a sala via um fantasma até o
        /// fim da janela, e só um F5 (snapshot REST) o tirava da sidebar.
        public bool LeftExplicitly => Volatile.Read(ref _leftExplicitly) == 1;
        /// Interlocked = barreira completa: com `BeginLingering` (que publica a
        /// vaga e DEPOIS lê esta marca), ao menos um dos dois vê o outro.
        public void MarkLeftExplicitly() => Interlocked.Exchange(ref _leftExplicitly, 1);
        public LingerEpisode? Linger => Volatile.Read(ref _linger);
        public void BeginLingering(LingerEpisode episode) => Interlocked.Exchange(ref _linger, episode);

        public void MarkTransferredAway() => Volatile.Write(ref _transferredAway, 1);
        public void MarkEvicted() => Volatile.Write(ref _evicted, 1);
        public long SocketBinding => Interlocked.Read(ref _socketBinding);
        public bool IsCurrentBinding(long binding, WebSocket socket) =>
            Interlocked.Read(ref _socketBinding) == binding && ReferenceEquals(Socket, socket);
        public (long Binding, WebSocket PreviousSocket) Rebind(WebSocket socket)
        {
            var previous = Socket;
            Socket = socket;
            return (Interlocked.Increment(ref _socketBinding), previous);
        }
        public void SetGeneration(long generation) => Interlocked.Exchange(ref _generation, generation);

        public void UpdatePresence(int level, bool muted, bool outputMuted, bool screenSharing = false, bool syncSession = false, bool syncSessionConductor = false)
        {
            Volatile.Write(ref _level, Math.Clamp(level, 0, 100));
            Volatile.Write(ref _muted, muted ? 1 : 0);
            Volatile.Write(ref _outputMuted, outputMuted ? 1 : 0);
            Volatile.Write(ref _screenSharing, screenSharing ? 1 : 0);
            Volatile.Write(ref _syncSession, syncSession ? 1 : 0);
            Volatile.Write(ref _syncSessionConductor, syncSessionConductor ? 1 : 0);
            Interlocked.Exchange(ref _lastSeen, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        }

        public void MarkLeft() => Interlocked.Exchange(ref _lastSeen, 0);

        /// Renova só o "estou vivo" (LastSeen local) sem tocar em nenhum outro
        /// campo de presença — chamado pelo heartbeat dedicado, que não carrega
        /// nível/mudo/etc. Antes desta correção, o heartbeat só renovava o lease
        /// do backplane (RunAsync já fazia isso pra QUALQUER mensagem); o
        /// LastSeen local (usado por ListPresence/Snapshot) só era tocado por
        /// UpdatePresence (presence_update), que para de chegar assim que o
        /// medidor de microfone (requestAnimationFrame) é suspenso numa aba em
        /// segundo plano — fazendo a sessão "sumir" de ListPresence mesmo com o
        /// socket e a malha WebRTC perfeitamente vivos.
        public void Touch() => Interlocked.Exchange(ref _lastSeen, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

        /// Compara o estado atual contra o último já entregue ao hub de
        /// workspace e atualiza atomicamente — retorna true só quando algo
        /// que a sidebar mostra (mudo, surdo, tela, sessão sincronizada ou a
        /// transição de "falando") realmente mudou. Nunca dispara a cada
        /// amostra de nível (80ms) — só nessas transições discretas.
        public bool TryClaimGlobalBroadcast(int speakingThreshold)
        {
            var muted = Muted ? 1 : 0;
            var outputMuted = OutputMuted ? 1 : 0;
            var screenSharing = ScreenSharing ? 1 : 0;
            var syncSession = SyncSession ? 1 : 0;
            var syncSessionConductor = SyncSessionConductor ? 1 : 0;
            var speaking = Volatile.Read(ref _level) > speakingThreshold && !Muted ? 1 : 0;
            var changed = Interlocked.Exchange(ref _globalMuted, muted) != muted;
            changed |= Interlocked.Exchange(ref _globalOutputMuted, outputMuted) != outputMuted;
            changed |= Interlocked.Exchange(ref _globalScreenSharing, screenSharing) != screenSharing;
            changed |= Interlocked.Exchange(ref _globalSyncSession, syncSession) != syncSession;
            changed |= Interlocked.Exchange(ref _globalSyncSessionConductor, syncSessionConductor) != syncSessionConductor;
            changed |= Interlocked.Exchange(ref _globalSpeaking, speaking) != speaking;
            return changed;
        }
        public int Level => Volatile.Read(ref _level);
        public bool Muted => Volatile.Read(ref _muted) == 1;
        public bool OutputMuted => Volatile.Read(ref _outputMuted) == 1;
        public bool ScreenSharing => Volatile.Read(ref _screenSharing) == 1;
        public bool SyncSession => Volatile.Read(ref _syncSession) == 1;
        public bool SyncSessionConductor => Volatile.Read(ref _syncSessionConductor) == 1;

        public VoicePresence Snapshot(Guid channelId)
        {
            var identity = Volatile.Read(ref _identity);
            return new(
                channelId, UserId, identity.DisplayName, Volatile.Read(ref _level), Muted, OutputMuted,
                DateTimeOffset.FromUnixTimeMilliseconds(_joinedAt), DateTimeOffset.FromUnixTimeMilliseconds(LastSeen),
                identity.AvatarUrl, identity.AccentColor, ScreenSharing, SyncSession, SyncSessionConductor, SessionId);
        }
    }

    // Sessões FISICAMENTE conectadas a ESTE processo (o único lugar onde um
    // `WebSocket` .NET ao vivo pode ser usado) — o roster GLOBAL da sala
    // (todas as instâncias) vive no backplane, ver `IVoiceRealtimeBackplane.GetRoomSessionsAsync`.
    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<Guid, Client>> _rooms = new();
    private volatile bool _draining;
    // Monotônica POR CANAL, incrementada a cada Joined/Updated/Left publicado
    // — ver VoiceRosterChange.Revision.
    private readonly ConcurrentDictionary<Guid, long> _rosterRevisions = new();
    private long NextRosterRevision(Guid channelId) => _rosterRevisions.AddOrUpdate(channelId, 1, (_, current) => current + 1);
    // Origem da numeração acima: muda a cada processo (restart/deploy), então
    // o cliente sabe quando a revisão recomeçou — ver VoiceRosterChange.Epoch.
    private readonly string _rosterEpoch = Guid.NewGuid().ToString("N");
    public string RosterEpoch => _rosterEpoch;
    private VoiceRosterChange RosterChange(VoiceRosterChangeKind kind, VoicePresence presence, Guid channelId) => new(kind, presence, NextRosterRevision(channelId), _rosterEpoch);
    // Instante em que a CHAMADA de cada canal começou (a sala passou de 0 para
    // 1 participante no roster GLOBAL do backplane) — é o cronômetro mostrado
    // ao lado da sala na lista de canais: igual para todos, não zera quando
    // alguém sai e outro continua, só quando a sala esvazia.
    //
    // LIMITAÇÃO CONHECIDA: o registro é POR PROCESSO e só vive enquanto este
    // processo tiver ao menos uma sessão local no canal. Uma réplica que não
    // viu a sala nascer (REDIS_URL, chamada aberta em outra instância) infere
    // o valor pelo menor JoinedAt do roster global no momento em que alguém
    // entra por ela — se quem abriu a chamada já tiver saído, o cronômetro
    // dessa réplica fica mais tarde que o real. Instância única (padrão hoje)
    // não tem essa lacuna. Resolver de vez exigiria uma chave por sala no
    // backplane mantida atomicamente com registro/remoção de sessão (scripts
    // Lua do Redis inclusos) — não tocado aqui pelo mesmo motivo de
    // EvictOtherPlatformSessionsAsync.
    private readonly ConcurrentDictionary<Guid, DateTimeOffset> _callStartedAt = new();
    private readonly object _callStartedAtLock = new();

    /// Entrada genuinamente NOVA: sem mais ninguém de fato na chamada a chamada
    /// começa agora; caso contrário preserva o registro existente ou, sem
    /// registro, adota o menor JoinedAt conhecido. Vaga em linger NÃO conta:
    /// é uma conexão que caiu (app fechado, aba recarregada) — quem fecha o app
    /// sozinho na sala e entra de novo como sessão nova começa uma chamada nova,
    /// em vez de herdar o tempo da própria sessão-fantasma. Se a vaga for
    /// retomada depois, EnsureCallStart mantém o registro novo.
    private void TrackCallStart(Guid channelId, Client current, IReadOnlyList<VoiceSessionRecord> roomSessions)
    {
        var others = roomSessions.Where(session => session.SessionId != current.SessionId && session.State != "lingering").Select(session => session.JoinedAt).ToArray();
        lock (_callStartedAtLock)
        {
            if (others.Length == 0) _callStartedAt[channelId] = current.JoinedAt;
            else _callStartedAt.GetOrAdd(channelId, _ => others.Append(current.JoinedAt).Min());
        }
    }

    /// Retomada (mesma instância ou vinda de outra): nunca reinicia a chamada,
    /// só garante um registro quando este processo ainda não tinha nenhum.
    private void EnsureCallStart(Guid channelId, IReadOnlyList<VoiceSessionRecord> roomSessions)
    {
        if (roomSessions.Count == 0) return;
        lock (_callStartedAtLock) _callStartedAt.GetOrAdd(channelId, _ => roomSessions.Min(session => session.JoinedAt));
    }

    private void ForgetCallIfLocallyEmpty(Guid channelId, ConcurrentDictionary<Guid, Client> room)
    {
        lock (_callStartedAtLock) if (room.IsEmpty) _callStartedAt.TryRemove(channelId, out _);
    }

    /// Sem registro (corrida entre saída e entrada), cai no menor JoinedAt das
    /// sessões locais — nunca devolve um valor de uma chamada já encerrada.
    private DateTimeOffset? CallStartedAtFor(Guid channelId)
    {
        if (_callStartedAt.TryGetValue(channelId, out var startedAt)) return startedAt;
        var local = _rooms.TryGetValue(channelId, out var room) ? room.Values.Select(client => client.JoinedAt).ToArray() : [];
        return local.Length > 0 ? local.Min() : null;
    }

    private VoicePresence SnapshotOf(Client client, Guid channelId) => client.Snapshot(channelId) with { CallStartedAt = CallStartedAtFor(channelId) };
    // Mesmo limiar de "falando" já usado pelo anel de destaque em
    // app/workspace-client.tsx (level > 8) — mantém a transição consistente
    // entre a visão local (malha P2P) e a visão global (este evento).
    private const int GlobalSpeakingLevelThreshold = 8;

    public bool IsDraining => _draining;

    /// Contadores do ciclo de vida das sessões nesta instância (monitoramento, ver SignalingMetrics).
    public SignalingMetrics Metrics { get; } = new();

    /// Assinado por Program.cs para alimentar WorkspaceRealtimeRegistry (a
    /// presença de voz da sidebar, fora da sala ativa do usuário) sem
    /// reintroduzir polling. Local ao processo, deliberadamente — não passa
    /// pelo backplane; ver decisão em .claude/docs/arquitetura.md.
    public event Action<VoiceRosterChange>? RosterChanged;

    /// `backplane`/`instanceId` são opcionais só para não quebrar quem já
    /// construía isto com um único argumento (testes) — em produção,
    /// Program.cs sempre injeta a implementação certa via DI (InMemory em
    /// dev/instância única, Redis quando `REDIS_URL` está configurada) e um
    /// `instanceId` estável por processo.
    public VoiceSignalingRegistry(ILogger<VoiceSignalingRegistry> logger, IVoiceRealtimeBackplane? backplane = null, string? instanceId = null)
    {
        this.logger = logger;
        _backplane = backplane ?? new InMemoryVoiceRealtimeBackplane();
        _instanceId = instanceId ?? Guid.NewGuid().ToString("N")[..12];
        _backplaneSubscription = _backplane.SubscribeEvents(HandleBackplaneEventAsync);
    }

    private BackplaneEnvelope BuildEnvelope(string eventType, Guid roomId, Guid? targetSessionId, Guid sessionId, JsonElement? payload) => new(
        BackplaneContract.Version, Guid.NewGuid().ToString("N"), eventType, _instanceId, roomId, targetSessionId, sessionId, 0, DateTimeOffset.UtcNow, payload);

    /// `platform` ("web"/"desktop") vem do corpo do pedido de ticket (ver
    /// `/api/calls/{roomId}/signal-ticket` em Program.cs); fica depois de
    /// `cancellationToken` com valor padrão para não quebrar os call sites
    /// (inclusive testes) que ainda passam só 4 argumentos — qualquer valor
    /// que não seja exatamente "desktop" é tratado como "web".
    public async Task<SignalingTicket> CreateTicketAsync(Guid channelId, AppUser user, Guid? resumeSessionId, CancellationToken cancellationToken, string platform = "web")
    {
        var normalizedPlatform = platform == "desktop" ? "desktop" : "web";
        // A reivindicação da vaga adormecida acontece AQUI, de forma atômica
        // e DISTRIBUÍDA (Redis: script Lua compare-and-set; memória: lock por
        // sessão) — nunca só localmente. É isso que impede dois pedidos
        // concorrentes de ticket com o mesmo resumeSessionId, emitidos por
        // QUALQUER combinação de réplicas, de ganharem os dois o mesmo
        // sessionId. Pedidos que chegam enquanto a sessão ainda está active
        // ou já claimed recebem RetryResume, nunca uma identidade paralela.
        Guid sessionId;
        var isResume = false;
        if (resumeSessionId is { } candidate)
        {
            // Aceita tanto lingering quanto active: em produção o proxy pode
            // entregar 1006 ao browser antes de o ReceiveAsync antigo acordar
            // no backend. O claim atômico preserva a sessionId e invalida a
            // geração antiga; RunAsync substitui o binding físico do socket.
            var claimed = await _backplane.TryClaimSessionForReconnectAsync(channelId, candidate, user.Id, TimeSpan.FromSeconds(TicketTtlSeconds), cancellationToken);
            if (claimed is not null)
            {
                sessionId = candidate;
                isResume = true;
            }
            else
            {
                // O fechamento 1006 chega primeiro ao navegador e pode levar
                // mais alguns instantes para desbloquear ReceiveAsync no
                // servidor. Nesse intervalo a sessão antiga ainda é
                // "active". Também pode existir um claim já em voo. Em ambos
                // os casos, responder com um sessionId novo é incorreto:
                // deixa a identidade antiga no roster e força peer_left /
                // peer_joined + renegociação em cascata. O endpoint converte
                // este resultado em 409 retryable; a máquina single-flight do
                // cliente tenta o MESMO resumeSessionId novamente.
                var existing = await _backplane.GetSessionAsync(channelId, candidate, cancellationToken);
                if (existing is { } matching
                    && matching.RoomId == channelId
                    && matching.UserId == user.Id
                    && matching.State is "active" or "claimed")
                {
                    Metrics.Increment(SignalingMetrics.Events.TicketRetryResume);
                    return new SignalingTicket(string.Empty, candidate, RetryResume: true);
                }

                // A sessão pode ter mudado de active para lingering entre o
                // primeiro CAS e a leitura acima. Tenta reivindicar uma vez
                // mais antes de concluir que a vaga realmente desapareceu.
                if (existing is { State: "lingering" } lingering
                    && lingering.RoomId == channelId
                    && lingering.UserId == user.Id)
                {
                    claimed = await _backplane.TryClaimSessionForReconnectAsync(channelId, candidate, user.Id, TimeSpan.FromSeconds(TicketTtlSeconds), cancellationToken);
                    if (claimed is not null)
                    {
                        sessionId = candidate;
                        isResume = true;
                    }
                    else { Metrics.Increment(SignalingMetrics.Events.TicketRetryResume); return new SignalingTicket(string.Empty, candidate, RetryResume: true); }
                }
                else sessionId = Guid.NewGuid();
            }
        }
        else sessionId = Guid.NewGuid();

        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var expiresAt = DateTimeOffset.UtcNow.AddSeconds(TicketTtlSeconds);
        var ticket = new VoiceTicketRecord(channelId, sessionId, isResume, user.Id, user.DisplayName, user.AvatarUrl, user.AccentColor, expiresAt, normalizedPlatform);
        // Ticket opaco armazenado no backplane com TTL — QUALQUER réplica
        // pode consumi-lo (GETDEL/CAS atômico, ver TryConsumeTicketAsync),
        // não só a que o emitiu. O token em si nunca é logado (só o
        // sessionId/channelId, que não são segredo).
        await _backplane.StoreTicketAsync(token, ticket, TimeSpan.FromSeconds(TicketTtlSeconds), cancellationToken);
        Metrics.Increment(SignalingMetrics.Events.TicketIssued);
        return new SignalingTicket(token, sessionId);
    }

    /// Retrato desta instância para o monitoramento (painel do administrador e resumo periódico do log): só estados e
    /// idades das sessões FISICAMENTE conectadas aqui, nunca IP, SDP, candidato ICE ou token. "Tela sem anúncio" =
    /// presença diz transmitindo tela, mas o roster global não guarda anúncio de tela pelo SFU — normal por alguns
    /// segundos no início ou no fallback P2P, suspeito quando persiste (é o "Ao vivo" fantasma).
    public async Task<SignalingHealthSnapshot> HealthSnapshotAsync(CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        var sessions = new List<SignalingSessionHealth>();
        foreach (var (channelId, room) in _rooms)
        {
            IReadOnlyList<VoiceSessionRecord> records;
            try { records = await _backplane.GetRoomSessionsAsync(channelId, cancellationToken); }
            catch (Exception error) when (error is not OperationCanceledException) { records = []; }
            var bySession = records.ToDictionary(record => record.SessionId);
            foreach (var client in room.Values)
            {
                bySession.TryGetValue(client.SessionId, out var record);
                var state = client.Linger is not null && client.Socket.State != WebSocketState.Open ? "lingering"
                    : client.Socket.State == WebSocketState.Open ? "open" : "closing";
                sessions.Add(new SignalingSessionHealth(
                    channelId, client.SessionId, client.UserId, client.Platform, state, record?.State ?? "missing",
                    (long)(now - client.JoinedAt).TotalSeconds,
                    Math.Max(0, (now.ToUnixTimeMilliseconds() - client.LastSeen) / 1000),
                    client.ScreenSharing, record?.ScreenAnnouncement is not null, record?.CameraAnnouncement is not null,
                    client.SyncSession && client.SyncSessionConductor));
            }
        }
        return new SignalingHealthSnapshot(
            _instanceId, Metrics.StartedAt, _draining,
            sessions.Count(item => item.State == "open"),
            sessions.Count(item => item.State == "lingering"),
            sessions.Count(item => item.State == "open" && item.ScreenSharing),
            sessions.Count(item => item.State == "open" && item.ScreenSharing && !item.ScreenAnnounced),
            Metrics.Snapshot(), sessions);
    }

    public IReadOnlyList<VoicePresence> ListPresence()
    {
        // Precisa ser folgado o bastante para nunca excluir uma sessão viva
        // entre dois heartbeats (cliente envia a cada 5s, ver
        // app/room-client.tsx) — um corte de 6s (valor antigo) já descartava
        // sessões saudáveis toda vez que o heartbeat, e não presence_update,
        // era a única coisa renovando LastSeen (aba em segundo plano). 15s dá
        // margem de sobra sobre os 5s do heartbeat sem se aproximar do TTL de
        // 30s do lease global (uma sessão realmente morta ainda é excluída
        // bem antes disso).
        var cutoff = DateTimeOffset.UtcNow.AddSeconds(-15).ToUnixTimeMilliseconds();
        return _rooms
            .SelectMany(room => room.Value.Values.Select(client => (ChannelId: room.Key, Client: client)))
            .Where(entry => entry.Client.Socket.State == WebSocketState.Open && entry.Client.LastSeen >= cutoff)
            .GroupBy(entry => entry.Client.UserId)
            .Select(group => group.OrderByDescending(entry => entry.Client.LastSeen).First())
            .Select(entry => SnapshotOf(entry.Client, entry.ChannelId))
            .OrderBy(member => member.JoinedAt)
            .ToArray();
    }

    // NOTA: ListPresence/UpdatePresence/MarkUserLeft abaixo continuam
    // escopados à instância local (mesma limitação de antes desta rodada) —
    // servem à rota REST leve `/api/voice/presence`, não ao WebSocket de
    // sinalização em si (esse sim agora tem roster/presença "quente"
    // globais via backplane, ver RunAsync/RouteSignalAsync). Ver
    // docs/agent-index/unresolved.md para o registro explícito dessa lacuna.
    /// RT-01: atualiza só a sessão informada (e só se for desta conta). Antes atualizava TODAS as sessões do usuário
    /// na sala: a aba que entrava (sem tela) zerava o `screenSharing` da outra aba que transmitia. Sem `sessionId`
    /// (a aba ainda não tem sessão de voz quando registra a entrada) não mexe na presença quente — quem manda nela
    /// é o `presence_update` do próprio WebSocket.
    public bool UpdatePresence(Guid channelId, Guid userId, Guid? sessionId, int level, bool muted, bool outputMuted, bool screenSharing = false, bool syncSession = false, bool syncSessionConductor = false)
    {
        if (sessionId is not { } id || !_rooms.TryGetValue(channelId, out var room) || !room.TryGetValue(id, out var client)) return false;
        if (client.UserId != userId || client.Socket.State != WebSocketState.Open) return false;
        client.UpdatePresence(level, muted, outputMuted, screenSharing, syncSession, syncSessionConductor);
        return true;
    }

    /// RT-01: a saída de UMA aba/dispositivo (beacon de `pagehide`, `DELETE
    /// /api/voice/presence?sessionId=`) marca só a própria sessão. Devolve se
    /// o usuário ainda tem outra sessão viva neste processo — o chamador só
    /// apaga a presença fria (Postgres, por usuário) quando não tem.
    /// Além de tirar a sessão do REST, a marca como saída explícita: o socket
    /// que fecha em seguida (1001 ao fechar a aba) remove de vez em vez de
    /// lingar, e uma vaga que já estava lingando é encerrada aqui, com
    /// `peer_left`/Left para a sala e a sidebar na hora.
    public async Task<bool> MarkSessionLeftAsync(Guid userId, Guid sessionId)
    {
        await LeaveSessionsAsync(userId, client => client.SessionId == sessionId);
        return _rooms.Values.SelectMany(room => room.Values).Any(client => client.UserId == userId && client.SessionId != sessionId && client.LastSeen > 0 && client.Socket.State == WebSocketState.Open);
    }

    /// Compatibilidade com cliente antigo (sem `sessionId` no pedido de saída):
    /// marca TODAS as sessões do usuário, o comportamento de antes de RT-01.
    /// Fica só enquanto um bundle antigo puder estar aberto numa aba; nenhum
    /// cliente atual chama a rota sem `sessionId` quando conhece a sessão.
    public Task MarkUserLeftAsync(Guid userId) => LeaveSessionsAsync(userId, _ => true);

    /// LIMITAÇÃO: como o resto desta rota REST, só alcança sessões desta
    /// instância; numa sessão hospedada em outra réplica, o linger segue o
    /// prazo normal (mesma lacuna de ListPresence, ver unresolved.md).
    private async Task LeaveSessionsAsync(Guid userId, Func<Client, bool> matches)
    {
        var leaving = _rooms
            .SelectMany(room => room.Value.Values.Select(client => (ChannelId: room.Key, Room: room.Value, Client: client)))
            .Where(entry => entry.Client.UserId == userId && matches(entry.Client))
            .ToArray();
        foreach (var (channelId, room, client) in leaving)
        {
            client.MarkLeft();
            client.MarkLeftExplicitly();
            // Vaga lingando (socket já caiu): encerra agora. Cancelada = retomada
            // ou transferida, a sessão está viva e não é desta saída.
            var episode = client.Linger;
            if (episode is null || episode.Cts.IsCancellationRequested || !episode.TryEnd()) continue;
            try { episode.Cts.Cancel(); } catch (ObjectDisposedException) { }
            logger.LogInformation("Sinalização: {UserId} saiu da sala {ChannelId} (sessão {SessionId}) — saída avisada pela aba", client.UserId, channelId, client.SessionId);
            await RemoveDefinitivelyAsync(channelId, room, client, CancellationToken.None, episode.Generation);
        }
    }

    /// Tira uma pessoa das salas dadas (removida do servidor), com o mesmo 4004 da sala removida: o cliente sai da chamada
    /// em vez de reconectar. LIMITAÇÃO: só alcança sessões desta instância (mesma lacuna de LeaveSessionsAsync); o ticket
    /// novo já é negado porque a pessoa deixou de ser membro.
    public async Task DisconnectUserAsync(IReadOnlyCollection<Guid> channelIds, Guid userId)
    {
        var targets = channelIds
            .Select(channelId => (ChannelId: channelId, Room: _rooms.GetValueOrDefault(channelId)))
            .Where(entry => entry.Room is not null)
            .SelectMany(entry => entry.Room!.Values.Where(client => client.UserId == userId).Select(client => (entry.ChannelId, Room: entry.Room!, Client: client)))
            .ToArray();
        if (targets.Length == 0) return;
        var sessionIds = targets.Select(target => target.Client.SessionId).ToHashSet();
        await LeaveSessionsAsync(userId, client => sessionIds.Contains(client.SessionId));
        foreach (var (channelId, room, client) in targets.Where(target => target.Client.Socket.State == WebSocketState.Open))
        {
            try { await client.Socket.CloseOutputAsync((WebSocketCloseStatus)4004, "Removido do servidor", CancellationToken.None); }
            catch (WebSocketException) { }
            catch (ObjectDisposedException) { }
            finally { try { client.Socket.Abort(); } catch (ObjectDisposedException) { } }
            await RemoveDefinitivelyAsync(channelId, room, client, CancellationToken.None);
            logger.LogInformation("Sinalização: {UserId} foi desconectado da sala {ChannelId} (sessão {SessionId}) por ter sido removido do servidor", userId, channelId, client.SessionId);
        }
    }

    public async Task CloseRoomAsync(Guid channelId)
    {
        _callStartedAt.TryRemove(channelId, out _);
        if (_rooms.TryRemove(channelId, out var room))
        {
            foreach (var client in room.Values)
            {
                client.MarkLeft();
                client.LingerCts?.Cancel();
                if (client.Socket.State != WebSocketState.Open) continue;
                try { await client.Socket.CloseOutputAsync((WebSocketCloseStatus)4004, "Sala removida", CancellationToken.None); }
                catch (WebSocketException) { }
                finally { client.Socket.Abort(); }
            }
        }
        // Aviso às demais instâncias (best-effort): cada uma fecha seus
        // próprios sockets locais dessa sala e remove suas próprias entradas
        // do roster — nunca mexe em posse de outra réplica.
        await _backplane.PublishEventAsync(BuildEnvelope("room_closed", channelId, null, Guid.Empty, null), CancellationToken.None);
        var sessions = await _backplane.GetRoomSessionsAsync(channelId, CancellationToken.None);
        foreach (var session in sessions.Where(s => s.InstanceId == _instanceId))
            await _backplane.TryRemoveSessionAsync(channelId, session.SessionId, _instanceId, session.Generation, CancellationToken.None);
        await _backplane.ClearRoomSyncSnapshotAsync(channelId, CancellationToken.None);
    }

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

    public const int ServerDrainingCloseCode = 4009;

    public async Task AcceptAsync(Guid channelId, string token, HttpContext context)
    {
        var ticket = await _backplane.TryConsumeTicketAsync(token, context.RequestAborted);
        if (ticket is null || ticket.RoomId != channelId || ticket.ExpiresAt <= DateTimeOffset.UtcNow)
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }
        if (_draining)
        {
            context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            return;
        }

        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        await RunAsync(channelId, ticket, socket, context.RequestAborted);
    }

    /// Seam só para teste: dirige um ciclo completo de RunAsync sem precisar
    /// de HttpContext/TestServer. Passa pelo backplane de verdade (registro
    /// de sessão etc.), exatamente como AcceptAsync faria.
    internal async Task<Guid> Test_RunSessionAsync(Guid channelId, Guid userId, string displayName, WebSocket socket, CancellationToken cancellationToken, string platform = "web")
    {
        var sessionId = Guid.NewGuid();
        var ticket = new VoiceTicketRecord(channelId, sessionId, false, userId, displayName, null, "#68806e", DateTimeOffset.UtcNow.AddSeconds(TicketTtlSeconds), platform);
        await RunAsync(channelId, ticket, socket, cancellationToken);
        return sessionId;
    }

    /// Seam de teste irmã da acima: simula a retomada de uma vaga já
    /// reivindicada via `CreateTicketAsync`/`TryClaimLingeringSessionAsync`
    /// — usa um ticket com `IsResume=true` para o mesmo `sessionId`.
    internal Task Test_ResumeSessionAsync(Guid channelId, Guid sessionId, Guid userId, string displayName, WebSocket socket, CancellationToken cancellationToken)
    {
        var ticket = new VoiceTicketRecord(channelId, sessionId, true, userId, displayName, null, "#68806e", DateTimeOffset.UtcNow.AddSeconds(TicketTtlSeconds));
        return RunAsync(channelId, ticket, socket, cancellationToken);
    }

    /// Seam só para teste: a presença local de UMA sessão (ListPresence agrega por usuário e esconde as demais).
    internal VoicePresence? Test_SessionSnapshot(Guid channelId, Guid sessionId) =>
        _rooms.TryGetValue(channelId, out var room) && room.TryGetValue(sessionId, out var client) ? client.Snapshot(channelId) : null;

    private object BuildPeerInfo(string type, Client peer, Guid channelId)
    {
        var presence = SnapshotOf(peer, channelId);
        return new
        {
            type,
            sessionId = peer.SessionId,
            userId = peer.UserId,
            displayName = peer.DisplayName,
            level = presence.Level,
            muted = presence.Muted,
            outputMuted = presence.OutputMuted,
            avatarUrl = presence.AvatarUrl,
            accentColor = presence.AccentColor,
            joinedAt = presence.JoinedAt,
            callStartedAt = presence.CallStartedAt,
            lastSeen = presence.LastSeen,
            screenSharing = presence.ScreenSharing,
            media = Array.Empty<object>(),
        };
    }

    /// Anúncio de tela/webcam guardado no registro da sessão, no formato que o cliente aplica como um
    /// `sfu_media_state` ativo (`signal_ready.peers[].media`). O cliente trata a lista como a verdade do SFU.
    private static object[] MediaSnapshot(VoiceSessionRecord record) =>
        new[] { record.ScreenAnnouncement, record.CameraAnnouncement }.OfType<VoiceMediaAnnouncement>()
            .Select(announcement => (Announcement: announcement, Tracks: ParseTracks(announcement.SfuTracksJson)))
            .Where(entry => entry.Tracks is not null)
            .Select(entry => (object)new { kind = entry.Announcement.Kind, streamId = entry.Announcement.StreamId, sfuSessionId = entry.Announcement.SfuSessionId, sfuTracks = entry.Tracks, e2ee = entry.Announcement.E2ee })
            .ToArray();

    private static JsonElement? ParseTracks(string json)
    {
        try { using var document = JsonDocument.Parse(json); return document.RootElement.ValueKind == JsonValueKind.Array ? document.RootElement.Clone() : null; }
        catch (JsonException) { return null; }
    }

    private static object BuildPeerInfoFromRecord(string type, VoiceSessionRecord record)
    {
        return new
        {
            type,
            sessionId = record.SessionId,
            userId = record.UserId,
            displayName = record.DisplayName,
            level = 0,
            muted = record.Muted,
            outputMuted = record.OutputMuted,
            avatarUrl = record.AvatarUrl,
            accentColor = record.AccentColor,
            joinedAt = record.JoinedAt,
            lastSeen = record.LastSeen,
        };
    }

    internal async Task RunAsync(Guid channelId, VoiceTicketRecord ticket, WebSocket socket, CancellationToken cancellationToken)
    {
        var room = _rooms.GetOrAdd(channelId, _ => new ConcurrentDictionary<Guid, Client>());
        Client current;
        long socketBinding;
        var isResume = ticket.IsResume;
        IReadOnlyList<VoiceSessionRecord>? allSessions = null;

        if (isResume && room.TryGetValue(ticket.SessionId, out var existingLocal))
        {
            // Retomada rápida NA MESMA instância — o RTCPeerConnection dos
            // demais participantes com essa sessionId nunca precisa saber de nada.
            var claimed = await _backplane.GetSessionAsync(channelId, ticket.SessionId, cancellationToken);
            var activated = claimed is not null
                ? await _backplane.TryTransferSessionAsync(channelId, ticket.SessionId, claimed.InstanceId, claimed.Generation, _instanceId, SessionLeaseTtl, cancellationToken)
                : null;
            if (activated is not null)
            {
                existingLocal.LingerCts?.Cancel();
                var rebound = existingLocal.Rebind(socket);
                socketBinding = rebound.Binding;
                existingLocal.SetGeneration(activated.Generation);
                current = existingLocal;
                // O socket anterior pode continuar preso no proxy mesmo
                // depois de o navegador já ter observado 1006. Aborta o
                // transporte físico antigo; o binding monotônico garante que
                // o finally daquele RunAsync não linga/remove a sessão nova.
                try { rebound.PreviousSocket.Abort(); }
                catch (ObjectDisposedException) { }
                logger.LogInformation("Sinalização: {UserId} retomou a sessão {SessionId} na sala {ChannelId} sem reconstruir a malha (mesma instância)", ticket.UserId, ticket.SessionId, channelId);
                Metrics.Increment(SignalingMetrics.Events.ResumedLocal);
            }
            else
            {
                logger.LogInformation("Sinalização: a reserva da sessão {SessionId} expirou antes da retomada local", ticket.SessionId);
                Metrics.Increment(SignalingMetrics.Events.ResumeExpired);
                if (socket.State == WebSocketState.Open) await socket.CloseOutputAsync((WebSocketCloseStatus)4010, "Retomada expirada", CancellationToken.None);
                return;
            }
        }
        else if (isResume)
        {
            // Retomada CROSS-INSTANCE: a vaga estava fisicamente em outra
            // réplica. Cria o Client aqui e transfere a posse atomicamente
            // (CAS por instanceId+generation — nunca um TryRemove cego); a
            // instância antiga é avisada (`session_transfer_away`) para
            // abandonar o timer de linger sem anunciar `peer_left`.
            current = new Client(ticket.SessionId, ticket.UserId, ticket.DisplayName, ticket.AvatarUrl, ticket.AccentColor, ticket.Platform, socket);
            socketBinding = current.SocketBinding;
            var previousOwner = await _backplane.GetSessionAsync(channelId, ticket.SessionId, cancellationToken);
            var transferred = previousOwner is not null
                ? await _backplane.TryTransferSessionAsync(channelId, ticket.SessionId, previousOwner.InstanceId, previousOwner.Generation, _instanceId, SessionLeaseTtl, cancellationToken)
                : null;
            if (transferred is not null && previousOwner is not null)
            {
                current.SetGeneration(transferred.Generation);
                // O Client é novo nesta réplica: herda do roster global o que a
                // sidebar mostra, para o Updated abaixo não anunciar "sem mudo"
                // antes do primeiro presence_update chegar.
                current.UpdatePresence(0, previousOwner.Muted, previousOwner.OutputMuted, previousOwner.ScreenSharing, previousOwner.SyncSession, previousOwner.SyncSessionConductor);
                room[current.SessionId] = current;
                var payload = JsonSerializer.SerializeToElement(new { oldInstanceId = previousOwner.InstanceId });
                await _backplane.PublishEventAsync(BuildEnvelope("session_transfer_away", channelId, null, ticket.SessionId, payload), cancellationToken);
                logger.LogInformation("Sinalização: {UserId} retomou a sessão {SessionId} na sala {ChannelId} vindo de outra instância", ticket.UserId, ticket.SessionId, channelId);
                Metrics.Increment(SignalingMetrics.Events.ResumedTransfer);
            }
            else
            {
                logger.LogInformation("Sinalização: a reserva da sessão {SessionId} expirou antes da transferência", ticket.SessionId);
                Metrics.Increment(SignalingMetrics.Events.ResumeExpired);
                if (socket.State == WebSocketState.Open) await socket.CloseOutputAsync((WebSocketCloseStatus)4010, "Retomada expirada", CancellationToken.None);
                return;
            }
        }
        else
        {
            current = new Client(ticket.SessionId, ticket.UserId, ticket.DisplayName, ticket.AvatarUrl, ticket.AccentColor, ticket.Platform, socket);
            socketBinding = current.SocketBinding;
            // Exclusividade cross-plataforma (ver EvictOtherPlatformSessionsAsync):
            // só numa entrada genuinamente NOVA, nunca numa retomada (que é a
            // MESMA sessão/plataforma continuando). Antes de registrar esta
            // sessão, para o scan não se encontrar como "outra" sessão.
            await EvictOtherPlatformSessionsAsync(current.UserId, current.Platform, cancellationToken);
            room[current.SessionId] = current;
            await RegisterFreshSessionAsync(channelId, current, cancellationToken);
            logger.LogInformation("Sinalização: {UserId} entrou na sala {ChannelId} (sessão {SessionId})", ticket.UserId, channelId, ticket.SessionId);
            Metrics.Increment(SignalingMetrics.Events.Joined);
            current.TryClaimGlobalBroadcast(GlobalSpeakingLevelThreshold); // fixa a baseline antes do primeiro presence_update
            // Lido já aqui (e reaproveitado no signal_ready abaixo) para o
            // Joined sair com o callStartedAt certo: sala vazia = chamada nova.
            allSessions = await _backplane.GetRoomSessionsAsync(channelId, cancellationToken);
            TrackCallStart(channelId, current, allSessions);
            RosterChanged?.Invoke(RosterChange(VoiceRosterChangeKind.Joined, SnapshotOf(current, channelId), channelId));
        }

        // Roster GLOBAL (todas as instâncias) menos eu mesmo — é isto que
        // permite dois usuários em réplicas diferentes se descobrirem.
        allSessions ??= await _backplane.GetRoomSessionsAsync(channelId, cancellationToken);
        if (isResume)
        {
            EnsureCallStart(channelId, allSessions);
            // Retomada válida também avisa o hub de workspace (Updated): um
            // snapshot REST tirado durante o linger (ListPresence exige socket
            // aberto) tirou esta sessão da sidebar dos outros, e nenhum Joined
            // novo viria para devolvê-la. Fixa a baseline antes, para o
            // primeiro presence_update não repetir o mesmo evento.
            current.TryClaimGlobalBroadcast(GlobalSpeakingLevelThreshold);
            RosterChanged?.Invoke(RosterChange(VoiceRosterChangeKind.Updated, SnapshotOf(current, channelId), channelId));
        }
        var callStartedAt = CallStartedAtFor(channelId);
        var peers = allSessions.Where(session => session.SessionId != current.SessionId && session.State == "active").ToArray();
        var syncSnapshotRecord = await _backplane.GetSyncSnapshotAsync(channelId, cancellationToken);
        JsonElement? syncState = null;
        if (syncSnapshotRecord is { PayloadJson: { } payloadJson } && DateTimeOffset.UtcNow - syncSnapshotRecord.UpdatedAt < MaxSyncSnapshotAge)
        {
            try { syncState = JsonDocument.Parse(payloadJson).RootElement.Clone(); }
            catch (JsonException) { syncState = null; }
        }

        await SendAsync(current, new
        {
            type = "signal_ready",
            sessionId = current.SessionId,
            callStartedAt,
            peers = peers.Select(peer => new
            {
                sessionId = peer.SessionId,
                userId = peer.UserId,
                displayName = peer.DisplayName,
                level = 0,
                muted = peer.Muted,
                outputMuted = peer.OutputMuted,
                avatarUrl = peer.AvatarUrl,
                accentColor = peer.AccentColor,
                joinedAt = peer.JoinedAt,
                callStartedAt,
                lastSeen = peer.LastSeen,
                screenSharing = peer.ScreenSharing,
                // Fonte da verdade dos anúncios do SFU: o cliente substitui os que tinha por esta lista (com ou sem retomada).
                media = MediaSnapshot(peer),
            }),
            syncState,
        }, cancellationToken);

        // Só entrada genuinamente NOVA anuncia peer_joined — numa retomada
        // (mesma instância ou cross-instance), ninguém que já conhecia essa
        // sessionId precisa de nada: ela nunca saiu do roster global. Quem
        // ficou de fora enquanto a sessão lingava (nunca viu peer_joined,
        // porque estava com o socket fechado) descobre o resto da sala
        // sozinho pelo `signal_ready` que acabou de receber, e oferece
        // (`offerToPeer`) a quem ainda não tem um par local — sem precisar
        // de um peer_joined redundante.
        if (!isResume)
        {
            var payload = JsonSerializer.SerializeToElement(BuildPeerInfo("peer_joined", current, channelId));
            await _backplane.PublishEventAsync(BuildEnvelope("peer_joined", channelId, null, current.SessionId, payload), cancellationToken);
        }

        var buffer = new byte[16 * 1024];
        var closedCleanly = false;
        var leaseWatch = new LeaseWatch();
        // M1 (revisão de 2026-11-01): enquanto o socket está aberto, o lease é renovado
        // pelo próprio servidor — atividade real do socket conta como vida, mesmo que o
        // cliente fique calado (WebView2 na bandeja com timers estrangulados). Sem isto,
        // cada heartbeat atrasado chegava com o lease vencido e virava 4012 → peer_left →
        // reentrada, em laço. O KeepAliveTimeout do UseWebSockets (Program.cs) derruba o
        // socket meio-aberto, então "aberto" aqui quer dizer que o navegador responde.
        using var leaseKeeperCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        var leaseKeeper = KeepLeaseWhileOpenAsync(channelId, current, socket, socketBinding, leaseWatch, leaseKeeperCts.Token);
        try
        {
            while (socket.State == WebSocketState.Open && current.IsCurrentBinding(socketBinding, socket) && !cancellationToken.IsCancellationRequested)
            {
                using var payloadStream = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await socket.ReceiveAsync(buffer, cancellationToken);
                    if (result.MessageType == WebSocketMessageType.Close)
                    {
                        closedCleanly = result.CloseStatus == WebSocketCloseStatus.NormalClosure;
                        return;
                    }
                    if (result.MessageType != WebSocketMessageType.Text) break;
                    await payloadStream.WriteAsync(buffer.AsMemory(0, result.Count), cancellationToken);
                } while (!result.EndOfMessage);

                // Um RunAsync antigo pode ter sido desbloqueado pelo Abort
                // feito durante Rebind. Ele não pode processar nem renovar
                // nada usando a geração/socket da retomada nova.
                if (!current.IsCurrentBinding(socketBinding, socket)) return;

                if (result.MessageType != WebSocketMessageType.Text || payloadStream.Length > 256_000) continue;
                var rawMessage = Encoding.UTF8.GetString(payloadStream.ToArray());
                // Eco do ping do popover "Conexão de voz" (RTT ao servidor):
                // responde na hora, antes do lease no backplane, para a medida
                // não incluir o Redis. Não repassa nem persiste nada.
                if (TryReadPing(rawMessage, out var pingId))
                {
                    current.Touch();
                    await TrySendAsync(current, new { type = "pong", id = pingId }, cancellationToken);
                    continue;
                }
                try
                {
                    // Redis/backplane é o plano de controle compartilhado,
                    // não o transporte da mídia. Uma oscilação transitória
                    // dele não pode escapar deste loop e abortar o WebSocket
                    // com 1006 — isso derrubava a presença e iniciava uma
                    // reconstrução de malha mesmo com o áudio P2P saudável.
                    var renewed = await _backplane.RenewSessionAsync(channelId, current.SessionId, _instanceId, current.Generation, SessionLeaseTtl, cancellationToken);
                    // `false` (não exceção) tem dois significados: o lease
                    // EXPIROU (>30s sem mensagem — aba estrangulada na bandeja,
                    // suspensão, Redis fora por mais que o TTL) e o roster
                    // global já não tem esta sessão; ou outra conexão
                    // reivindicou/transferiu a mesma sessionId (retomada em
                    // voo), e este socket ficou obsoleto. Só o primeiro é
                    // "sessão perdida": o cliente seguiria "conectado" e
                    // invisível para quem entrasse depois.
                    if (!renewed && await _backplane.GetSessionAsync(channelId, current.SessionId, cancellationToken) is null)
                    {
                        await CloseAsSessionLostAsync(channelId, current, socket, leaseWatch);
                        return;
                    }
                    await RouteSignalAsync(channelId, room, current, rawMessage, renewed, cancellationToken);
                }
                catch (OperationCanceledException) { throw; }
                catch (WebSocketException) { throw; }
                catch (ObjectDisposedException) { throw; }
                catch (Exception error)
                {
                    logger.LogWarning(error,
                        "Falha transitória no plano de controle da sinalização para {UserId} na sala {ChannelId}; mantendo o WebSocket aberto",
                        current.UserId, channelId);

                    // O heartbeat também alimenta o watchdog do navegador.
                    // Mesmo se o lease distribuído não pôde ser renovado
                    // neste instante, confirma que ESTE socket/processo está
                    // vivo. O próximo heartbeat tenta o Redis novamente.
                    if (IsHeartbeat(rawMessage))
                    {
                        current.Touch();
                        // rosterActive=false: o socket vive, mas o servidor não
                        // conseguiu confirmar a presença no roster global agora
                        // (o cliente mostra "Conexão instável", não "conectada").
                        Metrics.Increment(SignalingMetrics.Events.RosterUnconfirmed);
                        await SendAsync(current, new { type = "heartbeat_ack", rosterActive = false }, cancellationToken);
                    }
                }
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            logger.LogInformation("WebSocket WebRTC cancelado pelo transporte para {UserId} na sala {ChannelId}; estado={SocketState}", ticket.UserId, channelId, socket.State);
            Metrics.Increment(SignalingMetrics.Events.SocketCancelled);
        }
        catch (WebSocketException error) { logger.LogInformation(error, "WebSocket WebRTC encerrado de forma anormal para {UserId}", ticket.UserId); Metrics.Increment(SignalingMetrics.Events.SocketAbnormal); }
        catch (JsonException error) { logger.LogInformation(error, "Sinalização WebRTC inválida de {UserId}", ticket.UserId); Metrics.Increment(SignalingMetrics.Events.InvalidMessage); }
        finally
        {
            leaseKeeperCts.Cancel();
            try { await leaseKeeper; }
            catch (OperationCanceledException) { }
            var leaseLost = leaseWatch.Lost;
            if (!current.IsCurrentBinding(socketBinding, socket))
            {
                // Binding físico substituído por uma retomada na mesma
                // instância. A nova execução é a única dona do cleanup.
            }
            else if (current.TransferredAway)
            {
                // A posse já foi transferida para outra instância (ver
                // "session_transfer_away" em HandleBackplaneEventAsync) — não
                // linga, não remove, não anuncia peer_left: a sessão
                // continua viva do ponto de vista de todo mundo na sala.
            }
            else if (current.Evicted)
            {
                // Expulsa por EvictOtherPlatformSessionsAsync — quem assumiu a
                // exclusividade cross-plataforma já fez a remoção definitiva e
                // publicou peer_left; não repete nada aqui.
            }
            else if (leaseLost)
            {
                // O roster global já não tem esta sessão (lease expirou). A
                // remoção definitiva encontra o registro nulo e mesmo assim
                // publica peer_left/Left: quem ainda guardava a sessão antiga
                // a descarta antes de a mesma pessoa entrar de novo.
                await RemoveDefinitivelyAsync(channelId, room, current, CancellationToken.None);
            }
            else if (closedCleanly || current.LeftExplicitly)
            {
                logger.LogInformation("Sinalização: {UserId} saiu da sala {ChannelId} (sessão {SessionId})", current.UserId, channelId, current.SessionId);
                Metrics.Increment(current.LeftExplicitly ? SignalingMetrics.Events.LeftExplicit : SignalingMetrics.Events.LeftClean);
                await RemoveDefinitivelyAsync(channelId, room, current, cancellationToken);
            }
            else
            {
                await BeginLingerOrRemoveAsync(channelId, room, current);
            }
        }
    }

    /// Uma janela de linger já registrada no backplane. Quem encerrar primeiro
    /// (o timer da janela ou a saída explícita da aba) é o único que remove.
    private sealed class LingerEpisode(CancellationTokenSource cts, long generation)
    {
        private int _ended;
        public CancellationTokenSource Cts { get; } = cts;
        public long Generation { get; } = generation;
        public bool TryEnd() => Interlocked.Exchange(ref _ended, 1) == 0;
    }

    private sealed class LeaseWatch
    {
        private int _lost;
        public bool Lost => Volatile.Read(ref _lost) == 1;
        /// true só para quem marcou primeiro — um único fechamento 4012 por socket.
        public bool TryMarkLost() => Interlocked.Exchange(ref _lost, 1) == 0;
    }

    // Intervalo da renovação feita pelo servidor: um terço do TTL, com folga para duas falhas seguidas.
    private TimeSpan LeaseRenewInterval => TimeSpan.FromTicks(SessionLeaseTtl.Ticks / 3);

    /// Renova o lease enquanto o socket está aberto e este binding é o vigente. Só declara
    /// a sessão perdida (4012) quando o registro SUMIU de verdade do roster global (Redis
    /// reiniciado/limpo, queda do Redis maior que o TTL); renovação recusada com o registro
    /// presente é posse que mudou (retomada em voo) e não é decisão deste laço. Exceção
    /// transitória do backplane só é registrada — a próxima volta tenta de novo.
    private async Task KeepLeaseWhileOpenAsync(Guid channelId, Client current, WebSocket socket, long socketBinding, LeaseWatch watch, CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            try { await Task.Delay(LeaseRenewInterval, cancellationToken); }
            catch (OperationCanceledException) { return; }
            if (socket.State != WebSocketState.Open || !current.IsCurrentBinding(socketBinding, socket) || watch.Lost) return;
            try
            {
                if (await _backplane.RenewSessionAsync(channelId, current.SessionId, _instanceId, current.Generation, SessionLeaseTtl, cancellationToken)) continue;
                if (await _backplane.GetSessionAsync(channelId, current.SessionId, cancellationToken) is not null) continue;
                await CloseAsSessionLostAsync(channelId, current, socket, watch);
                return;
            }
            catch (OperationCanceledException) { return; }
            catch (Exception error)
            {
                logger.LogWarning(error, "Falha transitória ao renovar o lease da sessão {SessionId} na sala {ChannelId}; tentando de novo", current.SessionId, channelId);
            }
        }
    }

    private async Task CloseAsSessionLostAsync(Guid channelId, Client current, WebSocket socket, LeaseWatch watch)
    {
        if (!watch.TryMarkLost()) return;
        Metrics.Increment(SignalingMetrics.Events.SessionLost);
        logger.LogInformation("Sinalização: o registro da sessão {SessionId} de {UserId} na sala {ChannelId} sumiu do roster global; fechando com {Code} para o cliente entrar de novo", current.SessionId, current.UserId, channelId, SessionLostCloseCode);
        try
        {
            await current.SendLock.WaitAsync(CancellationToken.None);
            try { if (socket.State == WebSocketState.Open) await socket.CloseOutputAsync((WebSocketCloseStatus)SessionLostCloseCode, "Sessão perdida", CancellationToken.None); }
            finally { current.SendLock.Release(); }
        }
        catch (WebSocketException) { }
        catch (ObjectDisposedException) { }
        catch (InvalidOperationException) { }
    }

    private static bool TryReadPing(string raw, out string pingId)
    {
        pingId = "";
        if (raw.Length > 160 || !raw.Contains("\"ping\"", StringComparison.Ordinal)) return false;
        try
        {
            using var document = JsonDocument.Parse(raw);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String || type.GetString() != "ping") return false;
            pingId = root.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.String ? id.GetString() ?? "" : "";
            return pingId.Length is > 0 and <= 64;
        }
        catch (JsonException) { return false; }
    }

    private static bool IsHeartbeat(string raw)
    {
        try
        {
            using var document = JsonDocument.Parse(raw);
            return document.RootElement.TryGetProperty("type", out var type)
                && type.ValueKind == JsonValueKind.String
                && type.GetString() == "heartbeat";
        }
        catch (JsonException) { return false; }
    }

    private async Task RegisterFreshSessionAsync(Guid channelId, Client current, CancellationToken cancellationToken)
    {
        var record = new VoiceSessionRecord(
            channelId, current.SessionId, current.UserId, _instanceId, current.DisplayName, current.AvatarUrl, current.AccentColor,
            false, false, false, false, false, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow, "active", DateTimeOffset.UtcNow.Add(SessionLeaseTtl), 0);
        await _backplane.RegisterSessionAsync(record, SessionLeaseTtl, cancellationToken);
        current.SetGeneration(record.Generation);
    }

    /// Saída definitiva (fechamento normal, ou vaga adormecida que expirou
    /// sem retomada) — remove do roster global de forma CONDICIONAL (só se
    /// ainda formos os donos, generation batendo: uma rotina antiga nunca
    /// remove uma sessão que já foi transferida/retomada por outra
    /// instância) e anuncia `peer_left` exatamente uma vez.
    private async Task RemoveDefinitivelyAsync(Guid channelId, ConcurrentDictionary<Guid, Client> room, Client client, CancellationToken cancellationToken, long? lingerGeneration = null, bool awaitedClaimGrace = false)
    {
        var record = await _backplane.GetSessionAsync(channelId, client.SessionId, cancellationToken);
        if (lingerGeneration is not null && record is { State: "active" }) return; // a retomada venceu a corrida com o timer antigo
        // "claimed" = uma retomada já reivindicou a vaga (ticket emitido,
        // TryClaimLingeringSessionAsync rodou) mas o handshake do WebSocket
        // ainda não terminou de chegar até RunAsync/TryTransferSessionAsync.
        // BUG REAL corrigido aqui: o timer antigo de linger, ao encontrar
        // "claimed", removia a sessão usando a geração ATUAL da própria
        // reivindicação (só porque o estado batia), publicando peer_left para
        // uma retomada que ia terminar de se conectar instantes depois. Uma
        // vaga "claimed" NUNCA tem `ExpiresAt` além do prazo original de
        // linger (é sempre min(resto do linger, TTL do ticket) — ver
        // TryClaimLingeringSessionAsync), então esperar só até `ExpiresAt` não
        // ajuda: numa retomada perto do fim da janela, os dois prazos vencem
        // quase no MESMO instante, sem tempo real para o handshake de rede
        // (mais lento desde a migração pro Railway) terminar. Por isso a
        // espera extra aqui é um prazo FIXO (EffectiveClaimHandshakeGrace),
        // não o TTL da própria reivindicação — e só uma vez por episódio
        // (`awaitedClaimGrace`), para nunca esperar indefinidamente.
        if (!awaitedClaimGrace && lingerGeneration is not null && record?.State == "claimed")
        {
            try { await Task.Delay(EffectiveClaimHandshakeGrace, cancellationToken); }
            catch (OperationCanceledException) { return; }
            if (client.TransferredAway) return;
            await RemoveDefinitivelyAsync(channelId, room, client, cancellationToken, lingerGeneration, awaitedClaimGrace: true);
            return;
        }
        var generationToRemove = record?.State == "claimed" && lingerGeneration is not null ? record.Generation : lingerGeneration ?? record?.Generation;
        var removed = record is not null && generationToRemove is not null && record.InstanceId == _instanceId
            && await _backplane.TryRemoveSessionAsync(channelId, client.SessionId, _instanceId, generationToRemove.Value, cancellationToken);
        if (record is not null && !removed) return; // outra instância/geração já assumiu; esta limpeza ficou obsoleta
        RemoveClientLocal(room, client);
        ForgetCallIfLocallyEmpty(channelId, room);
        var conductorCleared = await _backplane.ClearSyncSnapshotIfConductorAsync(channelId, client.SessionId, cancellationToken);
        if (conductorCleared) await PublishSyncStopAsync(channelId, client.SessionId, cancellationToken);
        if (removed || record is null)
        {
            await PublishPeerLeftAsync(channelId, client, cancellationToken);
            RosterChanged?.Invoke(RosterChange(VoiceRosterChangeKind.Left, SnapshotOf(client, channelId), channelId));
        }
    }

    private void RemoveClientLocal(ConcurrentDictionary<Guid, Client> room, Client client)
    {
        room.TryRemove(client.SessionId, out _);
        client.SendLock.Dispose();
    }

    private async Task PublishPeerLeftAsync(Guid channelId, Client client, CancellationToken cancellationToken)
    {
        var payload = JsonSerializer.SerializeToElement(new { type = "peer_left", sessionId = client.SessionId, userId = client.UserId });
        await _backplane.PublishEventAsync(BuildEnvelope("peer_left", channelId, null, client.SessionId, payload), cancellationToken);
    }

    private async Task PublishSyncStopAsync(Guid channelId, Guid senderSessionId, CancellationToken cancellationToken)
    {
        var relay = JsonSerializer.SerializeToElement(new { type = "sync_state", senderSessionId, active = false, payload = (object?)null });
        await _backplane.PublishEventAsync(BuildEnvelope("room_broadcast", channelId, null, senderSessionId, relay), cancellationToken);
    }

    public const int EvictedByOtherPlatformCloseCode = 4011;

    /// Exclusividade cross-PLATAFORMA (web vs desktop), o "você está em uma
    /// chamada em outro lugar": uma conta só deveria estar numa
    /// chamada de voz por vez. A conexão mais NOVA expulsa qualquer sessão mais
    /// ANTIGA do MESMO usuário com plataforma DIFERENTE, em QUALQUER sala — mas
    /// NUNCA entre duas sessões da MESMA plataforma (duas abas/dispositivos do
    /// mesmo navegador continuam coexistindo de propósito, ver
    /// app/workspace-client/voice-roster.ts e arquitetura.md). Chamado só na
    /// entrada de uma sessão genuinamente NOVA (nunca numa retomada — ver
    /// RunAsync), antes dela entrar no roster.
    ///
    /// LIMITAÇÃO CONHECIDA: só alcança sessões conectadas a ESTA instância do
    /// processo (`_rooms` é por-processo; o roster GLOBAL do backplane só sabe
    /// listar sessões por SALA, nunca "todas as sessões de um usuário, em
    /// qualquer sala, em qualquer instância" — não existe esse índice em
    /// `IVoiceRealtimeBackplane` hoje). Numa sessão antiga hospedada em OUTRA
    /// réplica (só possível com REDIS_URL configurada), esta função não a
    /// encontra e não a expulsa. Resolver isso de verdade exigiria um novo
    /// índice reverso por usuário mantido atomicamente ao lado de
    /// registro/remoção/transferência de sessão em VoiceRealtimeBackplane.cs —
    /// superfície grande e sensível (scripts Lua do Redis inclusos) que não foi
    /// tocada aqui para não arriscar o fluxo de retomada/roster já testado. Em
    /// produção de instância única (sem REDIS_URL, o padrão hoje) isso não é
    /// uma lacuna real: `_rooms` já contém todas as sessões do processo.
    private async Task EvictOtherPlatformSessionsAsync(Guid userId, string platform, CancellationToken cancellationToken)
    {
        var others = _rooms
            .SelectMany(room => room.Value.Values.Select(client => (ChannelId: room.Key, Client: client)))
            .Where(entry => entry.Client.UserId == userId && entry.Client.Socket.State == WebSocketState.Open && !string.Equals(entry.Client.Platform, platform, StringComparison.Ordinal))
            .ToArray();
        foreach (var (channelId, client) in others)
        {
            client.MarkEvicted();
            await TrySendAsync(client, new { type = "evicted_by_other_platform" }, CancellationToken.None);
            try { await client.Socket.CloseOutputAsync((WebSocketCloseStatus)EvictedByOtherPlatformCloseCode, "Conectado em outra plataforma", CancellationToken.None); }
            catch (WebSocketException) { }
            catch (ObjectDisposedException) { }
            finally { try { client.Socket.Abort(); } catch (ObjectDisposedException) { } }
            if (_rooms.TryGetValue(channelId, out var room))
                await RemoveDefinitivelyAsync(channelId, room, client, cancellationToken);
            logger.LogInformation("Sinalização: {UserId} foi desconectado da sala {ChannelId} (sessão {SessionId}) por conectar em outra plataforma", client.UserId, channelId, client.SessionId);
            Metrics.Increment(SignalingMetrics.Events.EvictedOtherPlatform);
        }
    }

    /// Não remove a vaga na hora: dá `EffectiveLingerGrace` para a mesma
    /// conta reconectar (na mesma instância ou em outra — ver
    /// `CreateTicketAsync`/`TryClaimLingeringSessionAsync`) sem que ninguém
    /// mais na sala fique sabendo que algo caiu.
    private async Task BeginLingerOrRemoveAsync(Guid channelId, ConcurrentDictionary<Guid, Client> room, Client client)
    {
        var cts = new CancellationTokenSource();
        client.LingerCts = cts;
        var grace = EffectiveLingerGrace;
        logger.LogInformation("Sinalização: {UserId} caiu da sala {ChannelId} (sessão {SessionId}); aguardando reconexão por {Grace}s", client.UserId, channelId, client.SessionId, grace.TotalSeconds);
        Metrics.Increment(SignalingMetrics.Events.LingerStarted);
        // Lido antes: MarkSessionLingeringAsync apaga os anúncios guardados (só esta instância, dona da sessão, escreve nela).
        var beforeLinger = await _backplane.GetSessionAsync(channelId, client.SessionId, CancellationToken.None);
        var lingering = await _backplane.MarkSessionLingeringAsync(channelId, client.SessionId, _instanceId, client.Generation, grace, CancellationToken.None);
        if (lingering is null)
        {
            cts.Dispose();
            client.LingerCts = null;
            // Sem registro nenhum (lease já expirado): a sessão sumiu do roster
            // global sem ninguém ser avisado. Remove de vez, com peer_left/Left,
            // em vez de só apagar o socket local em silêncio. Com registro de
            // outra geração/instância, a posse mudou e a limpeza é só local.
            if (await _backplane.GetSessionAsync(channelId, client.SessionId, CancellationToken.None) is null)
            {
                await RemoveDefinitivelyAsync(channelId, room, client, CancellationToken.None);
                return;
            }
            room.TryRemove(new KeyValuePair<Guid, Client>(client.SessionId, client));
            client.SendLock.Dispose();
            ForgetCallIfLocallyEmpty(channelId, room);
            return;
        }
        var episode = new LingerEpisode(cts, lingering.Generation);
        client.BeginLingering(episode);
        // A aba avisou a saída enquanto o socket fechava (beacon chegou antes
        // de a vaga existir): encerra já, sem esperar a janela.
        if (client.LeftExplicitly && episode.TryEnd())
        {
            logger.LogInformation("Sinalização: {UserId} saiu da sala {ChannelId} (sessão {SessionId}) — saída avisada pela aba", client.UserId, channelId, client.SessionId);
            await RemoveDefinitivelyAsync(channelId, room, client, CancellationToken.None, lingering.Generation);
            return;
        }
        await AnnounceLingeringMediaStopAsync(channelId, client, beforeLinger);
        _ = Task.Delay(grace, cts.Token).ContinueWith(async task =>
        {
            if (task.IsCanceled) return; // retomado (mesma instância) ou transferido (outra instância) dentro da janela
            if (!episode.TryEnd()) return; // a saída explícita da aba já removeu
            if (client.TransferredAway) return;
            Metrics.Increment(SignalingMetrics.Events.LingerExpired);
            await RemoveDefinitivelyAsync(channelId, room, client, CancellationToken.None, lingering.Generation);
        }, TaskScheduler.Default);
    }

    /// Saída abrupta (crash, app morto, rede): a capa "Assistir" e o "Ao vivo" saíam só no fim dos 75 s do linger.
    /// Publica `media_stop` (reason "linger") do anúncio guardado — quem assiste tira a capa, mas mantém o que já assiste
    /// (a mídia segue pelo SFU) — e tira a tela da presença. Se a sessão retomar, quem transmite reanuncia.
    private async Task AnnounceLingeringMediaStopAsync(Guid channelId, Client client, VoiceSessionRecord? beforeLinger)
    {
        foreach (var announcement in new[] { beforeLinger?.ScreenAnnouncement, beforeLinger?.CameraAnnouncement }.OfType<VoiceMediaAnnouncement>())
            await BroadcastToRoomAsync(channelId, client.SessionId, new { type = "media_stop", senderSessionId = client.SessionId, kind = announcement.Kind, streamId = announcement.StreamId, reason = "linger" }, CancellationToken.None);
        // Tela E sessão sincronizada: quem caiu não está apresentando nada (o "Ao vivo" do condutor ficava os 75 s).
        if (!client.ScreenSharing && !client.SyncSession && !client.SyncSessionConductor) return;
        client.UpdatePresence(0, client.Muted, client.OutputMuted, false, false, false);
        if (client.TryClaimGlobalBroadcast(GlobalSpeakingLevelThreshold))
            RosterChanged?.Invoke(RosterChange(VoiceRosterChangeKind.Updated, SnapshotOf(client, channelId), channelId));
    }

    /// `heartbeat.media = { screenSharing, syncSession, syncSessionConductor }`: só vale com os três booleanos.
    internal static bool TryReadHeartbeatMedia(JsonElement root, out bool screenSharing, out bool syncSession, out bool syncSessionConductor)
    {
        screenSharing = syncSession = syncSessionConductor = false;
        if (!root.TryGetProperty("media", out var media) || media.ValueKind != JsonValueKind.Object) return false;
        static bool? Flag(JsonElement owner, string name) =>
            owner.TryGetProperty(name, out var element) && element.ValueKind is JsonValueKind.True or JsonValueKind.False ? element.GetBoolean() : null;
        if (Flag(media, "screenSharing") is not { } screen || Flag(media, "syncSession") is not { } sync || Flag(media, "syncSessionConductor") is not { } conductor) return false;
        (screenSharing, syncSession, syncSessionConductor) = (screen, sync, conductor);
        return true;
    }

    /// Aplica a presença declarada pela própria sessão: memória, roster global, `presence_state` para a sala e, se o que
    /// a sidebar mostra mudou, `Updated` para o hub de workspace. Usado pelo `presence_update` e pela reafirmação do heartbeat.
    private async Task ApplyPresenceAsync(Guid channelId, Client sender, int level, bool muted, bool outputMuted, bool screenSharing, bool syncSession, bool syncSessionConductor, CancellationToken cancellationToken)
    {
        sender.UpdatePresence(level, muted, outputMuted, screenSharing, syncSession, syncSessionConductor);
        // Presença "quente" replicada no roster global — não fica mais
        // isolada por processo: qualquer instância que consultar o
        // roster (ex.: outro participante entrando agora) vê o estado atual.
        await _backplane.UpdateSessionPresenceAsync(channelId, sender.SessionId, _instanceId, sender.Generation, muted, outputMuted, screenSharing, syncSession, syncSessionConductor, SessionLeaseTtl, cancellationToken);
        await BroadcastPresenceStateAsync(channelId, sender, cancellationToken);
        if (sender.TryClaimGlobalBroadcast(GlobalSpeakingLevelThreshold))
            RosterChanged?.Invoke(RosterChange(VoiceRosterChangeKind.Updated, SnapshotOf(sender, channelId), channelId));
    }

    /// Perfil trocado no meio da chamada: atualiza as sessões do usuário nesta instância, o roster global (quem entrar
    /// depois), a sala (`presence_state`) e o hub de workspace (`Updated`). Não conta como sinal de vida.
    /// LIMITAÇÃO: sessão hospedada em outra réplica só se atualiza ao entrar de novo (mesma lacuna de LeaveSessionsAsync).
    public async Task UpdateUserIdentityAsync(Guid userId, string displayName, string? avatarUrl, string accentColor, CancellationToken cancellationToken)
    {
        var sessions = _rooms
            .SelectMany(room => room.Value.Values.Select(client => (ChannelId: room.Key, Client: client)))
            .Where(entry => entry.Client.UserId == userId)
            .ToArray();
        foreach (var (channelId, client) in sessions)
        {
            if (!client.UpdateIdentity(displayName, avatarUrl, accentColor)) continue;
            try
            {
                await _backplane.UpdateSessionIdentityAsync(channelId, client.SessionId, _instanceId, displayName, avatarUrl, accentColor, cancellationToken);
                // Saiu ou está em linger: a memória fica certa para a retomada, mas nada é anunciado (não pode reaparecer na sala).
                if (client.LastSeen == 0 || client.Socket.State != WebSocketState.Open) continue;
                await BroadcastPresenceStateAsync(channelId, client, cancellationToken);
                RosterChanged?.Invoke(RosterChange(VoiceRosterChangeKind.Updated, SnapshotOf(client, channelId), channelId));
            }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                // O perfil já foi salvo: uma falha do backplane não pode virar erro ao salvar.
                logger.LogWarning(error, "Falha ao atualizar o perfil de {UserId} na sessão de voz {SessionId}", userId, client.SessionId);
            }
        }
    }

    private Task BroadcastPresenceStateAsync(Guid channelId, Client sender, CancellationToken cancellationToken)
    {
        var presence = sender.Snapshot(channelId);
        var update = new
        {
            type = "presence_state",
            sessionId = sender.SessionId,
            userId = sender.UserId,
            displayName = presence.DisplayName,
            level = presence.Level,
            muted = presence.Muted,
            outputMuted = presence.OutputMuted,
            screenSharing = presence.ScreenSharing,
            syncSession = presence.SyncSession,
            syncSessionConductor = presence.SyncSessionConductor,
            avatarUrl = presence.AvatarUrl,
            accentColor = presence.AccentColor,
            joinedAt = presence.JoinedAt,
            callStartedAt = CallStartedAtFor(channelId),
            lastSeen = presence.LastSeen,
        };
        return BroadcastToRoomAsync(channelId, sender.SessionId, update, cancellationToken);
    }

    private async Task RouteSignalAsync(Guid channelId, ConcurrentDictionary<Guid, Client> room, Client sender, string raw, bool rosterActive, CancellationToken cancellationToken)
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
            var syncSessionConductor = root.TryGetProperty("syncSessionConductor", out var syncSessionConductorElement) && syncSessionConductorElement.ValueKind is JsonValueKind.True or JsonValueKind.False && syncSessionConductorElement.GetBoolean();
            await ApplyPresenceAsync(channelId, sender, level, muted, outputMuted, screenSharing, syncSession, syncSessionConductor, cancellationToken);
            return;
        }
        if (type == "heartbeat")
        {
            // Só renova "estou vivo" (LastSeen local) — RenewSessionAsync do
            // lease global já rodou pra QUALQUER mensagem recebida, um pouco
            // acima em RunAsync. heartbeat_ack deixa o cliente detectar um
            // socket meio-aberto (proxy engoliu o FIN mas não entrega mais
            // nada) sem depender só do timeout nativo do navegador — mesmo
            // padrão já usado por WorkspaceRealtimeRegistry.
            sender.Touch();
            // Reafirmação do que a sessão apresenta (`media`, 2026-12-02): o bit de tela/sessão sincronizada só mudava
            // numa transição, e uma transição perdida (socket meio-aberto, aviso nunca enviado, aba sem microfone e
            // portanto sem presence_update) deixava o "Ao vivo" fantasma para sempre. A cada 10 s o cliente manda o
            // estado verdadeiro; divergência é aplicada como um presence_update (sem mexer em nível/mudo). Cliente
            // antigo não manda o campo e nada muda.
            if (TryReadHeartbeatMedia(root, out var screenNow, out var syncNow, out var conductorNow)
                && (screenNow != sender.ScreenSharing || syncNow != sender.SyncSession || conductorNow != sender.SyncSessionConductor))
            {
                if ((sender.ScreenSharing && !screenNow) || (sender.SyncSessionConductor && !conductorNow))
                {
                    Metrics.Increment(SignalingMetrics.Events.GhostScreenCleared);
                    logger.LogInformation("Sinalização: o heartbeat de {UserId} (sessão {SessionId}) corrigiu um \"Ao vivo\" que não existia mais (tela {Screen}→{ScreenNow}, condutor {Conductor}→{ConductorNow})", sender.UserId, sender.SessionId, sender.ScreenSharing, screenNow, sender.SyncSessionConductor, conductorNow);
                }
                await ApplyPresenceAsync(channelId, sender, sender.Level, sender.Muted, sender.OutputMuted, screenNow, syncNow, conductorNow, cancellationToken);
            }
            // rosterActive: o lease global foi renovado agora (presença confirmada
            // pelo servidor). Cliente antigo ignora o campo.
            await SendAsync(sender, new { type = "heartbeat_ack", rosterActive }, cancellationToken);
            return;
        }
        if (type == "media_stop")
        {
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : null;
            var streamId = root.TryGetProperty("streamId", out var streamElement) ? streamElement.GetString() : null;
            if (kind is not ("screen" or "camera") || string.IsNullOrWhiteSpace(streamId) || streamId.Length > 180) return;
            var update = new { type = "media_stop", senderSessionId = sender.SessionId, kind, streamId };
            await BroadcastToRoomAsync(channelId, sender.SessionId, update, cancellationToken);
            // Só apaga o anúncio guardado se for deste stream: a parada de um ID antigo não leva a transmissão atual.
            await _backplane.SetSessionMediaAnnouncementAsync(channelId, sender.SessionId, _instanceId, sender.Generation, kind, null, streamId, SessionLeaseTtl, cancellationToken);
            return;
        }
        if (type == "sfu_media_state")
        {
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : null;
            var streamId = root.TryGetProperty("streamId", out var streamElement) ? streamElement.GetString() : null;
            var active = root.TryGetProperty("active", out var activeElement) &&
                activeElement.ValueKind is JsonValueKind.True or JsonValueKind.False && activeElement.GetBoolean();
            // Tela e, desde o ADR 0003, webcam pelo SFU. Só identificadores opacos e flags: nunca SDP nem mídia.
            if (kind is not ("screen" or "camera") || string.IsNullOrWhiteSpace(streamId) || streamId.Length > 180) return;
            // E2EE (ADR 0004): só o aviso de que os quadros vêm cifrados; a chave nunca passa por aqui.
            var e2ee = root.TryGetProperty("e2ee", out var e2eeElement) && e2eeElement.ValueKind == JsonValueKind.True;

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
                sfuTracks = tracks,
                e2ee,
            };
            // Fonte da verdade (ARQ-08): o anúncio vigente fica no registro da sessão e sai em signal_ready/peer_joined.
            // Guarda ANTES de avisar a sala: com a ordem inversa, quem retomava exatamente nesse instante recebia o aviso
            // e depois um snapshot sem ele, que o apagava (e nada o reenviava).
            var announcement = active && sfuSessionId is not null && tracks is { } validTracks ? new VoiceMediaAnnouncement(kind, streamId, sfuSessionId, validTracks.GetRawText(), e2ee) : null;
            await _backplane.SetSessionMediaAnnouncementAsync(channelId, sender.SessionId, _instanceId, sender.Generation, kind, announcement, announcement is null ? streamId : null, SessionLeaseTtl, cancellationToken);
            await BroadcastToRoomAsync(channelId, sender.SessionId, update, cancellationToken);
            return;
        }
        if (type == "sync_state")
        {
            var active = root.TryGetProperty("active", out var activeElement) &&
                activeElement.ValueKind is JsonValueKind.True or JsonValueKind.False && activeElement.GetBoolean();
            var epoch = root.TryGetProperty("epoch", out var epochElement) ? epochElement.GetString() : null;
            var revision = root.TryGetProperty("revision", out var revisionElement) && revisionElement.TryGetInt64(out var rev) ? rev : 0;
            if (string.IsNullOrWhiteSpace(epoch) || epoch.Length > 100) return;

            var mediaUrl = active && root.TryGetProperty("mediaUrl", out var mediaUrlElement) ? mediaUrlElement.GetString() : null;
            var id = active && root.TryGetProperty("id", out var idElement) ? idElement.GetString() : null;
            if (active && (string.IsNullOrWhiteSpace(id) || id.Length > 100 || string.IsNullOrWhiteSpace(mediaUrl) || mediaUrl.Length > 2000)) return;

            // Fonte ÚNICA de verdade: o backplane (mesmo em memória de
            // instância única) decide atomicamente se esta escrita é aceita
            // — nunca um cache local que possa divergir do que outra
            // instância já aceitou. Ver IVoiceRealtimeBackplane.TryApplySyncStateAsync
            // e VoiceBackplaneStore.ApplySyncState/o script Lua do Redis
            // para a regra completa (epoch/revision/condutor + histórico de
            // epochs aposentados por sequência monotônica).
            var write = new SyncStateWrite(sender.SessionId, epoch, revision, active, active ? root.Clone().GetRawText() : null);
            var outcome = await _backplane.TryApplySyncStateAsync(channelId, write, MaxSyncSnapshotAge, cancellationToken);
            if (!outcome.Accepted) return;

            var relay = new { type = "sync_state", senderSessionId = sender.SessionId, active, payload = active ? root.Clone() : (JsonElement?)null };
            await BroadcastToRoomAsync(channelId, sender.SessionId, relay, cancellationToken);
            return;
        }
        if (type == "sfu_republish_request")
        {
            // Espectador avisando quem transmite que a publicação SFU dele
            // ficou inválida (o proxy respondeu "Track remota indisponível").
            // Só sinalização 1:1: o servidor não sabe nada da mídia e só anexa
            // a identidade do remetente.
            if (!root.TryGetProperty("targetSessionId", out var republishTarget) || !republishTarget.TryGetGuid(out var republishTargetId) || republishTargetId == sender.SessionId) return;
            var streamId = root.TryGetProperty("streamId", out var streamElement) && streamElement.ValueKind == JsonValueKind.String ? streamElement.GetString() : null;
            var sfuSessionId = root.TryGetProperty("sfuSessionId", out var sessionElement) && sessionElement.ValueKind == JsonValueKind.String ? sessionElement.GetString() : null;
            if (string.IsNullOrWhiteSpace(streamId) || streamId.Length > 180 || sfuSessionId is { Length: > 180 }) return;
            var republish = JsonSerializer.SerializeToElement(new { type, senderSessionId = sender.SessionId, streamId, sfuSessionId });
            await _backplane.PublishEventAsync(BuildEnvelope("signal", channelId, republishTargetId, sender.SessionId, republish), cancellationToken);
            return;
        }
        if (type is "offer" or "answer" or "ice_candidate")
        {
            if (!root.TryGetProperty("targetSessionId", out var targetElement) || !targetElement.TryGetGuid(out var targetSessionId)) return;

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

            // Sempre pelo backplane, nunca "tenta local primeiro" — evita
            // entrega duplicada (a própria instância também é assinante do
            // seu backplane) e funciona igual em instância única (o
            // backplane em memória entrega na hora, sem round-trip de rede)
            // ou multi-instância (Redis Pub/Sub leva a mensagem para a
            // réplica que tiver a sessão-alvo conectada).
            var payload = JsonSerializer.SerializeToElement(forwarded);
            await _backplane.PublishEventAsync(BuildEnvelope("signal", channelId, targetSessionId, sender.SessionId, payload), cancellationToken);
        }
    }

    /// Publica um evento de sala inteira (presence_state/media_stop/
    /// sfu_media_state/sync_state relay) pelo backplane — a entrega local de
    /// verdade acontece só em `HandleBackplaneEventAsync` (inclusive para
    /// esta MESMA instância), nunca duas vezes.
    private Task BroadcastToRoomAsync(Guid channelId, Guid senderSessionId, object message, CancellationToken cancellationToken)
    {
        var payload = JsonSerializer.SerializeToElement(message);
        return _backplane.PublishEventAsync(BuildEnvelope("room_broadcast", channelId, null, senderSessionId, payload), cancellationToken);
    }

    /// Único ponto de entrega de eventos do backplane — cobre tanto os
    /// publicados por OUTRAS instâncias quanto os publicados por ESTA mesma
    /// (nunca há um caminho "direto" paralelo, ver comentário em
    /// RouteSignalAsync/BroadcastToRoomAsync). Nunca deixa uma exceção do
    /// processamento virar uma task rejeitada sem observação — a
    /// implementação do backplane (`InMemoryVoiceRealtimeBackplane`/
    /// `RedisVoiceRealtimeBackplane`) já envolve a chamada com try/catch,
    /// mas repetimos aqui porque esta é a fronteira que mexe em sockets.
    private async Task HandleBackplaneEventAsync(BackplaneEnvelope envelope)
    {
        try
        {
            if (!_rooms.TryGetValue(envelope.RoomId, out var room)) return;
            switch (envelope.EventType)
            {
                case "signal":
                    if (envelope.TargetSessionId is { } targetId && room.TryGetValue(targetId, out var target) && target.Socket.State == WebSocketState.Open)
                        await SendRawAsync(target, envelope.Payload!.Value.GetRawText(), CancellationToken.None);
                    return;
                case "peer_joined":
                case "room_broadcast":
                    await Task.WhenAll(room.Values
                        .Where(client => client.SessionId != envelope.SessionId && client.Socket.State == WebSocketState.Open)
                        .Select(client => TrySendRawAsync(client, envelope.Payload!.Value.GetRawText())));
                    return;
                case "peer_left":
                    room.TryRemove(envelope.SessionId, out _); // se essa sessão estava conectada AQUI também (não deveria, mas por segurança) — nunca deixa um par fantasma local
                    await Task.WhenAll(room.Values
                        .Where(client => client.SessionId != envelope.SessionId && client.Socket.State == WebSocketState.Open)
                        .Select(client => TrySendRawAsync(client, envelope.Payload!.Value.GetRawText())));
                    return;
                case "session_transfer_away":
                    if (envelope.Payload is { } payload && payload.TryGetProperty("oldInstanceId", out var oldInstanceElement) && oldInstanceElement.GetString() == _instanceId
                        && room.TryGetValue(envelope.SessionId, out var oldClient))
                    {
                        oldClient.MarkTransferredAway();
                        oldClient.LingerCts?.Cancel();
                        RemoveClientLocal(room, oldClient);
                        ForgetCallIfLocallyEmpty(envelope.RoomId, room);
                    }
                    return;
                case "room_closed":
                    foreach (var client in room.Values.ToArray())
                    {
                        client.LingerCts?.Cancel();
                        if (client.Socket.State == WebSocketState.Open)
                        {
                            try { await client.Socket.CloseOutputAsync((WebSocketCloseStatus)4004, "Sala removida", CancellationToken.None); }
                            catch (WebSocketException) { }
                        }
                        var record = await _backplane.GetSessionAsync(envelope.RoomId, client.SessionId, CancellationToken.None);
                        if (record is not null && record.InstanceId == _instanceId)
                            await _backplane.TryRemoveSessionAsync(envelope.RoomId, client.SessionId, _instanceId, record.Generation, CancellationToken.None);
                        room.TryRemove(new KeyValuePair<Guid, Client>(client.SessionId, client));
                        client.Socket.Abort();
                    }
                    _rooms.TryRemove(envelope.RoomId, out _);
                    _callStartedAt.TryRemove(envelope.RoomId, out _);
                    await _backplane.ClearRoomSyncSnapshotAsync(envelope.RoomId, CancellationToken.None);
                    return;
            }
        }
        catch (Exception error)
        {
            logger.LogWarning(error, "Sinalização: falha ao processar evento {EventType} do backplane", envelope.EventType);
        }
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

    private static async Task TrySendRawAsync(Client client, string message)
    {
        try { await SendRawAsync(client, message, CancellationToken.None); }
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

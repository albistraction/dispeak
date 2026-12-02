using System.Collections.Concurrent;

namespace Circulo.Api;

/// Contadores da sinalização de voz desta instância (desde o início do processo), para monitorar chamadas e
/// transmissões sem telemetria externa (OBS-02): só números de eventos do ciclo de vida da sessão — nunca mídia, IP,
/// candidato ICE, SDP ou token. Lidos pelo painel do administrador (`GET /api/admin/realtime`) e resumidos no log a
/// cada 5 minutos por `SignalingMetricsReporter`.
public sealed class SignalingMetrics
{
    /// Nomes fixos dos eventos (a chave que aparece no JSON e no log).
    public static class Events
    {
        public const string TicketIssued = "ticket_issued";
        public const string TicketRetryResume = "ticket_retry_resume";
        public const string Joined = "joined";
        public const string ResumedLocal = "resumed_local";
        public const string ResumedTransfer = "resumed_transfer";
        public const string ResumeExpired = "resume_expired";
        public const string LingerStarted = "linger_started";
        public const string LingerExpired = "linger_expired";
        public const string LeftClean = "left_clean";
        public const string LeftExplicit = "left_explicit";
        public const string SessionLost = "session_lost";
        public const string EvictedOtherPlatform = "evicted_other_platform";
        public const string SocketAbnormal = "socket_abnormal";
        public const string SocketCancelled = "socket_cancelled";
        public const string InvalidMessage = "invalid_message";
        public const string RosterUnconfirmed = "roster_unconfirmed";
        public const string ScreenAnnounced = "screen_announced";
        public const string ScreenStopped = "screen_stopped";
        public const string GhostScreenCleared = "ghost_screen_cleared";
        public const string ConnectionReport = "connection_report";
    }

    private readonly ConcurrentDictionary<string, long> _counters = new(StringComparer.Ordinal);

    public DateTimeOffset StartedAt { get; } = DateTimeOffset.UtcNow;

    public void Increment(string name, long by = 1) => _counters.AddOrUpdate(name, by, (_, value) => value + by);

    public long Get(string name) => _counters.TryGetValue(name, out var value) ? value : 0;

    /// Cópia ordenada por nome (estável para o JSON e para o diff do log).
    public IReadOnlyDictionary<string, long> Snapshot() =>
        new SortedDictionary<string, long>(_counters.ToDictionary(pair => pair.Key, pair => pair.Value), StringComparer.Ordinal);

    /// O que mudou desde `previous` (só chaves com diferença positiva) — o resumo periódico do log.
    public static IReadOnlyDictionary<string, long> Delta(IReadOnlyDictionary<string, long> previous, IReadOnlyDictionary<string, long> current)
    {
        var delta = new SortedDictionary<string, long>(StringComparer.Ordinal);
        foreach (var (key, value) in current)
        {
            var diff = value - (previous.TryGetValue(key, out var before) ? before : 0);
            if (diff > 0) delta[key] = diff;
        }
        return delta;
    }
}

/// Uma sessão conectada a esta instância no retrato de monitoramento. `RosterState` é o estado no roster global
/// (active/lingering/claimed, ou "missing" quando sumiu — a sessão está invisível para a sala).
public sealed record SignalingSessionHealth(
    Guid ChannelId, Guid SessionId, Guid UserId, string Platform, string State, string RosterState,
    long ConnectedSeconds, long LastSeenSecondsAgo, bool ScreenSharing, bool ScreenAnnounced, bool CameraAnnounced, bool SyncConductor);

public sealed record SignalingHealthSnapshot(
    string InstanceId, DateTimeOffset StartedAt, bool Draining,
    int OpenSessions, int LingeringSessions, int ScreenSharingSessions, int SuspectGhostScreens,
    IReadOnlyDictionary<string, long> Counters, IReadOnlyList<SignalingSessionHealth> Sessions);

/// A cada 5 minutos, uma linha de log com o que aconteceu na sinalização desde a anterior e quantas sessões estão
/// abertas/lingando agora. Nada sai do processo: é o log do Railway.
public sealed class SignalingMetricsReporter(VoiceSignalingRegistry signaling, ILogger<SignalingMetricsReporter> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromMinutes(5);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var previous = signaling.Metrics.Snapshot();
        using var timer = new PeriodicTimer(Interval);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var current = signaling.Metrics.Snapshot();
            var delta = SignalingMetrics.Delta(previous, current);
            previous = current;
            SignalingHealthSnapshot health;
            try { health = await signaling.HealthSnapshotAsync(stoppingToken); }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                logger.LogWarning(error, "Sinalização: não foi possível montar o retrato de monitoramento; tenta de novo em 5 min.");
                continue;
            }
            if (delta.Count == 0 && health.OpenSessions == 0 && health.LingeringSessions == 0) continue;
            logger.LogInformation(
                "Sinalização: métricas dos últimos 5 min {Delta}; agora {Open} sessão(ões) aberta(s), {Lingering} lingando, {Sharing} transmitindo tela, {Ghosts} tela(s) sem anúncio",
                string.Join(", ", delta.Select(pair => $"{pair.Key}={pair.Value}")),
                health.OpenSessions, health.LingeringSessions, health.ScreenSharingSessions, health.SuspectGhostScreens);
        }
    }
}

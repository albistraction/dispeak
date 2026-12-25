namespace Circulo.Api;

/// <summary>
/// Avisa quando a presença muda só pela passagem do tempo: quem caiu sem fechar o app (90 s sem sinal de vida)
/// ou ficou ausente (5 min sem interação) não faz nenhuma requisição que gere o aviso, e os amigos
/// continuavam vendo o último status. Cada réplica compara com o que ela mesma viu e avisa as suas conexões.
/// </summary>
public sealed class PresenceExpiryService(AppDatabase db, WorkspaceRealtimeRegistry realtime, ILogger<PresenceExpiryService> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromSeconds(15);
    private const string Offline = "invisible";

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        IReadOnlyDictionary<Guid, string>? previous = null;
        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                var current = await db.ListRecentPresenceAsync(stoppingToken);
                if (previous is not null)
                    foreach (var userId in ChangedUsers(previous, current))
                        await ProfileEndpoints.PushPresenceChangeAsync(userId, db, realtime, stoppingToken);
                // Só depois de avisar: se o banco falhar no meio, a próxima passada tenta de novo.
                previous = current;
            }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                logger.LogWarning(error, "Falha ao conferir presenças vencidas; tenta de novo na próxima passada.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    /// <summary>Quem mudou de status entre duas passadas; quem não aparece na lista está offline.</summary>
    internal static IReadOnlyList<Guid> ChangedUsers(IReadOnlyDictionary<Guid, string> previous, IReadOnlyDictionary<Guid, string> current) =>
        previous.Keys.Union(current.Keys)
            .Where(id => previous.GetValueOrDefault(id, Offline) != current.GetValueOrDefault(id, Offline))
            .ToArray();
}

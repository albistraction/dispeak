namespace Circulo.Api;

// Achado em auditoria (2026-10-15): a tabela `sessions` nunca era limpa —
// uma linha expirada só parava de autenticar (checagem na leitura), nunca
// era removida. Esse serviço roda em segundo plano, de hora em hora, e
// apaga o que já expirou. Baixo risco: DELETE simples por uma condição que
// já é a mesma usada pra negar login (expires_at < now()), nunca toca numa
// sessão ainda válida.
public sealed class SessionCleanupService(AppDatabase db, ILogger<SessionCleanupService> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Primeira limpeza logo na subida (não espera 1h pra tirar o lixo
        // acumulado de antes dessa feature existir), as demais no intervalo normal.
        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                var removed = await db.DeleteExpiredSessionsAsync(stoppingToken);
                if (removed > 0) logger.LogInformation("Limpeza de sessões: {Count} sessão(ões) expirada(s) removida(s)", removed);
            }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                logger.LogWarning(error, "Falha ao limpar sessões expiradas; tenta de novo na próxima janela.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}

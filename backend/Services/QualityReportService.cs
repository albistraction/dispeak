namespace Circulo.Api;

// Relatório automático de transmissão ruim (ADR 0006): a cada minuto, manda por e-mail os relatórios prontos (os dois lados
// chegaram, ou só um e já passaram 4 min), no máximo 1 por transmissão e 5 em 24 h (QualityReportRules). A trava e a contagem
// ficam no banco, então vale entre reinícios e com mais de uma instância. Sem Resend configurado, não reivindica nada (os
// relatórios esperam e não gastam o limite).
public sealed class QualityReportService(AppDatabase db, EmailSender emailSender, ILogger<QualityReportService> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!emailSender.IsQualityReportConfigured)
            logger.LogWarning("Relatório automático de transmissão ruim sem destino: configure RESEND_API_KEY, EMAIL_FROM e QUALITY_REPORT_EMAIL (ou BUG_REPORT_EMAIL).");
        using var timer = new PeriodicTimer(Interval);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            if (!emailSender.IsQualityReportConfigured) continue;
            try { await SweepAsync(stoppingToken); }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                logger.LogWarning(error, "Falha na varredura dos relatórios de qualidade; tenta de novo no próximo minuto.");
            }
        }
    }

    private async Task SweepAsync(CancellationToken ct)
    {
        var (toSend, skipped) = await db.ClaimQualityReportsAsync(DateTimeOffset.UtcNow, ct);
        if (skipped > 0) logger.LogWarning("Relatório de qualidade: {Count} relatório(s) descartado(s) pelo limite de {Limit} e-mails em 24 h.", skipped, QualityReportRules.DailyEmailLimit);
        foreach (var report in toSend)
        {
            var (subject, html, attachments) = QualityReportRules.ComposeEmail(report);
            var sent = await emailSender.SendQualityReportAsync(subject, html, attachments, ct);
            if (sent) logger.LogInformation("Relatório de qualidade {ReportId} enviado com {Parts} parte(s).", report.Id, report.Parts.Count);
            else await db.ReleaseQualityReportAsync(report.Id, ct);
        }
    }
}

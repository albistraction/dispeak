using Microsoft.AspNetCore.Http.Features;
using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Relatório automático de transmissão ruim (ADR 0006): o navegador de quem assiste ou de quem transmite manda a sua parte
// (só o log de estatísticas da tela, ~3 min). O e-mail sai depois, pelo QualityReportService.
internal static class QualityReportEndpoints
{
    /// Corpo inteiro (log de até 512 KB + campos e escapes do JSON).
    private const long MaxBodyBytes = QualityReportRules.MaxLogBytes * 2L;

    public static WebApplication MapQualityReportEndpoints(this WebApplication app)
    {
        // Identidade sempre do cookie; quem envia e quem transmitia precisam ter acesso à chamada (canal de voz ou conversa
        // direta). O corpo é lido aqui, com teto, em vez do binding automático: payload grande é recusado antes de ir à memória.
        app.MapPost("/api/calls/{roomId:guid}/quality-reports", async (Guid roomId, AppDatabase db, VoiceSignalingRegistry signaling, ILogger<QualityReportRequest> logger, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (context.Request.ContentLength > MaxBodyBytes) return Results.Json(new { message = "O log da transmissão passa de 512 KB." }, statusCode: StatusCodes.Status413PayloadTooLarge);
            var sizeFeature = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
            if (sizeFeature is { IsReadOnly: false }) sizeFeature.MaxRequestBodySize = MaxBodyBytes;
            QualityReportRequest? input;
            try { input = await context.Request.ReadFromJsonAsync<QualityReportRequest>(ct); }
            catch (Exception error) when (error is System.Text.Json.JsonException or BadHttpRequestException or InvalidOperationException)
            {
                return Results.BadRequest(new { message = "Relatório de qualidade inválido ou grande demais." });
            }
            if (input is null) return Results.BadRequest(new { message = "Relatório de qualidade vazio." });
            var invalid = QualityReportRules.Validate(input, user.Id);
            if (invalid is not null) return Results.BadRequest(new { message = invalid });
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            if (input.BroadcasterUserId != user.Id && !await db.CanAccessCallAsync(roomId, input.BroadcasterUserId, ct)) return Results.NotFound(new { message = "Quem transmitia não está nesta chamada." });
            var accepted = await db.SaveQualityReportPartAsync(roomId, user.Id, input, ct);
            if (QualityReportRules.KindOf(input) == QualityReportRules.KindConnection)
            {
                // Monitoramento: todo episódio de conexão presa entra no contador e no log, mesmo além do limite de e-mails.
                signaling.Metrics.Increment(SignalingMetrics.Events.ConnectionReport);
                logger.LogWarning("Conexão presa relatada por {UserId} na chamada {RoomId}: {Summary}", user.Id, roomId, input.Summary);
            }
            return Results.Accepted(value: new { accepted });
        }).RequireRateLimiting("quality-report");

        return app;
    }
}

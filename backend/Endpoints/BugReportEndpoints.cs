using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Relatório de bug do usuário logado, enviado por e-mail.
internal static class BugReportEndpoints
{
    public static WebApplication MapBugReportEndpoints(this WebApplication app)
    {
        // Relatório de bug do próprio usuário logado — identidade (nome/e-mail/id)
        // sempre vem do usuário autenticado pelo cookie, nunca do corpo da
        // requisição. Vira um e-mail simples via EmailSender; sem RESEND_API_KEY/
        // EMAIL_FROM/BUG_REPORT_EMAIL configurados, só loga um aviso e devolve 503
        // (mesmo espírito de IsPasswordResetConfigured) — nunca derruba o backend.
        app.MapPost("/api/bug-reports", async (BugReportRequest input, AppDatabase db, EmailSender emailSender, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var title = input.Title?.Trim() ?? "";
            var description = input.Description?.Trim() ?? "";
            if (title.Length is < 3 or > 120) return Results.BadRequest(new { message = "O título deve ter entre 3 e 120 caracteres." });
            if (description.Length is < 10 or > 4000) return Results.BadRequest(new { message = "Descreva o problema com pelo menos 10 caracteres (até 4000)." });
            if (!emailSender.IsBugReportConfigured)
            {
                app.Logger.LogWarning("Report de bug de {UserId} não enviado: configure RESEND_API_KEY, EMAIL_FROM e BUG_REPORT_EMAIL no backend.", user.Id);
                return Results.Json(new { message = "Recebemos, mas o envio por e-mail ainda não está configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            }
            var userAgent = context.Request.Headers.UserAgent.ToString();
            var sent = await emailSender.SendBugReportAsync(user, title, description, userAgent, ct);
            return sent
                ? Results.Ok(new { message = "Bug reportado. Obrigado por ajudar a melhorar o Dispeak!" })
                : Results.Json(new { message = "Não foi possível enviar o report agora. Tente novamente em alguns minutos." }, statusCode: StatusCodes.Status502BadGateway);
        });

        return app;
    }
}

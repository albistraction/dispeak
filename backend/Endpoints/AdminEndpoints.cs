using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Aprovação de contas pendentes e monitoramento da sinalização.
internal static class AdminEndpoints
{
    public static WebApplication MapAdminEndpoints(this WebApplication app)
    {
        app.MapGet("/api/admin/pending", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var admin = await CurrentUser(context, db, ct);
            if (admin?.Role != "admin") return Results.Forbid();
            return Results.Ok(new { users = (await db.ListPendingAsync(ct)).Select(PublicUser) });
        });

        // Monitoramento de chamadas e transmissões (só administrador): contadores do ciclo de vida das sessões e o
        // retrato das sessões conectadas a ESTA instância. Só estados, idades e ids internos — nada de IP, SDP,
        // candidato ICE ou token (OBS-02).
        app.MapGet("/api/admin/realtime", async (AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var admin = await CurrentUser(context, db, ct);
            if (admin is null) return Results.Unauthorized();
            if (admin.Role != "admin") return Results.Forbid();
            return Results.Ok(new { realtime = await signaling.HealthSnapshotAsync(ct) });
        });

        app.MapPost("/api/admin/approve", async (ApproveRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var admin = await CurrentUser(context, db, ct);
            if (admin?.Role != "admin") return Results.Forbid();
            return await db.ApproveUserAsync(input.UserId, ct) ? Results.Ok(new { approved = true }) : Results.NotFound();
        });

        app.MapGet("/api/admin/approve-token", async (string token, AppDatabase db, CancellationToken ct) =>
        {
            var user = await db.ApproveByTokenAsync(token, ct);
            var title = user is null ? "Link inválido" : "Conta aprovada";
            var body = user is null ? "Este link é inválido, expirou ou já foi usado." : $"{System.Net.WebUtility.HtmlEncode(user.DisplayName)} já pode entrar no Dispeak.";
            return Results.Content($"<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><title>{title}</title><body style=\"font-family:Arial;background:#d7d2c5;padding:40px\"><main style=\"max-width:520px;margin:auto;background:#fff;padding:24px;border:1px solid #777\"><h1>{title}</h1><p>{body}</p></main></body></html>", "text/html");
        });

        return app;
    }
}

using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Hub de tempo real da sessão de usuário (ticket + WebSocket).
internal static class WorkspaceEndpoints
{
    public static WebApplication MapWorkspaceEndpoints(this WebApplication app)
    {
        // Hub de tempo real da sessão de usuário (não por sala) — mesmo padrão de
        // ticket de curta duração já usado pela sinalização de voz acima, mas sem
        // retomada/linger: ver comentário no topo de WorkspaceRealtime.cs.
        app.MapPost("/api/workspace/signal-ticket", async (AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            return Results.Ok(new { ticket = realtime.CreateTicket(user.Id) });
        }).RequireRateLimiting("workspace-ticket");

        app.MapGet("/ws/workspace", async (WorkspaceRealtimeRegistry realtime, HttpContext context) =>
        {
            if (!context.WebSockets.IsWebSocketRequest) { context.Response.StatusCode = StatusCodes.Status400BadRequest; return; }
            await realtime.AcceptAsync(context.Request.Query["ticket"].ToString(), context);
        });

        return app;
    }
}

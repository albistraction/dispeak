using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Notificações do usuário.
internal static class NotificationEndpoints
{
    public static WebApplication MapNotificationEndpoints(this WebApplication app)
    {
        app.MapGet("/api/notifications", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(new { notifications = await db.ListMentionNotificationsAsync(user.Id, ct) });
        });

        app.MapPost("/api/notifications/{notificationId:guid}/read", async (Guid notificationId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            return await db.MarkMentionReadAsync(notificationId, user.Id, ct) ? Results.NoContent() : Results.NotFound();
        });

        app.MapPost("/api/notifications/read-all", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            await db.MarkAllMentionsReadAsync(user.Id, ct);
            return Results.NoContent();
        });

        return app;
    }
}

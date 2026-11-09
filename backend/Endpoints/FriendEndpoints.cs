using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Amizades e busca de usuários.
internal static class FriendEndpoints
{
    public static WebApplication MapFriendEndpoints(this WebApplication app)
    {
        app.MapGet("/api/friends", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(await db.GetFriendOverviewAsync(user.Id, ct));
        });

        app.MapPost("/api/friends/requests", async (CreateFriendRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.SendFriendRequestAsync(user.Id, input.UserId, ct)) return Results.Conflict(new { message = "Já existe uma amizade ou solicitação entre vocês." });
            await realtime.PushToUsersAsync([user.Id, input.UserId], "social_changed");
            return Results.Accepted(value: new { sent = true });
        });

        app.MapPost("/api/friends/requests/{requestId:guid}/{action}", async (Guid requestId, string action, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (action is not ("accept" or "reject")) return Results.NotFound();
            var senderId = await db.RespondFriendRequestAsync(requestId, user.Id, action == "accept", ct);
            if (senderId is null) return Results.NotFound();
            await realtime.PushToUsersAsync([senderId.Value, user.Id], "social_changed");
            return Results.Ok(new { accepted = action == "accept" });
        });

        app.MapDelete("/api/friends/{friendId:guid}", async (Guid friendId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.RemoveFriendAsync(user.Id, friendId, ct)) return Results.NotFound();
            await realtime.PushToUsersAsync([user.Id, friendId], "social_changed");
            return Results.NoContent();
        });

        app.MapGet("/api/users/search", async (string? q, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var current = await CurrentUser(context, db, ct);
            if (current is null) return Results.Unauthorized();
            var username = q?.Trim().TrimStart('@').ToLowerInvariant() ?? "";
            if (!ValidUsername(username)) return Results.BadRequest(new { message = "Digite um @nome válido." });
            var found = await db.SearchUserByUsernameAsync(current.Id, username, ct);
            return found is null ? Results.NotFound(new { message = "Usuário não encontrado." }) : Results.Ok(new { user = found });
        }).RequireRateLimiting("user-search");

        return app;
    }
}

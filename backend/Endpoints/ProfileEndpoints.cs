using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Perfil do usuário e presença.
internal static class ProfileEndpoints
{
    public static WebApplication MapProfileEndpoints(this WebApplication app)
    {
        app.MapGet("/api/profile", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(new { user = PublicUser(user) });
        });

        app.MapGet("/api/profiles/{userId:guid}", async (Guid userId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            var profile = await db.GetProfileAsync(userId, ct);
            return profile is null ? Results.NotFound() : Results.Ok(new { user = PublicProfile(profile) });
        });

        app.MapPatch("/api/profile", async (UpdateProfileRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var name = input.DisplayName?.Trim() ?? "";
            var bio = CleanOptional(input.Bio);
            var avatar = CleanOptional(input.AvatarUrl);
            var banner = CleanOptional(input.BannerUrl);
            var accent = ValidAccent(input.AccentColor) ? input.AccentColor!.ToLowerInvariant() : "#68806e";
            if (name.Length is < 2 or > 80 || (bio?.Length ?? 0) > 280 || !ValidOptionalMediaUrl(avatar) || !ValidOptionalMediaUrl(banner))
                return Results.BadRequest(new { message = "Os dados do perfil são inválidos." });
            var updated = await db.UpdateProfileAsync(user.Id, name, bio, avatar, banner, accent, ct);
            if (updated is null) return Results.NotFound();
            // A chamada em andamento guarda nome/foto/cor desde a entrada: sem isto, o próximo evento de voz devolveria os antigos.
            await signaling.UpdateUserIdentityAsync(updated.Id, updated.DisplayName, updated.AvatarUrl, updated.AccentColor, ct);
            await realtime.PushToUsersAsync(await db.ListProfileAudienceIdsAsync(updated.Id, ct), "profile_changed", ProfileChange(updated));
            return Results.Ok(new { user = PublicUser(updated) });
        });

        app.MapPatch("/api/profile/status", async (UpdatePresenceStatusRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var status = input.Status?.Trim().ToLowerInvariant() ?? "";
            if (status is not ("online" or "away" or "busy" or "do_not_disturb" or "invisible"))
                return Results.BadRequest(new { message = "Status inválido." });
            var updated = await db.UpdatePresenceStatusAsync(user.Id, status, ct);
            if (updated is null) return Results.NotFound();
            // Não sabemos qual painel de membros (se algum) está aberto do lado de
            // quem compartilha servidor com este usuário — o evento é genérico e o
            // front decide se refaz o GET com base em membersOpen (ver workspace-client.tsx).
            await PushPresenceChangeAsync(user.Id, db, realtime, ct);
            return Results.Ok(new { user = PublicUser(updated) });
        });

        app.MapPost("/api/presence/heartbeat", async (PresenceHeartbeatRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (input.SessionId == Guid.Empty) return Results.BadRequest(new { message = "Sessão de presença inválida." });
            var now = DateTimeOffset.UtcNow;
            var lastActivityAt = input.LastActivityAt > now ? now : input.LastActivityAt < now.AddDays(-1) ? now.AddDays(-1) : input.LastActivityAt;
            var presence = await db.TouchPresenceSessionAsync(user.Id, input.SessionId, lastActivityAt, ct);
            if (presence is null) return Results.Conflict(new { message = "Essa sessão de presença pertence a outro usuário." });
            // Só na mudança (abriu o app, voltou de ausente): o sinal de vida é periódico e avisar sempre seria um GET por pessoa a cada batida.
            if (presence.Changed) await PushPresenceChangeAsync(user.Id, db, realtime, ct);
            return Results.Ok(new { presenceStatus = presence.Status });
        }).RequireRateLimiting("presence");

        app.MapPost("/api/presence/leave", async (Guid sessionId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (sessionId != Guid.Empty && await db.LeavePresenceSessionAsync(user.Id, sessionId, ct)) await PushPresenceChangeAsync(user.Id, db, realtime, ct);
            return Results.NoContent();
        }).RequireRateLimiting("presence");

        return app;
    }

    internal static async Task PushPresenceChangeAsync(Guid userId, AppDatabase db, WorkspaceRealtimeRegistry realtime, CancellationToken ct)
    {
        await realtime.PushToUsersAsync(await db.ListFellowServerMemberIdsAsync(userId, ct), "members_changed");
        await realtime.PushToUsersAsync(await db.ListFriendIdsAsync(userId, ct), "social_changed");
    }

    // Só o que aparece no perfil: sem e-mail, papel ou presença (a presença "invisível" nunca pode sair por aqui).
    internal static object ProfileChange(AppUser user) => new { userId = user.Id, displayName = user.DisplayName, avatarUrl = user.AvatarUrl, bannerUrl = user.BannerUrl, bio = user.Bio, accentColor = user.AccentColor };
}

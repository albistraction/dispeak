using System.Text.Json;
using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Sinalização de voz e chamadas: tickets, ICE, WebSocket, SFU da Cloudflare e presença de voz.
internal static class VoiceEndpoints
{
    public static WebApplication MapVoiceEndpoints(this WebApplication app)
    {
        app.MapPost("/api/voice/{channelId:guid}/signal-ticket", async (Guid channelId, Guid? resumeSessionId, AppDatabase db, VoiceSignalingRegistry signaling, CloudflareTurnService turn, IceStunServers stun, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.VoiceChannelExistsAsync(channelId, user.Id, ct)) return Results.NotFound(new { message = "Sala de voz não encontrada." });
            var ticket = await signaling.CreateTicketAsync(channelId, user, resumeSessionId, ct);
            if (ticket.RetryResume)
            {
                context.Response.Headers.RetryAfter = "1";
                return Results.Conflict(new { message = "A sessão anterior ainda está encerrando.", retryable = true, retryAfterMs = 1000 });
            }
            var ice = await turn.GetConfigurationAsync(ct);
            return Results.Ok(new
            {
                ticket = ticket.Token,
                sessionId = ticket.SessionId,
                turnConfigured = ice.Configured,
                iceServers = stun.With(ice.IceServers),
                turnExpiresAt = ice.ExpiresAt
            });
        }).RequireRateLimiting("turn");

        app.MapGet("/api/voice/{channelId:guid}/ice-servers", async (Guid channelId, AppDatabase db, CloudflareTurnService turn, IceStunServers stun, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.VoiceChannelExistsAsync(channelId, user.Id, ct)) return Results.NotFound(new { message = "Sala de voz não encontrada." });
            var ice = await turn.GetConfigurationAsync(ct);
            return Results.Ok(new { turnConfigured = ice.Configured, iceServers = stun.With(ice.IceServers), turnExpiresAt = ice.ExpiresAt });
        }).RequireRateLimiting("turn");

        app.MapGet("/ws/voice/{channelId:guid}", async (Guid channelId, VoiceSignalingRegistry signaling, HttpContext context) =>
        {
            if (!context.WebSockets.IsWebSocketRequest) { context.Response.StatusCode = StatusCodes.Status400BadRequest; return; }
            await signaling.AcceptAsync(channelId, context.Request.Query["ticket"].ToString(), context);
        });

        app.MapPost("/api/calls/{roomId:guid}/signal-ticket", async (Guid roomId, Guid? resumeSessionId, SignalTicketRequest? body, AppDatabase db, VoiceSignalingRegistry signaling, CloudflareTurnService turn, IceStunServers stun, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            // resumeSessionId (opcional): quando uma reconexão de sinalização acontece
            // pouco depois de uma queda, o cliente reenvia o sessionId antigo aqui.
            // Se a vaga ainda estiver "adormecida" (ver VoiceSignalingRegistry), o
            // mesmo sessionId é reaproveitado e os outros participantes nunca
            // percebem que o WebSocket caiu — o RTCPeerConnection deles não é tocado.
            // platform ("web"/"desktop", ver app/concord-desktop.ts): alimenta a
            // exclusividade cross-plataforma — conectar da mesma conta por outra
            // plataforma expulsa a sessão de voz antiga (nunca entre abas da mesma
            // plataforma). Ausente = "web" (cliente antigo).
            var ticket = await signaling.CreateTicketAsync(roomId, user, resumeSessionId, ct, body?.Platform ?? "web");
            if (ticket.RetryResume)
            {
                // O browser pode observar 1006 antes de o backend observar o FIN e
                // marcar a vaga como lingering. Não crie outra identidade durante
                // essa janela: peça ao cliente para repetir a retomada.
                context.Response.Headers.RetryAfter = "1";
                return Results.Conflict(new { message = "A sessão anterior ainda está encerrando.", retryable = true, retryAfterMs = 1000 });
            }
            var ice = await turn.GetConfigurationAsync(ct);
            return Results.Ok(new { ticket = ticket.Token, sessionId = ticket.SessionId, turnConfigured = ice.Configured, iceServers = stun.With(ice.IceServers), turnExpiresAt = ice.ExpiresAt });
        }).RequireRateLimiting("turn");

        app.MapGet("/api/calls/{roomId:guid}/ice-servers", async (Guid roomId, AppDatabase db, CloudflareTurnService turn, IceStunServers stun, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            var ice = await turn.GetConfigurationAsync(ct);
            return Results.Ok(new { turnConfigured = ice.Configured, iceServers = stun.With(ice.IceServers), turnExpiresAt = ice.ExpiresAt });
        }).RequireRateLimiting("turn");

        // Cloudflare Realtime SFU: o navegador entrega somente SDP e identificadores
        // opacos. App ID/Secret ficam exclusivamente no backend. O registry impede
        // assinar tracks de outra sala ou alterar uma sessão de outro usuário.
        app.MapPost("/api/calls/{roomId:guid}/sfu/sessions", async (Guid roomId, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            if (!sfu.IsConfigured) return Results.Ok(new { configured = false });

            var response = await sfu.CreateSessionAsync(ct);
            if (!response.Success) return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
            try
            {
                using var document = JsonDocument.Parse(response.Body);
                var sessionId = document.RootElement.GetProperty("sessionId").GetString();
                if (string.IsNullOrWhiteSpace(sessionId)) return Results.Json(new { message = "O SFU respondeu sem uma sessão." }, statusCode: StatusCodes.Status502BadGateway);
                await sessions.RegisterAsync(sessionId, roomId, user.Id, ct);
                return Results.Ok(new { configured = true, sessionId });
            }
            catch (JsonException)
            {
                return Results.Json(new { message = "O SFU respondeu com dados inválidos." }, statusCode: StatusCodes.Status502BadGateway);
            }
        }).RequireRateLimiting("sfu");

        app.MapPost("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}/tracks", async (Guid roomId, string sessionId, JsonElement input, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            var validation = await sessions.ValidateTrackRequestAsync(sessionId, roomId, user.Id, input, ct);
            if (!validation.Valid) return Results.BadRequest(new { message = validation.Error, code = validation.Code });
            var response = await sfu.AddTracksAsync(sessionId, input, ct);
            if (response.Success) await sessions.RegisterPublishedTracksAsync(sessionId, input, ct);
            return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
        }).RequireRateLimiting("sfu");

        app.MapPut("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}/renegotiate", async (Guid roomId, string sessionId, JsonElement input, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            if (!await sessions.OwnsAsync(sessionId, roomId, user.Id, ct)) return Results.BadRequest(new { message = "Sessão SFU inválida.", code = SfuSessionRegistry.SessionInvalidCode });
            var response = await sfu.RenegotiateAsync(sessionId, input, ct);
            return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
        }).RequireRateLimiting("sfu");

        app.MapPut("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}/tracks/close", async (Guid roomId, string sessionId, JsonElement input, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            var validation = await sessions.ValidateTrackRequestAsync(sessionId, roomId, user.Id, input, ct);
            if (!validation.Valid) return Results.BadRequest(new { message = validation.Error, code = validation.Code });
            var response = await sfu.CloseTracksAsync(sessionId, input, ct);
            if (response.Success) await sessions.RemovePublishedTracksAsync(sessionId, input, ct);
            return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
        }).RequireRateLimiting("sfu");

        // Troca de camada do simulcast de quem assiste (CloudflareSfuSession.setPreferredLayer, ADR 0003): o cliente escolhe
        // a camada com histerese; o SFU não troca sozinho pela estimativa de banda. Só identificadores e preferência.
        app.MapPut("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}/tracks/update", async (Guid roomId, string sessionId, JsonElement input, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            var validation = await sessions.ValidateTrackUpdateAsync(sessionId, roomId, user.Id, input, ct);
            if (!validation.Valid) return Results.BadRequest(new { message = validation.Error, code = validation.Code });
            var response = await sfu.UpdateTracksAsync(sessionId, input, ct);
            return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
        }).RequireRateLimiting("sfu");

        // O cliente fechou a sessão do Cloudflare (CloudflareSfuSession.close, melhor esforço):
        // apaga o registro no backplane em vez de deixá-lo vivo até o TTL de 6 h. Só identificadores.
        app.MapDelete("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}", async (Guid roomId, string sessionId, AppDatabase db, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            return await sessions.RemoveAsync(sessionId, roomId, user.Id, ct) ? Results.NoContent() : Results.BadRequest(new { message = "Sessão SFU inválida.", code = SfuSessionRegistry.SessionInvalidCode });
        }).RequireRateLimiting("sfu");

        app.MapGet("/ws/calls/{roomId:guid}", async (Guid roomId, VoiceSignalingRegistry signaling, HttpContext context) =>
        {
            if (!context.WebSockets.IsWebSocketRequest) { context.Response.StatusCode = StatusCodes.Status400BadRequest; return; }
            await signaling.AcceptAsync(roomId, context.Request.Query["ticket"].ToString(), context);
        });

        app.MapGet("/api/voice/presence", async (AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            context.Response.Headers.CacheControl = "no-store, no-cache, must-revalidate";
            // Postgres cobre reinícios e réplicas; a memória do WebSocket cobre a janela
            // entre a conexão abrir e o próximo heartbeat persistido.
            var accessibleChannels = await db.ListAccessibleVoiceChannelIdsAsync(user.Id, ct);
            // No agrupamento por usuário, o roster em memória (ListPresence) sempre tem
            // LastSeen mais recente que a linha fria do Postgres para a MESMA sessão
            // viva (heartbeat toca LastSeen local a cada 10s; a linha do Postgres só é
            // escrita uma vez, ao entrar) — "mais recente vence" já favorece
            // naturalmente a fonte quente sem precisar de uma regra de precedência por fonte.
            var members = (await db.ListVoicePresenceAsync(user.Id, ct))
                .Concat(signaling.ListPresence().Where(member => accessibleChannels.Contains(member.ChannelId)))
                .GroupBy(member => member.UserId)
                .Select(group => group.OrderByDescending(member => member.LastSeen).First())
                .OrderBy(member => member.JoinedAt);
            // callStartedAt é por CANAL (tempo da chamada, igual para todos), não por membro.
            var payload = VoiceRosterBridge.WithCallStartedAt(members).Select(VoiceRosterBridge.BuildVoiceMemberPayload).ToArray();
            return Results.Ok(new { members = payload });
        });

        // `?sessionId=` opcional: a presença quente só muda para essa sessão de voz (RT-01).
        app.MapPost("/api/voice/{channelId:guid}/presence", async (Guid channelId, Guid? sessionId, VoicePresenceRequest input, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.UpsertVoicePresenceAsync(channelId, user.Id, input.Level, input.Muted, input.OutputMuted, input.ScreenSharing, input.SyncSession, input.SyncSessionConductor, ct))
                return Results.NotFound(new { message = "Sala de voz não encontrada." });
            signaling.UpdatePresence(channelId, user.Id, sessionId, input.Level, input.Muted, input.OutputMuted, input.ScreenSharing, input.SyncSession, input.SyncSessionConductor);
            return Results.Ok(new { joined = true });
        });

        app.MapDelete("/api/voice/presence", async (string? sessionId, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            await LeaveVoicePresenceAsync(user, sessionId, db, signaling, ct);
            return Results.NoContent();
        });

        app.MapPost("/api/voice/presence/leave", async (string? sessionId, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            await LeaveVoicePresenceAsync(user, sessionId, db, signaling, ct);
            return Results.NoContent();
        });

        return app;
    }

    // RT-01: `?sessionId=` (a sessão de voz da aba que saiu) marca só ela; a
    // presença fria por usuário só é apagada se não sobrou outra sessão viva.
    // Sem `sessionId` (bundle antigo ainda aberto numa aba) mantém o
    // comportamento anterior — todas as sessões do usuário — por compatibilidade.
    private static async Task LeaveVoicePresenceAsync(AppUser user, string? sessionIdText, AppDatabase db, VoiceSignalingRegistry signaling, CancellationToken ct)
    {
        if (Guid.TryParse(sessionIdText, out var sessionId))
        {
            if (!await signaling.MarkSessionLeftAsync(user.Id, sessionId)) await db.LeaveVoiceAsync(user.Id, ct);
            return;
        }
        await signaling.MarkUserLeftAsync(user.Id);
        await db.LeaveVoiceAsync(user.Id, ct);
    }
}

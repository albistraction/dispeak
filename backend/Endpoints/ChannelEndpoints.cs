using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Mensagens, digitação, reações e menções de canais.
internal static class ChannelEndpoints
{
    public static WebApplication MapChannelEndpoints(this WebApplication app)
    {
        app.MapDelete("/api/channels/{channelId:guid}", async (Guid channelId, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.DeleteChannelAsync(channelId, user.Id, user.Role == "admin", ct))
                return Results.Json(new { message = "Somente quem criou a sala, o dono do servidor ou um administrador pode removê-la." }, statusCode: StatusCodes.Status403Forbidden);
            await signaling.CloseRoomAsync(channelId);
            return Results.NoContent();
        });

        app.MapGet("/api/channels/{channelId:guid}/messages", async (Guid channelId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var messages = await db.ListMessagesAsync(channelId, user.Id, ct);
            return messages is null ? Results.NotFound() : Results.Ok(new { messages });
        });

        app.MapPost("/api/channels/{channelId:guid}/messages", async (Guid channelId, PostMessageRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var validation = ValidateMessage(input);
            if (validation.Error is not null) return Results.BadRequest(new { message = validation.Error });
            var message = await db.CreateMessageAsync(channelId, user.Id, validation.Body, validation.MediaUrl, validation.MediaKind, input.ReplyToMessageId, ct);
            if (message is not null) await realtime.PushToUsersAsync(await db.CreateChannelMentionsAsync(message.Id, user.Id, ExtractMentionUsernames(message.Body), ct), "mention_changed");
            return message is null ? Results.NotFound() : Results.Created($"/api/channels/{channelId}/messages/{message.Id}", new { message });
        });

        app.MapMethods("/api/channels/{channelId:guid}/typing", new[] { "GET", "POST", "DELETE" }, async (Guid channelId, AppDatabase db, ChatTypingRegistry typing, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessChannelAsync(channelId, user.Id, ct)) return Results.NotFound();
            if (HttpMethods.IsPost(context.Request.Method)) typing.Touch("channel", channelId, user);
            if (HttpMethods.IsDelete(context.Request.Method)) typing.Clear("channel", channelId, user.Id);
            return Results.Ok(new { users = typing.List("channel", channelId, user.Id) });
        });

        app.MapPatch("/api/channels/{channelId:guid}/messages/{messageId:guid}", async (Guid channelId, Guid messageId, EditMessageRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var body = input.Body?.Trim() ?? "";
            if (body.Length is < 1 or > 1000) return Results.BadRequest(new { message = "A mensagem editada deve ter entre 1 e 1000 caracteres." });
            var message = await db.EditMessageAsync(channelId, messageId, user.Id, body, ct);
            if (message is null) return Results.NotFound(new { message = "Mensagem não encontrada ou não pertence a você." });
            await db.ClearMessageMentionsAsync(message.Id, user.Id, false, ct);
            await realtime.PushToUsersAsync(await db.CreateChannelMentionsAsync(message.Id, user.Id, ExtractMentionUsernames(message.Body), ct), "mention_changed");
            return Results.Ok(new { message });
        });

        app.MapPost("/api/channels/{channelId:guid}/messages/{messageId:guid}/reactions", async (Guid channelId, Guid messageId, ToggleMessageReactionRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var reaction = ValidateReaction(input);
            if (reaction.Error is not null) return Results.BadRequest(new { message = reaction.Error });
            var reactions = await db.ToggleChannelMessageReactionAsync(channelId, messageId, user.Id, reaction.Kind, reaction.Value, ct);
            return reactions is null ? Results.NotFound(new { message = "Mensagem ou figurinha não encontrada." }) : Results.Ok(new { reactions });
        });

        app.MapGet("/api/channels/{channelId:guid}/mentions", async (Guid channelId, string? q, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            return Results.Ok(new { users = await db.SearchChannelMentionCandidatesAsync(channelId, user.Id, CleanMentionQuery(q), ct) });
        });

        return app;
    }
}

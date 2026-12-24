using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Conversas diretas, mensagens, chamadas privadas.
internal static class DirectEndpoints
{
    public static WebApplication MapDirectEndpoints(this WebApplication app)
    {
        app.MapGet("/api/direct", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(new { conversations = await db.ListDirectConversationsAsync(user.Id, ct) });
        });

        app.MapPost("/api/direct", async (CreateDirectConversationRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var conversation = await db.GetOrCreateDirectConversationAsync(user.Id, input.UserId, ct);
            if (conversation is null) return Results.BadRequest(new { message = "Usuário inválido para conversa privada." });
            await realtime.PushToUsersAsync([user.Id, input.UserId], "social_changed");
            return Results.Ok(new { conversation });
        });

        app.MapGet("/api/private-calls/active", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            context.Response.Headers.CacheControl = "no-store, no-cache, must-revalidate";
            return Results.Ok(new { call = await db.GetActivePrivateCallAsync(user.Id, ct) });
        });

        app.MapPost("/api/direct/{conversationId:guid}/calls", async (Guid conversationId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var call = await db.CreatePrivateCallAsync(conversationId, user.Id, ct);
            if (call is null) return Results.NotFound(new { message = "Conversa privada não encontrada." });
            await realtime.PushToUsersAsync([call.CallerId, call.CalleeId], "call_changed");
            // Ninguém mais está fazendo poll de /api/private-calls/active pra flagrar
            // uma chamada que tocou e nunca foi atendida — este timer substitui esse
            // efeito colateral incidental, expirando só ESTA chamada específica.
            var expiringCallId = call.Id;
            _ = Task.Run(async () =>
            {
                try
                {
                    await Task.Delay(TimeSpan.FromSeconds(61));
                    var expired = await db.ExpireRingingCallIfStaleAsync(expiringCallId, CancellationToken.None);
                    if (expired is not null) await realtime.PushToUsersAsync([expired.CallerId, expired.CalleeId], "call_changed");
                }
                catch (Exception error) { app.Logger.LogWarning(error, "Falha ao expirar chamada privada {CallId} sem resposta", expiringCallId); }
            });
            return Results.Created($"/api/private-calls/{call.Id}", new { call });
        });

        app.MapPost("/api/private-calls/{callId:guid}/{action}", async (Guid callId, string action, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (action is not ("accept" or "reject" or "end")) return Results.NotFound();
            var call = await db.UpdatePrivateCallAsync(callId, user.Id, action, ct);
            if (call is null) return Results.Conflict(new { message = "Esta chamada já foi respondida ou encerrada." });
            await realtime.PushToUsersAsync([call.CallerId, call.CalleeId], "call_changed");
            return Results.Ok(new { call });
        });

        // Sem cursor: a página mais recente. Com `before` + `beforeId` (hora e id da mensagem mais antiga já carregada): a página anterior.
        app.MapGet("/api/direct/{conversationId:guid}/messages", async (Guid conversationId, DateTimeOffset? before, Guid? beforeId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var messages = await db.ListDirectMessagesAsync(conversationId, user.Id, before, beforeId, ct);
            return messages is null ? Results.NotFound() : Results.Ok(new { messages });
        });

        app.MapPost("/api/direct/{conversationId:guid}/messages", async (Guid conversationId, PostMessageRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var validation = ValidateMessage(input);
            if (validation.Error is not null) return Results.BadRequest(new { message = validation.Error });
            var message = await db.CreateDirectMessageAsync(conversationId, user.Id, validation.Body, validation.MediaUrl, validation.MediaKind, input.ReplyToMessageId, ct);
            if (message is not null)
            {
                await realtime.PushToUsersAsync(await db.CreateDirectMentionsAsync(message.Id, user.Id, ExtractMentionUsernames(message.Body), ct), "mention_changed");
                // Os dois lados (inclusive quem enviou, em outras abas) sobem a conversa para o topo da lista; só ids e hora, nunca o texto.
                await realtime.PushToUsersAsync(await db.ListDirectParticipantIdsAsync(conversationId, ct), "direct_message", new { conversationId, messageId = message.Id, userId = user.Id, createdAt = message.CreatedAt });
            }
            return message is null ? Results.NotFound() : Results.Created($"/api/direct/{conversationId}/messages/{message.Id}", new { message });
        });

        app.MapMethods("/api/direct/{conversationId:guid}/typing", new[] { "GET", "POST", "DELETE" }, async (Guid conversationId, AppDatabase db, ChatTypingRegistry typing, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.CanAccessDirectConversationAsync(conversationId, user.Id, ct)) return Results.NotFound();
            if (HttpMethods.IsPost(context.Request.Method)) typing.Touch("direct", conversationId, user);
            if (HttpMethods.IsDelete(context.Request.Method)) typing.Clear("direct", conversationId, user.Id);
            return Results.Ok(new { users = typing.List("direct", conversationId, user.Id) });
        });

        app.MapPatch("/api/direct/{conversationId:guid}/messages/{messageId:guid}", async (Guid conversationId, Guid messageId, EditMessageRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var body = input.Body?.Trim() ?? "";
            if (body.Length is < 1 or > 1000) return Results.BadRequest(new { message = "A mensagem editada deve ter entre 1 e 1000 caracteres." });
            var message = await db.EditDirectMessageAsync(conversationId, messageId, user.Id, body, ct);
            if (message is null) return Results.NotFound(new { message = "Mensagem não encontrada ou não pertence a você." });
            await db.ClearMessageMentionsAsync(message.Id, user.Id, true, ct);
            await realtime.PushToUsersAsync(await db.CreateDirectMentionsAsync(message.Id, user.Id, ExtractMentionUsernames(message.Body), ct), "mention_changed");
            return Results.Ok(new { message });
        });

        app.MapDelete("/api/direct/{conversationId:guid}/messages/{messageId:guid}", async (Guid conversationId, Guid messageId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var mentioned = await db.DeleteDirectMessageAsync(conversationId, messageId, user.Id, ct);
            if (mentioned is null) return Results.NotFound(new { message = "Mensagem não encontrada ou você não pode apagá-la." });
            // A menção some junto com a mensagem: quem foi citado atualiza o sino.
            await realtime.PushToUsersAsync(mentioned, "mention_changed");
            return Results.NoContent();
        });

        app.MapPost("/api/direct/{conversationId:guid}/messages/{messageId:guid}/reactions", async (Guid conversationId, Guid messageId, ToggleMessageReactionRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var reaction = ValidateReaction(input);
            if (reaction.Error is not null) return Results.BadRequest(new { message = reaction.Error });
            var reactions = await db.ToggleDirectMessageReactionAsync(conversationId, messageId, user.Id, reaction.Kind, reaction.Value, ct);
            return reactions is null ? Results.NotFound(new { message = "Mensagem ou figurinha não encontrada." }) : Results.Ok(new { reactions });
        });

        app.MapGet("/api/direct/{conversationId:guid}/mentions", async (Guid conversationId, string? q, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            return Results.Ok(new { users = await db.SearchDirectMentionCandidatesAsync(conversationId, user.Id, CleanMentionQuery(q), ct) });
        });

        return app;
    }
}

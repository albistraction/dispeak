using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Servidores, membros, convites e canais.
internal static class ServerEndpoints
{
    public static WebApplication MapServerEndpoints(this WebApplication app)
    {
        app.MapGet("/api/servers", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            return Results.Ok(new { servers = await db.ListServersAsync(user.Id, ct) });
        });

        // Cartão de hover da barra de servidores (membros/online); o cliente guarda por ~30 s, sem polling.
        app.MapGet("/api/servers/{serverId:guid}/counts", async (Guid serverId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var counts = await db.GetServerCountsAsync(serverId, user.Id, ct);
            return counts is null ? Results.NotFound(new { message = "Servidor não encontrado." }) : Results.Ok(new { counts });
        });

        app.MapPost("/api/servers", async (CreateServerRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var name = input.Name?.Trim() ?? "";
            if (name.Length is < 2 or > 60) return Results.BadRequest(new { message = "O nome do servidor deve ter entre 2 e 60 caracteres." });
            // O perfil inteiro (ícone, banner, cor, descrição) entra na mesma transação da criação — nada de criar e depois corrigir.
            var profile = ServerProfileRules.Normalize(name, input.Description, input.IconUrl, input.BannerUrl, input.AccentColor);
            if (profile is null) return Results.BadRequest(new { message = "Os dados do servidor são inválidos." });
            return Results.Created("/api/servers", new { server = await db.CreateServerAsync(profile, user.Id, ct) });
        });

        app.MapPatch("/api/servers/{serverId:guid}", async (Guid serverId, UpdateServerProfileRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var profile = ServerProfileRules.Normalize(input.Name, input.Description, input.IconUrl, input.BannerUrl, input.AccentColor);
            if (profile is null) return Results.BadRequest(new { message = "Os dados do servidor são inválidos." });
            var updated = await db.UpdateServerProfileAsync(serverId, user.Id, user.Role == "admin", profile.Name, profile.Description, profile.IconUrl, profile.BannerUrl, profile.AccentColor, ct);
            if (updated is null) return Results.Forbid();
            // O próprio autor também recebe: as outras abas e aparelhos dele acompanham (um admin pode editar sem ser membro).
            await realtime.PushToUsersAsync((await db.ListServerMemberUserIdsAsync(serverId, ct)).Append(user.Id), "server_changed", ServerChange(updated));
            return Results.Ok(new { server = updated });
        });

        app.MapGet("/api/servers/{serverId:guid}/members", async (Guid serverId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var members = await db.ListServerMembersAsync(serverId, user.Id, ct);
            // Os cargos vêm junto: a lista de membros agrupa por cargo e pinta o nome com a cor do cargo mais alto.
            return members is null ? Results.NotFound(new { message = "Servidor não encontrado." }) : Results.Ok(new { members, roles = await db.ListServerRolesAsync(serverId, ct) });
        });

        app.MapPost("/api/servers/{serverId:guid}/invites", async (Guid serverId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var invite = await db.CreateServerInviteAsync(serverId, user.Id, ct);
            return invite is null ? Results.NotFound() : Results.Ok(new { invite });
        });

        app.MapPost("/api/invites/{token}/accept", async (string token, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (token.Length is < 8 or > 200) return Results.BadRequest(new { message = "Convite inválido." });
            var serverId = await db.AcceptServerInviteAsync(token, user.Id, ct);
            if (serverId is null) return Results.NotFound(new { message = "Convite inválido ou expirado." });
            var memberIds = await db.ListServerMemberUserIdsAsync(serverId.Value, ct);
            await realtime.PushToUsersAsync(memberIds, "members_changed", new { serverId = serverId.Value });
            return Results.Ok(new { serverId });
        });

        app.MapGet("/api/invites/{token}/preview", async (string token, Guid? channel, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (token.Length is < 8 or > 200) return Results.BadRequest(new { message = "Convite inválido." });
            var preview = await db.PreviewServerInviteAsync(token, channel, ct);
            if (preview is null) return Results.NotFound(new { message = "Convite inválido ou expirado." });
            if (preview.Channel is { } voiceChannel)
            {
                var members = signaling.ListPresence().Where(member => member.ChannelId == voiceChannel.Id).Select(member => member.DisplayName).ToArray();
                preview = preview with { Channel = voiceChannel with { VoiceMembers = members } };
            }
            return Results.Ok(new { server = preview });
        });

        app.MapPost("/api/servers/{serverId:guid}/channels", async (Guid serverId, CreateChannelRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var name = ChannelRules.NormalizeName(input.Name);
            var kind = input.Kind?.Trim().ToLowerInvariant() ?? "";
            if (name is null || (kind != "text" && kind != "voice")) return Results.BadRequest(new { message = "Dados da sala inválidos." });
            try
            {
                var channel = await db.CreateChannelAsync(serverId, name, kind, user.Id, ct);
                if (channel is null) return Results.NotFound();
                await realtime.PushToUsersAsync(await db.ListServerMemberUserIdsAsync(serverId, ct), "channels_changed", new { serverId = serverId });
                return Results.Created($"/api/channels/{channel.Id}", new { channel });
            }
            catch (Npgsql.PostgresException error) when (error.SqlState == Npgsql.PostgresErrorCodes.UniqueViolation)
            {
                return Results.Conflict(new { message = "Já existe uma sala com esse nome." });
            }
        });

        // Sair do servidor: só a própria filiação; quem fica recebe members_changed para atualizar a lista de membros.
        app.MapPost("/api/servers/{serverId:guid}/leave", async (Guid serverId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            switch (await db.LeaveServerAsync(serverId, user.Id, ct))
            {
                case LeaveServerResult.NotMember:
                    return Results.NotFound(new { message = "Servidor não encontrado." });
                case LeaveServerResult.Owner:
                    return Results.Conflict(new { message = "O dono não pode sair do próprio servidor. Exclua o servidor se não quiser mais mantê-lo." });
            }
            var memberIds = await db.ListServerMemberUserIdsAsync(serverId, ct);
            await realtime.PushToUsersAsync(memberIds, "members_changed", new { serverId });
            return Results.NoContent();
        });

        // Remover alguém do servidor (dono ou administrador). Não é banimento: com um convite novo a pessoa volta.
        app.MapDelete("/api/servers/{serverId:guid}/members/{memberId:guid}", async (Guid serverId, Guid memberId, AppDatabase db, VoiceSignalingRegistry signaling, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var (result, voiceChannelIds) = await db.RemoveServerMemberAsync(serverId, memberId, user.Id, user.Role == "admin", ct);
            switch (result)
            {
                case RemoveMemberResult.NotAllowed:
                    return Results.Json(new { message = "Somente o dono do servidor ou um administrador pode remover membros." }, statusCode: StatusCodes.Status403Forbidden);
                case RemoveMemberResult.NotMember:
                    return Results.NotFound(new { message = "Esta pessoa não faz mais parte do servidor." });
                case RemoveMemberResult.Owner:
                    return Results.Conflict(new { message = "O dono do servidor não pode ser removido." });
            }
            await signaling.DisconnectUserAsync(voiceChannelIds, memberId);
            await realtime.PushToUserAsync(memberId, "server_removed", new { serverId });
            await realtime.PushToUsersAsync(await db.ListServerMemberUserIdsAsync(serverId, ct), "members_changed", new { serverId });
            return Results.NoContent();
        });

        app.MapDelete("/api/servers/{serverId:guid}", async (Guid serverId, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var deletedChannels = await db.DeleteServerAsync(serverId, user.Id, user.Role == "admin", ct);
            if (deletedChannels is null) return Results.Json(new { message = "Somente o dono do servidor ou um administrador pode removê-lo." }, statusCode: StatusCodes.Status403Forbidden);
            foreach (var channelId in deletedChannels) await signaling.CloseRoomAsync(channelId);
            return Results.NoContent();
        });

        return app;
    }

    internal static object ServerChange(CommunityServer server) => new { serverId = server.Id, name = server.Name, description = server.Description, iconUrl = server.IconUrl, bannerUrl = server.BannerUrl, accentColor = server.AccentColor };
}

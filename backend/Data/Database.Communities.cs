using Npgsql;

namespace Circulo.Api;

public sealed partial class AppDatabase
{
    public async Task<IReadOnlyList<CommunityServer>> ListServersAsync(Guid userId, CancellationToken ct)
    {
        var servers = new List<CommunityServer>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var serverCommand = new NpgsqlCommand("""
            SELECT s.id,s.name,s.owner_id,s.created_at,s.description,s.icon_url,s.banner_url,s.accent_color
            FROM community_servers s JOIN server_members m ON m.server_id=s.id
            WHERE m.user_id=@user ORDER BY m.joined_at
            """, connection);
        serverCommand.Parameters.AddWithValue("user", userId);
        await using var reader = await serverCommand.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            servers.Add(new CommunityServer(reader.GetGuid(0), reader.GetString(1), reader.GetGuid(2), reader.GetFieldValue<DateTimeOffset>(3), [], reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), reader.IsDBNull(6) ? null : reader.GetString(6), reader.GetString(7)));
        await reader.CloseAsync();

        if (servers.Count == 0) return servers;
        var channels = new Dictionary<Guid, List<CommunityChannel>>();
        await using var channelCommand = new NpgsqlCommand("SELECT id, server_id, name, kind, created_by, created_at FROM community_channels WHERE server_id=ANY(@servers) ORDER BY created_at", connection);
        channelCommand.Parameters.AddWithValue("servers", servers.Select(server => server.Id).ToArray());
        await using var channelReader = await channelCommand.ExecuteReaderAsync(ct);
        while (await channelReader.ReadAsync(ct))
        {
            var channel = ReadChannel(channelReader);
            if (!channels.TryGetValue(channel.ServerId, out var list)) channels[channel.ServerId] = list = [];
            list.Add(channel);
        }
        return servers.Select(server => server with { Channels = channels.GetValueOrDefault(server.Id, []) }).ToList();
    }

    /// Contagem do cartão de hover da barra de servidores: membros e quantos aparecem online (invisível/sem sessão conta como offline,
    /// a mesma regra de effective_user_presence). Null se quem pede não é membro.
    public async Task<ServerCounts?> GetServerCountsAsync(Guid serverId, Guid viewerId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT count(*)::int, (count(*) FILTER (WHERE p.presence_status <> 'invisible'))::int
            FROM server_members m JOIN effective_user_presence p ON p.user_id=m.user_id
            WHERE m.server_id=@server AND EXISTS (SELECT 1 FROM server_members v WHERE v.server_id=@server AND v.user_id=@viewer)
            """, connection);
        command.Parameters.AddWithValue("server", serverId); command.Parameters.AddWithValue("viewer", viewerId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;
        var members = reader.GetInt32(0);
        return members == 0 ? null : new ServerCounts(members, reader.GetInt32(1));
    }

    public async Task<IReadOnlyList<ServerMember>?> ListServerMembersAsync(Guid serverId, Guid viewerId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var access = new NpgsqlCommand("SELECT s.owner_id FROM community_servers s JOIN server_members m ON m.server_id=s.id WHERE s.id=@server AND m.user_id=@viewer", connection);
        access.Parameters.AddWithValue("server", serverId); access.Parameters.AddWithValue("viewer", viewerId);
        var ownerId = await access.ExecuteScalarAsync(ct) as Guid?;
        if (ownerId is null) return null;
        var members = new List<ServerMember>();
        await using var command = new NpgsqlCommand("""
            SELECT u.id,u.display_name,u.username,u.avatar_url,u.accent_color,p.presence_status,m.joined_at
            FROM server_members m JOIN users u ON u.id=m.user_id
            JOIN effective_user_presence p ON p.user_id=u.id
            WHERE m.server_id=@server ORDER BY (u.id=@owner) DESC, u.display_name
            """, connection);
        command.Parameters.AddWithValue("server", serverId); command.Parameters.AddWithValue("owner", ownerId.Value);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            members.Add(new ServerMember(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3), reader.GetString(4), reader.GetString(5), reader.GetGuid(0) == ownerId.Value, reader.GetFieldValue<DateTimeOffset>(6)));
        await reader.CloseAsync();
        // Cargos de cada membro (do mais alto para o mais baixo) — ver Database.Roles.cs.
        var roleIds = await ListMemberRoleIdsAsync(connection, serverId, ct);
        return members.Select(member => member with { RoleIds = roleIds.GetValueOrDefault(member.Id) ?? [] }).ToList();
    }

    public async Task<CommunityServer> CreateServerAsync(ServerProfileValues profile, Guid ownerId, CancellationToken ct)
    {
        var serverId = Guid.NewGuid();
        var createdAt = DateTimeOffset.UtcNow;
        var name = profile.Name;
        var text = new CommunityChannel(Guid.NewGuid(), serverId, "geral", "text", ownerId, createdAt);
        var voice = new CommunityChannel(Guid.NewGuid(), serverId, "sala principal", "voice", ownerId, createdAt);
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var command = new NpgsqlCommand("INSERT INTO community_servers (id, name, owner_id, created_at, description, icon_url, banner_url, accent_color) VALUES (@id,@name,@owner,@created,@description,@icon,@banner,@accent)", connection, transaction))
        {
            command.Parameters.AddWithValue("id", serverId); command.Parameters.AddWithValue("name", name);
            command.Parameters.AddWithValue("owner", ownerId); command.Parameters.AddWithValue("created", createdAt);
            command.Parameters.AddWithValue("description", (object?)profile.Description ?? DBNull.Value); command.Parameters.AddWithValue("icon", (object?)profile.IconUrl ?? DBNull.Value);
            command.Parameters.AddWithValue("banner", (object?)profile.BannerUrl ?? DBNull.Value); command.Parameters.AddWithValue("accent", profile.AccentColor);
            await command.ExecuteNonQueryAsync(ct);
        }
        foreach (var channel in new[] { text, voice }) await InsertChannelAsync(channel, connection, transaction, ct);
        await using (var member = new NpgsqlCommand("INSERT INTO server_members(server_id,user_id,joined_at) VALUES (@server,@user,@created)", connection, transaction))
        {
            member.Parameters.AddWithValue("server", serverId); member.Parameters.AddWithValue("user", ownerId); member.Parameters.AddWithValue("created", createdAt);
            await member.ExecuteNonQueryAsync(ct);
        }
        await transaction.CommitAsync(ct);
        return new CommunityServer(serverId, name, ownerId, createdAt, [text, voice], profile.Description, profile.IconUrl, profile.BannerUrl, profile.AccentColor);
    }

    public async Task<CommunityChannel?> CreateChannelAsync(Guid serverId, string name, string kind, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var exists = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM server_members WHERE server_id=@id AND user_id=@user)", connection);
        exists.Parameters.AddWithValue("id", serverId); exists.Parameters.AddWithValue("user", userId);
        if (!((bool?)await exists.ExecuteScalarAsync(ct) ?? false)) return null;
        var channel = new CommunityChannel(Guid.NewGuid(), serverId, name, kind, userId, DateTimeOffset.UtcNow);
        await InsertChannelAsync(channel, connection, null, ct);
        return channel;
    }

    public async Task<IReadOnlyList<Guid>?> DeleteServerAsync(Guid serverId, Guid userId, bool isAdmin, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var allowed = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM community_servers WHERE id=@server AND (owner_id=@user OR @admin))", connection, transaction))
        {
            allowed.Parameters.AddWithValue("server", serverId);
            allowed.Parameters.AddWithValue("user", userId);
            allowed.Parameters.AddWithValue("admin", isAdmin);
            if (!((bool?)await allowed.ExecuteScalarAsync(ct) ?? false)) return null;
        }

        var channelIds = new List<Guid>();
        await using (var channels = new NpgsqlCommand("SELECT id FROM community_channels WHERE server_id=@server", connection, transaction))
        {
            channels.Parameters.AddWithValue("server", serverId);
            await using var reader = await channels.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) channelIds.Add(reader.GetGuid(0));
        }
        await using (var delete = new NpgsqlCommand("DELETE FROM community_servers WHERE id=@server", connection, transaction))
        {
            delete.Parameters.AddWithValue("server", serverId);
            await delete.ExecuteNonQueryAsync(ct);
        }
        await transaction.CommitAsync(ct);
        return channelIds;
    }

    // "Sair do servidor": apaga só a própria filiação (os cargos do membro caem
    // pelo ON DELETE CASCADE de server_member_roles). O dono não sai — o
    // servidor ficaria sem dono; para ele o caminho é excluir o servidor.
    public async Task<LeaveServerResult> LeaveServerAsync(Guid serverId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            WITH target AS (
                SELECT s.owner_id FROM community_servers s
                JOIN server_members m ON m.server_id=s.id AND m.user_id=@user
                WHERE s.id=@server
            ), removed AS (
                DELETE FROM server_members m USING target t
                WHERE m.server_id=@server AND m.user_id=@user AND t.owner_id<>@user
                RETURNING m.user_id
            )
            SELECT (SELECT owner_id FROM target), EXISTS(SELECT 1 FROM removed)
            """, connection);
        command.Parameters.AddWithValue("server", serverId);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct) || reader.IsDBNull(0)) return LeaveServerResult.NotMember;
        return reader.GetBoolean(1) ? LeaveServerResult.Left : LeaveServerResult.Owner;
    }

    // Devolve o servidor da sala removida (para avisar os membros) ou null sem permissão.
    public async Task<Guid?> DeleteChannelAsync(Guid channelId, Guid userId, bool isAdmin, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            DELETE FROM community_channels c USING community_servers s
            WHERE c.id=@channel AND c.server_id=s.id
              AND (c.created_by=@user OR s.owner_id=@user OR @admin)
            RETURNING c.server_id
            """, connection);
        command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("admin", isAdmin);
        return await command.ExecuteScalarAsync(ct) as Guid?;
    }

    public async Task<CommunityChannel?> RenameChannelAsync(Guid channelId, string name, Guid userId, bool isAdmin, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            UPDATE community_channels c SET name=@name FROM community_servers s
            WHERE c.id=@channel AND c.server_id=s.id
              AND (c.created_by=@user OR s.owner_id=@user OR @admin)
            RETURNING c.id,c.server_id,c.name,c.kind,c.created_by,c.created_at
            """, connection);
        command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("name", name);
        command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("admin", isAdmin);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadChannel(reader) : null;
    }

    // Remove outra pessoa do servidor (dono ou admin). Devolve também as salas de voz do servidor, de onde ela precisa cair.
    public async Task<(RemoveMemberResult Result, IReadOnlyList<Guid> VoiceChannelIds)> RemoveServerMemberAsync(Guid serverId, Guid memberId, Guid userId, bool isAdmin, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var access = new NpgsqlCommand("SELECT owner_id FROM community_servers WHERE id=@server", connection, transaction))
        {
            access.Parameters.AddWithValue("server", serverId);
            if (await access.ExecuteScalarAsync(ct) is not Guid ownerId || (ownerId != userId && !isAdmin)) return (RemoveMemberResult.NotAllowed, []);
            if (ownerId == memberId) return (RemoveMemberResult.Owner, []);
        }
        await using (var delete = new NpgsqlCommand("DELETE FROM server_members WHERE server_id=@server AND user_id=@member", connection, transaction))
        {
            delete.Parameters.AddWithValue("server", serverId);
            delete.Parameters.AddWithValue("member", memberId);
            if (await delete.ExecuteNonQueryAsync(ct) == 0) return (RemoveMemberResult.NotMember, []);
        }
        var voiceChannelIds = new List<Guid>();
        await using (var channels = new NpgsqlCommand("SELECT id FROM community_channels WHERE server_id=@server AND kind='voice'", connection, transaction))
        {
            channels.Parameters.AddWithValue("server", serverId);
            await using var reader = await channels.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) voiceChannelIds.Add(reader.GetGuid(0));
        }
        await transaction.CommitAsync(ct);
        return (RemoveMemberResult.Removed, voiceChannelIds);
    }

    public async Task<IReadOnlyList<ChannelMessage>?> ListMessagesAsync(Guid channelId, Guid userId, DateTimeOffset? before, Guid? beforeId, CancellationToken ct)
    {
        if (!await CanAccessChannelAsync(channelId, userId, ct)) return null;
        var messages = new List<ChannelMessage>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT m.id, m.channel_id, m.user_id, u.display_name, m.body, m.created_at, m.media_url, m.media_kind, m.edited_at,
                   reply.id, reply.user_id, reply_user.display_name, reply.body, reply.media_kind
            FROM channel_messages m JOIN users u ON u.id=m.user_id
            LEFT JOIN channel_messages reply ON reply.id=m.reply_to_message_id
            LEFT JOIN users reply_user ON reply_user.id=reply.user_id
            WHERE m.channel_id=@channel AND (@before IS NULL OR (m.created_at,m.id)<(@before,@beforeId))
            ORDER BY m.created_at DESC, m.id DESC LIMIT 100
            """, connection);
        command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("before", NpgsqlTypes.NpgsqlDbType.TimestampTz, (object?)before?.ToUniversalTime() ?? DBNull.Value);
        command.Parameters.AddWithValue("beforeId", NpgsqlTypes.NpgsqlDbType.Uuid, beforeId ?? Guid.Empty);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) messages.Add(ReadMessage(reader));
        await reader.CloseAsync();
        messages.Reverse();
        var reactions = await ListMessageReactionsAsync(connection, messages.Select(message => message.Id).ToArray(), userId, false, ct);
        return messages.Select(message => message with { Reactions = reactions.GetValueOrDefault(message.Id) ?? [] }).ToList();
    }

    public async Task<ChannelMessage?> CreateMessageAsync(Guid channelId, Guid userId, string body, string? mediaUrl, string? mediaKind, Guid? replyToMessageId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            WITH inserted AS (
              INSERT INTO channel_messages (id, channel_id, user_id, body, media_url, media_kind, reply_to_message_id)
              SELECT @id, c.id, @user, @body, @mediaUrl, @mediaKind, @reply FROM community_channels c
              JOIN server_members sm ON sm.server_id=c.server_id AND sm.user_id=@user
              WHERE c.id=@channel AND (@reply IS NULL OR EXISTS(SELECT 1 FROM channel_messages target WHERE target.id=@reply AND target.channel_id=c.id))
              RETURNING *
            )
            SELECT m.id,m.channel_id,m.user_id,u.display_name,m.body,m.created_at,m.media_url,m.media_kind,m.edited_at,
                   reply.id,reply.user_id,reply_user.display_name,reply.body,reply.media_kind
            FROM inserted m JOIN users u ON u.id=m.user_id
            LEFT JOIN channel_messages reply ON reply.id=m.reply_to_message_id
            LEFT JOIN users reply_user ON reply_user.id=reply.user_id
            """, connection);
        command.Parameters.AddWithValue("id", Guid.NewGuid()); command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("body", body);
        command.Parameters.AddWithValue("mediaUrl", (object?)mediaUrl ?? DBNull.Value); command.Parameters.AddWithValue("mediaKind", (object?)mediaKind ?? DBNull.Value);
        command.Parameters.AddWithValue("reply", NpgsqlTypes.NpgsqlDbType.Uuid, (object?)replyToMessageId ?? DBNull.Value);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadMessage(reader) : null;
    }

    public async Task<ChannelMessage?> EditMessageAsync(Guid channelId, Guid messageId, Guid userId, string body, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            WITH updated AS (
              UPDATE channel_messages m SET body=@body,edited_at=now()
              WHERE m.id=@message AND m.channel_id=@channel AND m.user_id=@user
                AND EXISTS(SELECT 1 FROM community_channels c JOIN server_members sm ON sm.server_id=c.server_id WHERE c.id=m.channel_id AND sm.user_id=@user)
              RETURNING *
            )
            SELECT m.id,m.channel_id,m.user_id,u.display_name,m.body,m.created_at,m.media_url,m.media_kind,m.edited_at,
                   reply.id,reply.user_id,reply_user.display_name,reply.body,reply.media_kind
            FROM updated m JOIN users u ON u.id=m.user_id
            LEFT JOIN channel_messages reply ON reply.id=m.reply_to_message_id
            LEFT JOIN users reply_user ON reply_user.id=reply.user_id
            """, connection);
        command.Parameters.AddWithValue("message", messageId);
        command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("body", body);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadMessage(reader) : null;
    }

    // Apaga a mensagem se for da própria pessoa, do dono do servidor ou de um admin. Devolve quem tinha sido mencionado nela
    // (as menções caem em cascata) ou null se não existe/não pode. As respostas a ela ficam, sem a citação.
    public async Task<IReadOnlyList<Guid>?> DeleteMessageAsync(Guid channelId, Guid messageId, Guid userId, bool isAdmin, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            WITH removed AS (
              DELETE FROM channel_messages m USING community_channels c, community_servers s
              WHERE m.id=@message AND m.channel_id=@channel AND c.id=m.channel_id AND s.id=c.server_id
                AND (@admin OR ((m.user_id=@user OR s.owner_id=@user)
                  AND EXISTS(SELECT 1 FROM server_members sm WHERE sm.server_id=s.id AND sm.user_id=@user)))
              RETURNING m.id
            )
            SELECT ARRAY(SELECT n.recipient_user_id FROM chat_mentions n WHERE n.channel_message_id=removed.id) FROM removed
            """, connection);
        command.Parameters.AddWithValue("message", messageId);
        command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("admin", isAdmin);
        return await command.ExecuteScalarAsync(ct) as Guid[];
    }

    public async Task<bool> UpsertVoicePresenceAsync(Guid channelId, Guid userId, int level, bool muted, bool outputMuted, bool screenSharing, bool syncSession, bool syncSessionConductor, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            INSERT INTO voice_presence (user_id, channel_id, level, muted, output_muted, screen_sharing, sync_session, sync_session_conductor)
            SELECT @user, c.id, @level, @muted, @outputMuted, @screenSharing, @syncSession, @syncSessionConductor FROM community_channels c
            JOIN server_members sm ON sm.server_id=c.server_id AND sm.user_id=@user WHERE c.id=@channel AND c.kind='voice'
            ON CONFLICT (user_id) DO UPDATE SET
                channel_id=EXCLUDED.channel_id, level=EXCLUDED.level, muted=EXCLUDED.muted, output_muted=EXCLUDED.output_muted,
                screen_sharing=EXCLUDED.screen_sharing, sync_session=EXCLUDED.sync_session, sync_session_conductor=EXCLUDED.sync_session_conductor,
                joined_at=CASE WHEN voice_presence.channel_id=EXCLUDED.channel_id THEN voice_presence.joined_at ELSE now() END,
                last_seen=now()
            RETURNING user_id
            """, connection);
        command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("level", (short)Math.Clamp(level, 0, 100)); command.Parameters.AddWithValue("muted", muted); command.Parameters.AddWithValue("outputMuted", outputMuted);
        command.Parameters.AddWithValue("screenSharing", screenSharing); command.Parameters.AddWithValue("syncSession", syncSession); command.Parameters.AddWithValue("syncSessionConductor", syncSessionConductor);
        return await command.ExecuteScalarAsync(ct) is Guid;
    }

    public async Task<bool> VoiceChannelExistsAsync(Guid channelId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM community_channels c JOIN server_members sm ON sm.server_id=c.server_id WHERE c.id=@channel AND c.kind='voice' AND sm.user_id=@user)", connection);
        command.Parameters.AddWithValue("channel", channelId); command.Parameters.AddWithValue("user", userId);
        return (bool?)await command.ExecuteScalarAsync(ct) ?? false;
    }

    public async Task LeaveVoiceAsync(Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("DELETE FROM voice_presence WHERE user_id=@user", connection);
        command.Parameters.AddWithValue("user", userId);
        await command.ExecuteNonQueryAsync(ct);
    }

    public async Task<IReadOnlyList<VoicePresence>> ListVoicePresenceAsync(Guid viewerId, CancellationToken ct)
    {
        var members = new List<VoicePresence>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using (var cleanup = new NpgsqlCommand("DELETE FROM voice_presence WHERE last_seen < now() - interval '10 seconds'", connection))
            await cleanup.ExecuteNonQueryAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT p.channel_id,p.user_id,u.display_name,p.level,p.muted,p.output_muted,p.joined_at,p.last_seen,u.avatar_url,u.accent_color,p.screen_sharing,p.sync_session,p.sync_session_conductor
            FROM voice_presence p JOIN users u ON u.id=p.user_id
            JOIN community_channels c ON c.id=p.channel_id
            JOIN server_members sm ON sm.server_id=c.server_id AND sm.user_id=@viewer
            ORDER BY p.joined_at
            """, connection);
        command.Parameters.AddWithValue("viewer", viewerId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) members.Add(new VoicePresence(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetInt16(3), reader.GetBoolean(4), reader.GetBoolean(5), reader.GetFieldValue<DateTimeOffset>(6), reader.GetFieldValue<DateTimeOffset>(7), reader.IsDBNull(8) ? null : reader.GetString(8), reader.GetString(9), reader.GetBoolean(10), reader.GetBoolean(11), reader.GetBoolean(12)));
        return members;
    }

    public async Task<HashSet<Guid>> ListAccessibleVoiceChannelIdsAsync(Guid userId, CancellationToken ct)
    {
        var ids = new HashSet<Guid>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT c.id FROM community_channels c JOIN server_members sm ON sm.server_id=c.server_id WHERE sm.user_id=@user AND c.kind='voice'", connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) ids.Add(reader.GetGuid(0));
        return ids;
    }

    // Usado pelo hub de workspace (Program.cs) para escopar a presença de
    // voz global aos usuários que têm acesso ao servidor daquele canal —
    // mesmo critério de acesso já aplicado em ListAccessibleVoiceChannelIdsAsync.
    public async Task<IReadOnlyList<Guid>> ListServerMemberUserIdsForChannelAsync(Guid channelId, CancellationToken ct)
    {
        var ids = new List<Guid>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT sm.user_id FROM community_channels c JOIN server_members sm ON sm.server_id=c.server_id WHERE c.id=@channel", connection);
        command.Parameters.AddWithValue("channel", channelId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) ids.Add(reader.GetGuid(0));
        return ids;
    }

    public async Task<IReadOnlyList<Guid>> ListServerMemberUserIdsAsync(Guid serverId, CancellationToken ct)
    {
        var ids = new List<Guid>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT user_id FROM server_members WHERE server_id=@server", connection);
        command.Parameters.AddWithValue("server", serverId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) ids.Add(reader.GetGuid(0));
        return ids;
    }

    // "Colegas de servidor" de userId, em qualquer servidor que os dois
    // compartilhem — usado para saber quem deve receber um aviso de que o
    // painel de membros de algum servidor em comum pode ter mudado (ex.:
    // status de presença), sem o front precisar ficar reconsultando via poll.
    public async Task<IReadOnlyList<Guid>> ListFellowServerMemberIdsAsync(Guid userId, CancellationToken ct)
    {
        var ids = new List<Guid>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT DISTINCT sm2.user_id FROM server_members sm1 JOIN server_members sm2 ON sm2.server_id=sm1.server_id
            WHERE sm1.user_id=@user AND sm2.user_id<>@user
            """, connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) ids.Add(reader.GetGuid(0));
        return ids;
    }

    public async Task<bool> CanAccessChannelAsync(Guid channelId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM community_channels c JOIN server_members sm ON sm.server_id=c.server_id WHERE c.id=@channel AND sm.user_id=@user)", connection);
        command.Parameters.AddWithValue("channel", channelId); command.Parameters.AddWithValue("user", userId);
        return (bool?)await command.ExecuteScalarAsync(ct) ?? false;
    }

    private static async Task InsertChannelAsync(CommunityChannel channel, NpgsqlConnection connection, NpgsqlTransaction? transaction, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("INSERT INTO community_channels (id,server_id,name,kind,created_by,created_at) VALUES (@id,@server,@name,@kind,@user,@created)", connection, transaction);
        command.Parameters.AddWithValue("id", channel.Id); command.Parameters.AddWithValue("server", channel.ServerId);
        command.Parameters.AddWithValue("name", channel.Name); command.Parameters.AddWithValue("kind", channel.Kind);
        command.Parameters.AddWithValue("user", channel.CreatedBy); command.Parameters.AddWithValue("created", channel.CreatedAt);
        await command.ExecuteNonQueryAsync(ct);
    }

    private static CommunityChannel ReadChannel(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetGuid(4), reader.GetFieldValue<DateTimeOffset>(5));
    private static ChannelMessage ReadMessage(NpgsqlDataReader reader) => new(
        reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2), reader.GetString(3), reader.GetString(4), reader.GetFieldValue<DateTimeOffset>(5),
        reader.IsDBNull(6) ? null : reader.GetString(6), reader.IsDBNull(7) ? null : reader.GetString(7), null,
        reader.IsDBNull(8) ? null : reader.GetFieldValue<DateTimeOffset>(8),
        reader.IsDBNull(9) ? null : new MessageReply(reader.GetGuid(9), reader.GetGuid(10), reader.GetString(11), reader.GetString(12), reader.IsDBNull(13) ? null : reader.GetString(13)));
}

using System.Data;
using Npgsql;

namespace Circulo.Api;

public sealed partial class AppDatabase
{
    public async Task<AppUser?> GetProfileAsync(Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT u.id,u.display_name,u.email,u.role,u.status,u.created_at,u.avatar_url,u.banner_url,u.bio,u.accent_color,u.username,p.presence_status FROM users u JOIN effective_user_presence p ON p.user_id=u.id WHERE u.id=@user AND u.status='approved'", connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadUser(reader) : null;
    }

    public async Task<AppUser?> UpdateProfileAsync(Guid userId, string displayName, string? bio, string? avatarUrl, string? bannerUrl, string accentColor, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            UPDATE users SET display_name=@name,bio=@bio,avatar_url=@avatar,banner_url=@banner,accent_color=@accent
            WHERE id=@user AND status='approved'
            RETURNING id,display_name,email,role,status,created_at,avatar_url,banner_url,bio,accent_color,username,presence_status
            """, connection);
        command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("name", displayName);
        command.Parameters.AddWithValue("bio", (object?)bio ?? DBNull.Value); command.Parameters.AddWithValue("avatar", (object?)avatarUrl ?? DBNull.Value);
        command.Parameters.AddWithValue("banner", (object?)bannerUrl ?? DBNull.Value); command.Parameters.AddWithValue("accent", accentColor);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadUser(reader) : null;
    }

    // Quem vê este perfil em alguma tela e precisa do aviso "profile_changed": colegas de servidor, amigos e pedidos de
    // amizade pendentes (nos dois sentidos), mais a própria pessoa (as outras abas e aparelhos dela).
    public async Task<IReadOnlyList<Guid>> ListProfileAudienceIdsAsync(Guid userId, CancellationToken ct)
    {
        var ids = new List<Guid>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT @user
            UNION SELECT other.user_id FROM server_members mine JOIN server_members other ON other.server_id=mine.server_id WHERE mine.user_id=@user
            UNION SELECT receiver_id FROM friend_requests WHERE sender_id=@user AND status IN ('accepted','pending')
            UNION SELECT sender_id FROM friend_requests WHERE receiver_id=@user AND status IN ('accepted','pending')
            """, connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) ids.Add(reader.GetGuid(0));
        return ids;
    }

    public async Task<IReadOnlyList<Guid>> ListFriendIdsAsync(Guid userId, CancellationToken ct)
    {
        var ids = new List<Guid>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT CASE WHEN sender_id=@user THEN receiver_id ELSE sender_id END FROM friend_requests WHERE status='accepted' AND (sender_id=@user OR receiver_id=@user)", connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) ids.Add(reader.GetGuid(0));
        return ids;
    }

    public async Task<FriendOverview> GetFriendOverviewAsync(Guid userId, CancellationToken ct)
    {
        var friends = new List<FriendSummary>();
        var incoming = new List<FriendRequestSummary>();
        var outgoing = new List<FriendRequestSummary>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);

        await using (var command = new NpgsqlCommand("""
            SELECT u.id,u.display_name,u.username,u.avatar_url,u.bio,u.accent_color,p.presence_status
            FROM friend_requests f JOIN users u ON u.id=CASE WHEN f.sender_id=@user THEN f.receiver_id ELSE f.sender_id END
            JOIN effective_user_presence p ON p.user_id=u.id
            WHERE f.status='accepted' AND (f.sender_id=@user OR f.receiver_id=@user) ORDER BY u.display_name
            """, connection))
        {
            command.Parameters.AddWithValue("user", userId);
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) friends.Add(ReadFriend(reader));
        }
        await using (var command = new NpgsqlCommand("""
            SELECT f.id,u.id,u.display_name,u.username,u.avatar_url,f.created_at,f.sender_id=@user
            FROM friend_requests f JOIN users u ON u.id=CASE WHEN f.sender_id=@user THEN f.receiver_id ELSE f.sender_id END
            WHERE f.status='pending' AND (f.sender_id=@user OR f.receiver_id=@user) ORDER BY f.created_at DESC
            """, connection))
        {
            command.Parameters.AddWithValue("user", userId);
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var item = new FriendRequestSummary(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4), reader.GetFieldValue<DateTimeOffset>(5));
                (reader.GetBoolean(6) ? outgoing : incoming).Add(item);
            }
        }
        return new(friends, incoming, outgoing);
    }

    public async Task<bool> IsUsernameAvailableAsync(string username, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT NOT EXISTS(SELECT 1 FROM users WHERE lower(username)=lower(@username))", connection);
        command.Parameters.AddWithValue("username", username);
        return (bool?)await command.ExecuteScalarAsync(ct) ?? false;
    }

    public async Task<UserSearchResult?> SearchUserByUsernameAsync(Guid viewerId, string username, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT u.id,u.display_name,u.username,u.avatar_url,u.bio,u.accent_color,p.presence_status,
              CASE
                WHEN f.status='accepted' THEN 'friend'
                WHEN f.status='pending' AND f.sender_id=@viewer THEN 'outgoing'
                WHEN f.status='pending' AND f.receiver_id=@viewer THEN 'incoming'
                ELSE 'none'
              END
            FROM users u
            JOIN effective_user_presence p ON p.user_id=u.id
            LEFT JOIN LATERAL (
              SELECT sender_id,receiver_id,status FROM friend_requests
              WHERE (sender_id=@viewer AND receiver_id=u.id) OR (receiver_id=@viewer AND sender_id=u.id)
              ORDER BY CASE status WHEN 'accepted' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, created_at DESC LIMIT 1
            ) f ON true
            WHERE u.status='approved' AND u.id<>@viewer AND lower(u.username)=lower(@username)
            LIMIT 1
            """, connection);
        command.Parameters.AddWithValue("viewer", viewerId);
        command.Parameters.AddWithValue("username", username);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct)
            ? new(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4), reader.GetString(5), reader.GetString(6), reader.GetString(7))
            : null;
    }

    public async Task<AppUser?> UpdatePresenceStatusAsync(Guid userId, string status, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            UPDATE users SET presence_status=@status WHERE id=@user AND status='approved'
            RETURNING id,display_name,email,role,status,created_at,avatar_url,banner_url,bio,accent_color,username,presence_status
            """, connection);
        command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("status", status);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadUser(reader) : null;
    }

    /// <summary>Renova a sessão e devolve a presença efetiva, dizendo se ela mudou para quem vê; null se a sessão é de outra pessoa.</summary>
    public async Task<PresenceTouch?> TouchPresenceSessionAsync(Guid userId, Guid sessionId, DateTimeOffset lastActivityAt, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using (var cleanup = new NpgsqlCommand("DELETE FROM user_presence_sessions WHERE last_seen < now() - interval '1 day'", connection))
            await cleanup.ExecuteNonQueryAsync(ct);
        var before = await EffectivePresenceAsync(connection, userId, ct);
        await using (var command = new NpgsqlCommand("""
            INSERT INTO user_presence_sessions(session_id,user_id,last_activity_at,last_seen)
            SELECT @session,@user,@activity,now()
            WHERE EXISTS(SELECT 1 FROM users WHERE id=@user AND status='approved')
            ON CONFLICT(session_id) DO UPDATE SET last_activity_at=EXCLUDED.last_activity_at,last_seen=now()
            WHERE user_presence_sessions.user_id=EXCLUDED.user_id
            """, connection))
        {
            command.Parameters.AddWithValue("session", sessionId);
            command.Parameters.AddWithValue("user", userId);
            command.Parameters.AddWithValue("activity", lastActivityAt);
            if (await command.ExecuteNonQueryAsync(ct) != 1) return null;
        }
        var after = await EffectivePresenceAsync(connection, userId, ct);
        return after is null ? null : new PresenceTouch(after, after != before);
    }

    /// <summary>Presença efetiva de quem deu sinal de vida há pouco; quem falta está offline. A folga além dos 90 s é só para limitar a leitura.</summary>
    public async Task<IReadOnlyDictionary<Guid, string>> ListRecentPresenceAsync(CancellationToken ct)
    {
        var presence = new Dictionary<Guid, string>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT user_id,presence_status FROM effective_user_presence
            WHERE user_id IN (SELECT user_id FROM user_presence_sessions WHERE last_seen >= now() - interval '5 minutes')
            """, connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) presence[reader.GetGuid(0)] = reader.GetString(1);
        return presence;
    }

    private static async Task<string?> EffectivePresenceAsync(NpgsqlConnection connection, Guid userId, CancellationToken ct)
    {
        await using var status = new NpgsqlCommand("SELECT presence_status FROM effective_user_presence WHERE user_id=@user", connection);
        status.Parameters.AddWithValue("user", userId);
        return await status.ExecuteScalarAsync(ct) as string;
    }

    /// <summary>Encerra a sessão; true se isso mudou a presença que os outros veem (era a última aba aberta).</summary>
    public async Task<bool> LeavePresenceSessionAsync(Guid userId, Guid sessionId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        var before = await EffectivePresenceAsync(connection, userId, ct);
        await using var command = new NpgsqlCommand("DELETE FROM user_presence_sessions WHERE session_id=@session AND user_id=@user", connection);
        command.Parameters.AddWithValue("session", sessionId);
        command.Parameters.AddWithValue("user", userId);
        await command.ExecuteNonQueryAsync(ct);
        return await EffectivePresenceAsync(connection, userId, ct) != before;
    }

    public async Task<bool> SendFriendRequestAsync(Guid senderId, Guid receiverId, CancellationToken ct)
    {
        if (senderId == receiverId) return false;
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await using (var active = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM friend_requests WHERE status IN ('pending','accepted') AND ((sender_id=@sender AND receiver_id=@receiver) OR (sender_id=@receiver AND receiver_id=@sender)))", connection, transaction))
        {
            active.Parameters.AddWithValue("sender", senderId); active.Parameters.AddWithValue("receiver", receiverId);
            if ((bool?)await active.ExecuteScalarAsync(ct) ?? false) return false;
        }
        await using var command = new NpgsqlCommand("""
            INSERT INTO friend_requests(id,sender_id,receiver_id,status)
            SELECT @id,@sender,@receiver,'pending' WHERE EXISTS(SELECT 1 FROM users WHERE id=@receiver AND status='approved')
            RETURNING id
            """, connection, transaction);
        command.Parameters.AddWithValue("id", Guid.NewGuid()); command.Parameters.AddWithValue("sender", senderId); command.Parameters.AddWithValue("receiver", receiverId);
        var created = await command.ExecuteScalarAsync(ct) is Guid;
        if (created) await transaction.CommitAsync(ct);
        return created;
    }

    // Devolve o id de quem enviou o pedido (não bool) para que Program.cs
    // saiba a quem, além de quem respondeu, avisar via WorkspaceRealtimeRegistry.
    public async Task<Guid?> RespondFriendRequestAsync(Guid requestId, Guid receiverId, bool accept, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("UPDATE friend_requests SET status=@status,responded_at=now() WHERE id=@id AND receiver_id=@user AND status='pending' RETURNING sender_id", connection);
        command.Parameters.AddWithValue("status", accept ? "accepted" : "rejected"); command.Parameters.AddWithValue("id", requestId); command.Parameters.AddWithValue("user", receiverId);
        return await command.ExecuteScalarAsync(ct) as Guid?;
    }

    public async Task<bool> RemoveFriendAsync(Guid userId, Guid friendId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("DELETE FROM friend_requests WHERE status='accepted' AND ((sender_id=@user AND receiver_id=@friend) OR (sender_id=@friend AND receiver_id=@user))", connection);
        command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("friend", friendId);
        return await command.ExecuteNonQueryAsync(ct) > 0;
    }

    public async Task<ServerInvite?> CreateServerInviteAsync(Guid serverId, Guid userId, CancellationToken ct)
    {
        var token = PasswordHasher.NewInviteCode();
        var expires = DateTimeOffset.UtcNow.AddDays(7);
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            INSERT INTO server_invites(token_hash,server_id,created_by,expires_at)
            SELECT @hash,@server,@user,@expires WHERE EXISTS(SELECT 1 FROM server_members WHERE server_id=@server AND user_id=@user)
            RETURNING server_id
            """, connection);
        command.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token)); command.Parameters.AddWithValue("server", serverId); command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("expires", expires);
        return await command.ExecuteScalarAsync(ct) is Guid ? new(token, serverId, expires) : null;
    }

    public async Task<InvitePreviewServer?> PreviewServerInviteAsync(string token, Guid? channelId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        Guid serverId; string name; string? description, iconUrl, bannerUrl; int memberCount;
        await using (var command = new NpgsqlCommand("""
            SELECT s.id,s.name,s.description,s.icon_url,s.banner_url,(SELECT count(*) FROM server_members WHERE server_id=s.id)
            FROM server_invites i JOIN community_servers s ON s.id=i.server_id
            WHERE i.token_hash=@hash AND i.expires_at>now()
            """, connection))
        {
            command.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token));
            await using var reader = await command.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return null;
            serverId = reader.GetGuid(0);
            name = reader.GetString(1);
            description = reader.IsDBNull(2) ? null : reader.GetString(2);
            iconUrl = reader.IsDBNull(3) ? null : reader.GetString(3);
            bannerUrl = reader.IsDBNull(4) ? null : reader.GetString(4);
            memberCount = (int)reader.GetInt64(5);
        }

        InvitePreviewChannel? channel = null;
        if (channelId is { } id)
        {
            await using var channelCommand = new NpgsqlCommand(
                "SELECT name FROM community_channels WHERE id=@channel AND server_id=@server AND kind='voice'", connection);
            channelCommand.Parameters.AddWithValue("channel", id);
            channelCommand.Parameters.AddWithValue("server", serverId);
            if (await channelCommand.ExecuteScalarAsync(ct) is string channelName) channel = new(id, channelName, []);
        }
        return new(serverId, name, description, iconUrl, bannerUrl, memberCount, channel);
    }

    public async Task<Guid?> AcceptServerInviteAsync(string token, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using var find = new NpgsqlCommand("SELECT server_id FROM server_invites WHERE token_hash=@hash AND expires_at>now()", connection, transaction);
        find.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token));
        var serverId = await find.ExecuteScalarAsync(ct) as Guid?;
        if (serverId is null) return null;
        await using var join = new NpgsqlCommand("INSERT INTO server_members(server_id,user_id) VALUES (@server,@user) ON CONFLICT DO NOTHING", connection, transaction);
        join.Parameters.AddWithValue("server", serverId.Value); join.Parameters.AddWithValue("user", userId);
        await join.ExecuteNonQueryAsync(ct);
        await transaction.CommitAsync(ct);
        return serverId;
    }

    public async Task<CommunityServer?> UpdateServerProfileAsync(Guid serverId, Guid userId, bool isAdmin, string name, string? description, string? iconUrl, string? bannerUrl, string accentColor, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            UPDATE community_servers SET name=@name,description=@description,icon_url=@icon,banner_url=@banner,accent_color=@accent
            WHERE id=@server AND (owner_id=@user OR @admin)
            RETURNING id,name,owner_id,created_at,description,icon_url,banner_url,accent_color
            """, connection);
        command.Parameters.AddWithValue("server", serverId); command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("admin", isAdmin);
        command.Parameters.AddWithValue("name", name); command.Parameters.AddWithValue("description", (object?)description ?? DBNull.Value); command.Parameters.AddWithValue("icon", (object?)iconUrl ?? DBNull.Value); command.Parameters.AddWithValue("banner", (object?)bannerUrl ?? DBNull.Value); command.Parameters.AddWithValue("accent", accentColor);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? new(reader.GetGuid(0), reader.GetString(1), reader.GetGuid(2), reader.GetFieldValue<DateTimeOffset>(3), [], reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), reader.IsDBNull(6) ? null : reader.GetString(6), reader.GetString(7)) : null;
    }

    private static FriendSummary ReadFriend(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4), reader.GetString(5), reader.GetString(6));
}

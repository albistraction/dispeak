using Npgsql;

namespace Circulo.Api;

public sealed partial class AppDatabase
{
    public async Task<IReadOnlyList<CommunityServer>> ListServersAsync(CancellationToken ct)
    {
        var servers = new List<CommunityServer>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var serverCommand = new NpgsqlCommand("SELECT id, name, owner_id, created_at FROM community_servers ORDER BY created_at", connection);
        await using var reader = await serverCommand.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            servers.Add(new CommunityServer(reader.GetGuid(0), reader.GetString(1), reader.GetGuid(2), reader.GetFieldValue<DateTimeOffset>(3), []));
        await reader.CloseAsync();

        if (servers.Count == 0) return servers;
        var channels = new Dictionary<Guid, List<CommunityChannel>>();
        await using var channelCommand = new NpgsqlCommand("SELECT id, server_id, name, kind, created_by, created_at FROM community_channels ORDER BY created_at", connection);
        await using var channelReader = await channelCommand.ExecuteReaderAsync(ct);
        while (await channelReader.ReadAsync(ct))
        {
            var channel = ReadChannel(channelReader);
            if (!channels.TryGetValue(channel.ServerId, out var list)) channels[channel.ServerId] = list = [];
            list.Add(channel);
        }
        return servers.Select(server => server with { Channels = channels.GetValueOrDefault(server.Id, []) }).ToList();
    }

    public async Task<CommunityServer> CreateServerAsync(string name, Guid ownerId, CancellationToken ct)
    {
        var serverId = Guid.NewGuid();
        var createdAt = DateTimeOffset.UtcNow;
        var text = new CommunityChannel(Guid.NewGuid(), serverId, "geral", "text", ownerId, createdAt);
        var voice = new CommunityChannel(Guid.NewGuid(), serverId, "sala principal", "voice", ownerId, createdAt);
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var command = new NpgsqlCommand("INSERT INTO community_servers (id, name, owner_id, created_at) VALUES (@id,@name,@owner,@created)", connection, transaction))
        {
            command.Parameters.AddWithValue("id", serverId); command.Parameters.AddWithValue("name", name);
            command.Parameters.AddWithValue("owner", ownerId); command.Parameters.AddWithValue("created", createdAt);
            await command.ExecuteNonQueryAsync(ct);
        }
        foreach (var channel in new[] { text, voice }) await InsertChannelAsync(channel, connection, transaction, ct);
        await transaction.CommitAsync(ct);
        return new CommunityServer(serverId, name, ownerId, createdAt, [text, voice]);
    }

    public async Task<CommunityChannel?> CreateChannelAsync(Guid serverId, string name, string kind, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var exists = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM community_servers WHERE id=@id)", connection);
        exists.Parameters.AddWithValue("id", serverId);
        if (!((bool?)await exists.ExecuteScalarAsync(ct) ?? false)) return null;
        var channel = new CommunityChannel(Guid.NewGuid(), serverId, name, kind, userId, DateTimeOffset.UtcNow);
        await InsertChannelAsync(channel, connection, null, ct);
        return channel;
    }

    public async Task<IReadOnlyList<ChannelMessage>> ListMessagesAsync(Guid channelId, CancellationToken ct)
    {
        var messages = new List<ChannelMessage>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT m.id, m.channel_id, m.user_id, u.display_name, m.body, m.created_at
            FROM channel_messages m JOIN users u ON u.id=m.user_id
            WHERE m.channel_id=@channel ORDER BY m.created_at DESC LIMIT 100
            """, connection);
        command.Parameters.AddWithValue("channel", channelId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) messages.Add(ReadMessage(reader));
        messages.Reverse();
        return messages;
    }

    public async Task<ChannelMessage?> CreateMessageAsync(Guid channelId, Guid userId, string body, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            INSERT INTO channel_messages (id, channel_id, user_id, body)
            SELECT @id, c.id, @user, @body FROM community_channels c WHERE c.id=@channel
            RETURNING id, channel_id, user_id, (SELECT display_name FROM users WHERE id=@user), body, created_at
            """, connection);
        command.Parameters.AddWithValue("id", Guid.NewGuid()); command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("body", body);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadMessage(reader) : null;
    }

    public async Task<bool> UpsertVoicePresenceAsync(Guid channelId, Guid userId, int level, bool muted, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            INSERT INTO voice_presence (user_id, channel_id, level, muted)
            SELECT @user, c.id, @level, @muted FROM community_channels c WHERE c.id=@channel AND c.kind='voice'
            ON CONFLICT (user_id) DO UPDATE SET
                channel_id=EXCLUDED.channel_id, level=EXCLUDED.level, muted=EXCLUDED.muted,
                joined_at=CASE WHEN voice_presence.channel_id=EXCLUDED.channel_id THEN voice_presence.joined_at ELSE now() END,
                last_seen=now()
            RETURNING user_id
            """, connection);
        command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("channel", channelId);
        command.Parameters.AddWithValue("level", (short)Math.Clamp(level, 0, 100)); command.Parameters.AddWithValue("muted", muted);
        return await command.ExecuteScalarAsync(ct) is Guid;
    }

    public async Task LeaveVoiceAsync(Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("DELETE FROM voice_presence WHERE user_id=@user", connection);
        command.Parameters.AddWithValue("user", userId);
        await command.ExecuteNonQueryAsync(ct);
    }

    public async Task<IReadOnlyList<VoicePresence>> ListVoicePresenceAsync(CancellationToken ct)
    {
        var members = new List<VoicePresence>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using (var cleanup = new NpgsqlCommand("DELETE FROM voice_presence WHERE last_seen < now() - interval '12 seconds'", connection))
            await cleanup.ExecuteNonQueryAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT p.channel_id, p.user_id, u.display_name, p.level, p.muted, p.joined_at, p.last_seen
            FROM voice_presence p JOIN users u ON u.id=p.user_id ORDER BY p.joined_at
            """, connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) members.Add(new VoicePresence(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetInt16(3), reader.GetBoolean(4), reader.GetFieldValue<DateTimeOffset>(5), reader.GetFieldValue<DateTimeOffset>(6)));
        return members;
    }

    public async Task<IReadOnlyList<VoiceRtcPeer>> JoinVoiceRtcAsync(Guid channelId, Guid userId, Guid sessionId, CancellationToken ct)
    {
        var peers = new List<VoiceRtcPeer>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var cleanup = new NpgsqlCommand("DELETE FROM voice_rtc_sessions WHERE last_seen < now() - interval '20 seconds'; DELETE FROM voice_rtc_signals WHERE created_at < now() - interval '2 minutes'", connection, transaction))
            await cleanup.ExecuteNonQueryAsync(ct);
        await using (var list = new NpgsqlCommand("SELECT s.session_id,s.user_id,u.display_name FROM voice_rtc_sessions s JOIN users u ON u.id=s.user_id WHERE s.channel_id=@channel AND s.session_id<>@session", connection, transaction))
        {
            list.Parameters.AddWithValue("channel", channelId); list.Parameters.AddWithValue("session", sessionId);
            await using var reader = await list.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) peers.Add(new VoiceRtcPeer(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2)));
        }
        await using (var insert = new NpgsqlCommand("INSERT INTO voice_rtc_sessions (session_id,channel_id,user_id) SELECT @session,c.id,@user FROM community_channels c WHERE c.id=@channel AND c.kind='voice' ON CONFLICT (session_id) DO UPDATE SET last_seen=now()", connection, transaction))
        {
            insert.Parameters.AddWithValue("session", sessionId); insert.Parameters.AddWithValue("channel", channelId); insert.Parameters.AddWithValue("user", userId);
            if (await insert.ExecuteNonQueryAsync(ct) == 0) throw new InvalidOperationException("Sala de voz não encontrada.");
        }
        await transaction.CommitAsync(ct);
        return peers;
    }

    public async Task HeartbeatVoiceRtcAsync(Guid sessionId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("UPDATE voice_rtc_sessions SET last_seen=now() WHERE session_id=@session AND user_id=@user", connection);
        command.Parameters.AddWithValue("session", sessionId); command.Parameters.AddWithValue("user", userId);
        await command.ExecuteNonQueryAsync(ct);
    }

    public async Task PostVoiceRtcSignalAsync(Guid channelId, Guid userId, VoiceRtcSignalRequest signal, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("INSERT INTO voice_rtc_signals (channel_id,sender_session_id,target_session_id,type,description) SELECT @channel,@sender,@target,@type,@description FROM voice_rtc_sessions sender, voice_rtc_sessions target WHERE sender.session_id=@sender AND sender.user_id=@user AND target.session_id=@target AND sender.channel_id=@channel AND target.channel_id=@channel", connection);
        command.Parameters.AddWithValue("channel", channelId); command.Parameters.AddWithValue("sender", signal.SessionId); command.Parameters.AddWithValue("target", signal.TargetSessionId); command.Parameters.AddWithValue("type", signal.Type); command.Parameters.AddWithValue("description", signal.Description); command.Parameters.AddWithValue("user", userId);
        if (await command.ExecuteNonQueryAsync(ct) == 0) throw new InvalidOperationException("Participante não está mais na sala.");
    }

    public async Task<IReadOnlyList<VoiceRtcSignal>> ListVoiceRtcSignalsAsync(Guid channelId, Guid userId, Guid sessionId, long after, CancellationToken ct)
    {
        var signals = new List<VoiceRtcSignal>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT sig.id,sig.sender_session_id,sig.type,sig.description FROM voice_rtc_signals sig JOIN voice_rtc_sessions target ON target.session_id=sig.target_session_id WHERE sig.channel_id=@channel AND sig.target_session_id=@session AND target.user_id=@user AND sig.id>@after ORDER BY sig.id", connection);
        command.Parameters.AddWithValue("channel", channelId); command.Parameters.AddWithValue("session", sessionId); command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("after", after);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) signals.Add(new VoiceRtcSignal(reader.GetInt64(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3)));
        return signals;
    }

    public async Task LeaveVoiceRtcAsync(Guid sessionId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("DELETE FROM voice_rtc_sessions WHERE session_id=@session AND user_id=@user", connection);
        command.Parameters.AddWithValue("session", sessionId); command.Parameters.AddWithValue("user", userId);
        await command.ExecuteNonQueryAsync(ct);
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
    private static ChannelMessage ReadMessage(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2), reader.GetString(3), reader.GetString(4), reader.GetFieldValue<DateTimeOffset>(5));
}

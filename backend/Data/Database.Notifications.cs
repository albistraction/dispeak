using Npgsql;

namespace Circulo.Api;

public sealed partial class AppDatabase
{
    public async Task<IReadOnlyList<MentionCandidate>> SearchChannelMentionCandidatesAsync(Guid channelId, Guid viewerId, string query, CancellationToken ct)
    {
        var users = new List<MentionCandidate>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT u.id,u.display_name,u.username,u.avatar_url
            FROM community_channels c
            JOIN server_members viewer ON viewer.server_id=c.server_id AND viewer.user_id=@viewer
            JOIN server_members member ON member.server_id=c.server_id
            JOIN users u ON u.id=member.user_id AND u.status='approved'
            WHERE c.id=@source AND u.id<>@viewer AND lower(u.username) LIKE lower(@query) || '%'
            ORDER BY CASE WHEN lower(u.username)=lower(@query) THEN 0 ELSE 1 END,u.username
            LIMIT 8
            """, connection);
        command.Parameters.AddWithValue("source", channelId);
        command.Parameters.AddWithValue("viewer", viewerId);
        command.Parameters.AddWithValue("query", query);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) users.Add(ReadMentionCandidate(reader));
        return users;
    }

    public async Task<IReadOnlyList<MentionCandidate>> SearchDirectMentionCandidatesAsync(Guid conversationId, Guid viewerId, string query, CancellationToken ct)
    {
        var users = new List<MentionCandidate>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT u.id,u.display_name,u.username,u.avatar_url
            FROM direct_participants viewer
            JOIN direct_participants member ON member.conversation_id=viewer.conversation_id
            JOIN users u ON u.id=member.user_id AND u.status='approved'
            WHERE viewer.conversation_id=@source AND viewer.user_id=@viewer AND u.id<>@viewer
              AND lower(u.username) LIKE lower(@query) || '%'
            ORDER BY CASE WHEN lower(u.username)=lower(@query) THEN 0 ELSE 1 END,u.username
            LIMIT 8
            """, connection);
        command.Parameters.AddWithValue("source", conversationId);
        command.Parameters.AddWithValue("viewer", viewerId);
        command.Parameters.AddWithValue("query", query);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) users.Add(ReadMentionCandidate(reader));
        return users;
    }

    // Devolve os ids dos destinatários (não void) para que Program.cs possa
    // empurrar "mention_changed" via WorkspaceRealtimeRegistry, sem precisar
    // de uma consulta separada.
    public async Task<IReadOnlyList<Guid>> CreateChannelMentionsAsync(Guid messageId, Guid senderId, string[] usernames, CancellationToken ct)
    {
        if (usernames.Length == 0) return [];
        var recipients = new List<Guid>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            INSERT INTO chat_mentions(id,recipient_user_id,sender_user_id,channel_message_id)
            SELECT gen_random_uuid(),u.id,@sender,m.id
            FROM channel_messages m
            JOIN community_channels c ON c.id=m.channel_id
            JOIN server_members sm ON sm.server_id=c.server_id
            JOIN users u ON u.id=sm.user_id
            WHERE m.id=@message AND m.user_id=@sender AND u.id<>@sender AND lower(u.username)=ANY(@usernames)
            ON CONFLICT DO NOTHING
            RETURNING recipient_user_id
            """, connection);
        command.Parameters.AddWithValue("message", messageId);
        command.Parameters.AddWithValue("sender", senderId);
        command.Parameters.AddWithValue("usernames", usernames);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) recipients.Add(reader.GetGuid(0));
        return recipients;
    }

    public async Task<IReadOnlyList<Guid>> CreateDirectMentionsAsync(Guid messageId, Guid senderId, string[] usernames, CancellationToken ct)
    {
        if (usernames.Length == 0) return [];
        var recipients = new List<Guid>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            INSERT INTO chat_mentions(id,recipient_user_id,sender_user_id,direct_message_id)
            SELECT gen_random_uuid(),u.id,@sender,m.id
            FROM direct_messages m
            JOIN direct_participants p ON p.conversation_id=m.conversation_id
            JOIN users u ON u.id=p.user_id
            WHERE m.id=@message AND m.user_id=@sender AND u.id<>@sender AND lower(u.username)=ANY(@usernames)
            ON CONFLICT DO NOTHING
            RETURNING recipient_user_id
            """, connection);
        command.Parameters.AddWithValue("message", messageId);
        command.Parameters.AddWithValue("sender", senderId);
        command.Parameters.AddWithValue("usernames", usernames);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) recipients.Add(reader.GetGuid(0));
        return recipients;
    }

    public async Task ClearMessageMentionsAsync(Guid messageId, Guid senderId, bool direct, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        var column = direct ? "direct_message_id" : "channel_message_id";
        var table = direct ? "direct_messages" : "channel_messages";
        await using var command = new NpgsqlCommand($"DELETE FROM chat_mentions WHERE {column}=@message AND EXISTS(SELECT 1 FROM {table} m WHERE m.id=@message AND m.user_id=@sender)", connection);
        command.Parameters.AddWithValue("message", messageId);
        command.Parameters.AddWithValue("sender", senderId);
        await command.ExecuteNonQueryAsync(ct);
    }

    public async Task<IReadOnlyList<MentionNotification>> ListMentionNotificationsAsync(Guid userId, CancellationToken ct)
    {
        var notifications = new List<MentionNotification>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT mention_id,sender_id,sender_name,sender_username,sender_avatar,body,source_kind,source_id,server_id,source_name,created_at,read_at
            FROM (
              SELECT n.id mention_id,s.id sender_id,s.display_name sender_name,s.username sender_username,s.avatar_url sender_avatar,
                m.body,'channel' source_kind,c.id source_id,c.server_id,c.name source_name,n.created_at,n.read_at
              FROM chat_mentions n JOIN users s ON s.id=n.sender_user_id
              JOIN channel_messages m ON m.id=n.channel_message_id JOIN community_channels c ON c.id=m.channel_id
              WHERE n.recipient_user_id=@user
              UNION ALL
              SELECT n.id,s.id,s.display_name,s.username,s.avatar_url,m.body,'direct',m.conversation_id,NULL,'Conversa privada',n.created_at,n.read_at
              FROM chat_mentions n JOIN users s ON s.id=n.sender_user_id
              JOIN direct_messages m ON m.id=n.direct_message_id
              WHERE n.recipient_user_id=@user
            ) mentions ORDER BY created_at DESC LIMIT 50
            """, connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) notifications.Add(new(
            reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4),
            reader.GetString(5), reader.GetString(6), reader.GetGuid(7), reader.IsDBNull(8) ? null : reader.GetGuid(8), reader.GetString(9),
            reader.GetFieldValue<DateTimeOffset>(10), reader.IsDBNull(11) ? null : reader.GetFieldValue<DateTimeOffset>(11)));
        return notifications;
    }

    public async Task<bool> MarkMentionReadAsync(Guid notificationId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("UPDATE chat_mentions SET read_at=COALESCE(read_at,now()) WHERE id=@id AND recipient_user_id=@user", connection);
        command.Parameters.AddWithValue("id", notificationId);
        command.Parameters.AddWithValue("user", userId);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    public async Task MarkAllMentionsReadAsync(Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("UPDATE chat_mentions SET read_at=now() WHERE recipient_user_id=@user AND read_at IS NULL", connection);
        command.Parameters.AddWithValue("user", userId);
        await command.ExecuteNonQueryAsync(ct);
    }

    private static MentionCandidate ReadMentionCandidate(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3));
}

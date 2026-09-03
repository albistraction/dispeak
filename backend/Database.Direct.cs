using System.Data;
using Npgsql;

namespace Circulo.Api;

public sealed partial class AppDatabase
{
    public async Task<IReadOnlyList<AppUser>> ListApprovedUsersAsync(CancellationToken ct)
    {
        var users = new List<AppUser>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT id,display_name,email,role,status,created_at,avatar_url,banner_url,bio,accent_color,username,presence_status FROM users WHERE status='approved' ORDER BY display_name", connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) users.Add(ReadUser(reader));
        return users;
    }

    public async Task<IReadOnlyList<DirectConversation>> ListDirectConversationsAsync(Guid userId, CancellationToken ct)
    {
        var conversations = new List<DirectConversation>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT c.id,other_user.id,other_user.display_name,c.created_at,other_user.avatar_url,other_user.bio,other_user.accent_color
            FROM direct_conversations c
            JOIN direct_participants mine ON mine.conversation_id=c.id AND mine.user_id=@user
            JOIN direct_participants other ON other.conversation_id=c.id AND other.user_id<>@user
            JOIN users other_user ON other_user.id=other.user_id AND other_user.status='approved'
            WHERE EXISTS(SELECT 1 FROM friend_requests f WHERE f.status='accepted'
              AND ((f.sender_id=@user AND f.receiver_id=other.user_id) OR (f.receiver_id=@user AND f.sender_id=other.user_id)))
            ORDER BY c.created_at
            """, connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) conversations.Add(new(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetFieldValue<DateTimeOffset>(3), reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), reader.GetString(6)));
        return conversations;
    }

    public async Task<DirectConversation?> GetOrCreateDirectConversationAsync(Guid userId, Guid otherUserId, CancellationToken ct)
    {
        if (userId == otherUserId) return null;
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await using (var friendship = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM friend_requests WHERE status='accepted' AND ((sender_id=@user AND receiver_id=@other) OR (sender_id=@other AND receiver_id=@user)))", connection, transaction))
        {
            friendship.Parameters.AddWithValue("user", userId); friendship.Parameters.AddWithValue("other", otherUserId);
            if (!((bool?)await friendship.ExecuteScalarAsync(ct) ?? false)) return null;
        }
        Guid? conversationId = null;
        await using (var find = new NpgsqlCommand("""
            SELECT p.conversation_id FROM direct_participants p
            WHERE p.user_id IN (@user, @other)
            GROUP BY p.conversation_id HAVING count(*)=2 AND (SELECT count(*) FROM direct_participants allp WHERE allp.conversation_id=p.conversation_id)=2
            LIMIT 1
            """, connection, transaction))
        {
            find.Parameters.AddWithValue("user", userId); find.Parameters.AddWithValue("other", otherUserId);
            conversationId = await find.ExecuteScalarAsync(ct) as Guid?;
        }
        if (conversationId is null)
        {
            await using var valid = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM users WHERE id=@other AND status='approved')", connection, transaction);
            valid.Parameters.AddWithValue("other", otherUserId);
            if (!((bool?)await valid.ExecuteScalarAsync(ct) ?? false)) return null;
            conversationId = Guid.NewGuid();
            await using var create = new NpgsqlCommand("INSERT INTO direct_conversations(id) VALUES (@id); INSERT INTO direct_participants(conversation_id,user_id) VALUES (@id,@user),(@id,@other)", connection, transaction);
            create.Parameters.AddWithValue("id", conversationId.Value); create.Parameters.AddWithValue("user", userId); create.Parameters.AddWithValue("other", otherUserId);
            await create.ExecuteNonQueryAsync(ct);
        }
        await transaction.CommitAsync(ct);
        await using var fetch = new NpgsqlCommand("SELECT id,display_name,avatar_url,bio,accent_color FROM users WHERE id=@other", connection);
        fetch.Parameters.AddWithValue("other", otherUserId);
        await using var reader = await fetch.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? new(conversationId.Value, reader.GetGuid(0), reader.GetString(1), DateTimeOffset.UtcNow, reader.IsDBNull(2) ? null : reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3), reader.GetString(4)) : null;
    }

    public async Task<bool> CanAccessCallAsync(Guid roomId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(SELECT 1 FROM community_channels c JOIN server_members sm ON sm.server_id=c.server_id WHERE c.id=@room AND c.kind='voice' AND sm.user_id=@user)
                OR EXISTS(SELECT 1 FROM direct_participants mine JOIN direct_participants other ON other.conversation_id=mine.conversation_id AND other.user_id<>@user
                  WHERE mine.conversation_id=@room AND mine.user_id=@user AND EXISTS(SELECT 1 FROM friend_requests f WHERE f.status='accepted'
                    AND ((f.sender_id=@user AND f.receiver_id=other.user_id) OR (f.receiver_id=@user AND f.sender_id=other.user_id))))
            """, connection);
        command.Parameters.AddWithValue("room", roomId); command.Parameters.AddWithValue("user", userId);
        return (bool?)await command.ExecuteScalarAsync(ct) ?? false;
    }

    public async Task<IReadOnlyList<DirectMessage>?> ListDirectMessagesAsync(Guid conversationId, Guid userId, CancellationToken ct)
    {
        if (!await IsDirectParticipantAsync(conversationId, userId, ct)) return null;
        var messages = new List<DirectMessage>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT m.id, m.conversation_id, m.user_id, u.display_name, m.body, m.created_at, m.media_url, m.media_kind
            FROM direct_messages m JOIN users u ON u.id=m.user_id
            WHERE m.conversation_id=@conversation ORDER BY m.created_at DESC LIMIT 100
            """, connection);
        command.Parameters.AddWithValue("conversation", conversationId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) messages.Add(ReadDirectMessage(reader));
        await reader.CloseAsync();
        messages.Reverse();
        var reactions = await ListMessageReactionsAsync(connection, messages.Select(message => message.Id).ToArray(), userId, true, ct);
        return messages.Select(message => message with { Reactions = reactions.GetValueOrDefault(message.Id) ?? [] }).ToList();
    }

    public async Task<DirectMessage?> CreateDirectMessageAsync(Guid conversationId, Guid userId, string body, string? mediaUrl, string? mediaKind, CancellationToken ct)
    {
        if (!await IsDirectParticipantAsync(conversationId, userId, ct)) return null;
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            INSERT INTO direct_messages(id,conversation_id,user_id,body,media_url,media_kind)
            SELECT @id,@conversation,@user,@body,@mediaUrl,@mediaKind
            RETURNING id,conversation_id,user_id,(SELECT display_name FROM users WHERE id=@user),body,created_at,media_url,media_kind
            """, connection);
        command.Parameters.AddWithValue("id", Guid.NewGuid()); command.Parameters.AddWithValue("conversation", conversationId); command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("body", body); command.Parameters.AddWithValue("mediaUrl", (object?)mediaUrl ?? DBNull.Value); command.Parameters.AddWithValue("mediaKind", (object?)mediaKind ?? DBNull.Value);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadDirectMessage(reader) : null;
    }

    public async Task<PrivateCall?> CreatePrivateCallAsync(Guid conversationId, Guid callerId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        Guid? calleeId;
        await using (var participant = new NpgsqlCommand("""
            SELECT p.user_id FROM direct_participants p WHERE p.conversation_id=@conversation AND p.user_id<>@caller
            AND EXISTS(SELECT 1 FROM direct_participants mine WHERE mine.conversation_id=@conversation AND mine.user_id=@caller)
            AND EXISTS(SELECT 1 FROM friend_requests f WHERE f.status='accepted'
              AND ((f.sender_id=@caller AND f.receiver_id=p.user_id) OR (f.receiver_id=@caller AND f.sender_id=p.user_id))) LIMIT 1
            """, connection, transaction))
        {
            participant.Parameters.AddWithValue("conversation", conversationId);
            participant.Parameters.AddWithValue("caller", callerId);
            calleeId = await participant.ExecuteScalarAsync(ct) as Guid?;
        }
        if (calleeId is null) return null;
        await using (var endPrevious = new NpgsqlCommand("UPDATE private_calls SET status='ended', ended_at=now() WHERE status IN ('ringing','accepted') AND (caller_id=@caller OR callee_id=@caller)", connection, transaction))
        {
            endPrevious.Parameters.AddWithValue("caller", callerId);
            await endPrevious.ExecuteNonQueryAsync(ct);
        }
        var id = Guid.NewGuid();
        await using (var create = new NpgsqlCommand("INSERT INTO private_calls(id,conversation_id,caller_id,callee_id,status) VALUES (@id,@conversation,@caller,@callee,'ringing')", connection, transaction))
        {
            create.Parameters.AddWithValue("id", id);
            create.Parameters.AddWithValue("conversation", conversationId);
            create.Parameters.AddWithValue("caller", callerId);
            create.Parameters.AddWithValue("callee", calleeId.Value);
            await create.ExecuteNonQueryAsync(ct);
        }
        await transaction.CommitAsync(ct);
        return await GetPrivateCallAsync(id, callerId, ct);
    }

    public async Task<PrivateCall?> GetActivePrivateCallAsync(Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using (var expire = new NpgsqlCommand("UPDATE private_calls SET status='ended', ended_at=now() WHERE status='ringing' AND created_at < now() - interval '60 seconds'", connection))
            await expire.ExecuteNonQueryAsync(ct);
        await using var command = new NpgsqlCommand($"{PrivateCallSelect} WHERE (c.caller_id=@user OR c.callee_id=@user) AND c.status IN ('ringing','accepted') ORDER BY c.created_at DESC LIMIT 1", connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadPrivateCall(reader) : null;
    }

    public async Task<PrivateCall?> GetPrivateCallAsync(Guid callId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand($"{PrivateCallSelect} WHERE c.id=@id AND (c.caller_id=@user OR c.callee_id=@user)", connection);
        command.Parameters.AddWithValue("id", callId);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadPrivateCall(reader) : null;
    }

    public async Task<PrivateCall?> UpdatePrivateCallAsync(Guid callId, Guid userId, string action, CancellationToken ct)
    {
        var assignment = action switch
        {
            "accept" => "status='accepted', answered_at=now()",
            "reject" => "status='rejected', ended_at=now()",
            "end" => "status='ended', ended_at=now()",
            _ => null,
        };
        if (assignment is null) return null;
        var permission = action is "accept" or "reject" ? "callee_id=@user AND status='ringing'" : "(caller_id=@user OR callee_id=@user) AND status IN ('ringing','accepted')";
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using (var command = new NpgsqlCommand($"UPDATE private_calls SET {assignment} WHERE id=@id AND {permission}", connection))
        {
            command.Parameters.AddWithValue("id", callId);
            command.Parameters.AddWithValue("user", userId);
            if (await command.ExecuteNonQueryAsync(ct) == 0) return null;
        }
        return await GetPrivateCallAsync(callId, userId, ct);
    }

    public async Task<IReadOnlyList<UserSticker>> ListStickersAsync(Guid userId, CancellationToken ct)
    {
        var stickers = new List<UserSticker>();
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT id,user_id,name,url,created_at FROM user_stickers WHERE user_id=@user ORDER BY created_at", connection);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) stickers.Add(new(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetFieldValue<DateTimeOffset>(4)));
        return stickers;
    }

    public async Task<UserSticker> CreateStickerAsync(Guid userId, string name, string url, CancellationToken ct)
    {
        var sticker = new UserSticker(Guid.NewGuid(), userId, name, url, DateTimeOffset.UtcNow);
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("INSERT INTO user_stickers(id,user_id,name,url,created_at) VALUES (@id,@user,@name,@url,@created)", connection);
        command.Parameters.AddWithValue("id", sticker.Id); command.Parameters.AddWithValue("user", sticker.UserId); command.Parameters.AddWithValue("name", sticker.Name); command.Parameters.AddWithValue("url", sticker.Url); command.Parameters.AddWithValue("created", sticker.CreatedAt);
        await command.ExecuteNonQueryAsync(ct);
        return sticker;
    }

    private async Task<bool> IsDirectParticipantAsync(Guid conversationId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS(SELECT 1 FROM direct_participants mine
            JOIN direct_participants other ON other.conversation_id=mine.conversation_id AND other.user_id<>@user
            WHERE mine.conversation_id=@conversation AND mine.user_id=@user
              AND EXISTS(SELECT 1 FROM friend_requests f WHERE f.status='accepted'
                AND ((f.sender_id=@user AND f.receiver_id=other.user_id) OR (f.receiver_id=@user AND f.sender_id=other.user_id))))
            """, connection);
        command.Parameters.AddWithValue("conversation", conversationId); command.Parameters.AddWithValue("user", userId);
        return (bool?)await command.ExecuteScalarAsync(ct) ?? false;
    }

    private static DirectMessage ReadDirectMessage(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2), reader.GetString(3), reader.GetString(4), reader.GetFieldValue<DateTimeOffset>(5), reader.IsDBNull(6) ? null : reader.GetString(6), reader.IsDBNull(7) ? null : reader.GetString(7));

    private const string PrivateCallSelect = """
        SELECT c.id,c.conversation_id,c.caller_id,caller.display_name,c.callee_id,callee.display_name,c.status,c.created_at,c.answered_at,c.ended_at
        FROM private_calls c JOIN users caller ON caller.id=c.caller_id JOIN users callee ON callee.id=c.callee_id
        """;

    private static PrivateCall ReadPrivateCall(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2), reader.GetString(3), reader.GetGuid(4), reader.GetString(5), reader.GetString(6), reader.GetFieldValue<DateTimeOffset>(7), reader.IsDBNull(8) ? null : reader.GetFieldValue<DateTimeOffset>(8), reader.IsDBNull(9) ? null : reader.GetFieldValue<DateTimeOffset>(9));
}

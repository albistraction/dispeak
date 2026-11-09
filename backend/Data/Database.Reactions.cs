using Npgsql;

namespace Circulo.Api;

public sealed partial class AppDatabase
{
    public Task<IReadOnlyList<MessageReaction>?> ToggleChannelMessageReactionAsync(Guid channelId, Guid messageId, Guid userId, string kind, string value, CancellationToken ct) =>
        ToggleMessageReactionAsync(channelId, messageId, userId, kind, value, false, ct);

    public Task<IReadOnlyList<MessageReaction>?> ToggleDirectMessageReactionAsync(Guid conversationId, Guid messageId, Guid userId, string kind, string value, CancellationToken ct) =>
        ToggleMessageReactionAsync(conversationId, messageId, userId, kind, value, true, ct);

    private async Task<IReadOnlyList<MessageReaction>?> ToggleMessageReactionAsync(Guid scopeId, Guid messageId, Guid userId, string kind, string value, bool direct, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        var accessSql = direct
            ? "SELECT EXISTS(SELECT 1 FROM direct_messages m JOIN direct_participants p ON p.conversation_id=m.conversation_id WHERE m.id=@message AND m.conversation_id=@scope AND p.user_id=@user)"
            : "SELECT EXISTS(SELECT 1 FROM channel_messages m JOIN community_channels c ON c.id=m.channel_id JOIN server_members sm ON sm.server_id=c.server_id WHERE m.id=@message AND m.channel_id=@scope AND sm.user_id=@user)";
        await using (var access = new NpgsqlCommand(accessSql, connection, transaction))
        {
            access.Parameters.AddWithValue("message", messageId);
            access.Parameters.AddWithValue("scope", scopeId);
            access.Parameters.AddWithValue("user", userId);
            if (!((bool?)await access.ExecuteScalarAsync(ct) ?? false)) return null;
        }

        var messageColumn = direct ? "direct_message_id" : "channel_message_id";
        if (kind == "sticker")
        {
            await using var sticker = new NpgsqlCommand($"""
                SELECT EXISTS(SELECT 1 FROM user_stickers WHERE user_id=@user AND url=@value)
                    OR EXISTS(SELECT 1 FROM message_reactions WHERE {messageColumn}=@message AND kind='sticker' AND value=@value)
                """, connection, transaction);
            sticker.Parameters.AddWithValue("user", userId);
            sticker.Parameters.AddWithValue("message", messageId);
            sticker.Parameters.AddWithValue("value", value);
            if (!((bool?)await sticker.ExecuteScalarAsync(ct) ?? false)) return null;
        }

        var removed = false;
        await using (var delete = new NpgsqlCommand($"DELETE FROM message_reactions WHERE {messageColumn}=@message AND user_id=@user AND kind=@kind AND value=@value RETURNING id", connection, transaction))
        {
            delete.Parameters.AddWithValue("message", messageId);
            delete.Parameters.AddWithValue("user", userId);
            delete.Parameters.AddWithValue("kind", kind);
            delete.Parameters.AddWithValue("value", value);
            removed = await delete.ExecuteScalarAsync(ct) is Guid;
        }
        if (!removed)
        {
            await using var insert = new NpgsqlCommand($"INSERT INTO message_reactions(id,{messageColumn},user_id,kind,value) VALUES (@id,@message,@user,@kind,@value) ON CONFLICT DO NOTHING", connection, transaction);
            insert.Parameters.AddWithValue("id", Guid.NewGuid());
            insert.Parameters.AddWithValue("message", messageId);
            insert.Parameters.AddWithValue("user", userId);
            insert.Parameters.AddWithValue("kind", kind);
            insert.Parameters.AddWithValue("value", value);
            await insert.ExecuteNonQueryAsync(ct);
        }
        await transaction.CommitAsync(ct);
        var grouped = await ListMessageReactionsAsync(connection, [messageId], userId, direct, ct);
        return grouped.GetValueOrDefault(messageId) ?? [];
    }

    private static async Task<Dictionary<Guid, IReadOnlyList<MessageReaction>>> ListMessageReactionsAsync(NpgsqlConnection connection, Guid[] messageIds, Guid viewerId, bool direct, CancellationToken ct)
    {
        var grouped = new Dictionary<Guid, IReadOnlyList<MessageReaction>>();
        if (messageIds.Length == 0) return grouped;
        var messageColumn = direct ? "direct_message_id" : "channel_message_id";
        await using var command = new NpgsqlCommand($"""
            SELECT {messageColumn}, kind, value, count(*)::int, bool_or(user_id=@viewer)
            FROM message_reactions
            WHERE {messageColumn}=ANY(@messages)
            GROUP BY {messageColumn}, kind, value
            ORDER BY min(created_at)
            """, connection);
        command.Parameters.AddWithValue("viewer", viewerId);
        command.Parameters.AddWithValue("messages", messageIds);
        var mutable = new Dictionary<Guid, List<MessageReaction>>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            var messageId = reader.GetGuid(0);
            if (!mutable.TryGetValue(messageId, out var reactions)) mutable[messageId] = reactions = [];
            reactions.Add(new MessageReaction(reader.GetString(1), reader.GetString(2), reader.GetInt32(3), reader.GetBoolean(4)));
        }
        foreach (var pair in mutable) grouped[pair.Key] = pair.Value;
        return grouped;
    }
}

using System.Collections.Concurrent;

namespace Circulo.Api;

public sealed record TypingUser(Guid UserId, string DisplayName);

public sealed class ChatTypingRegistry
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(4);
    private readonly ConcurrentDictionary<string, ConcurrentDictionary<Guid, Entry>> _rooms = new();

    public void Touch(string scope, Guid roomId, AppUser user)
    {
        var room = _rooms.GetOrAdd(Key(scope, roomId), _ => new());
        room[user.Id] = new(user.DisplayName, DateTimeOffset.UtcNow);
    }

    public void Clear(string scope, Guid roomId, Guid userId)
    {
        if (_rooms.TryGetValue(Key(scope, roomId), out var room)) room.TryRemove(userId, out _);
    }

    public IReadOnlyList<TypingUser> List(string scope, Guid roomId, Guid viewerId)
    {
        if (!_rooms.TryGetValue(Key(scope, roomId), out var room)) return [];
        var cutoff = DateTimeOffset.UtcNow - Lifetime;
        foreach (var stale in room.Where(item => item.Value.SeenAt < cutoff).Select(item => item.Key).ToArray())
            room.TryRemove(stale, out _);
        return room.Where(item => item.Key != viewerId).Select(item => new TypingUser(item.Key, item.Value.DisplayName)).ToArray();
    }

    private static string Key(string scope, Guid roomId) => $"{scope}:{roomId:N}";
    private sealed record Entry(string DisplayName, DateTimeOffset SeenAt);
}

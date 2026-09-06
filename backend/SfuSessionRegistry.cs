using System.Collections.Concurrent;
using System.Text.Json;

namespace Circulo.Api;

/// <summary>
/// Autoriza o proxy SFU. Sessões e tracks são opacas para o cliente, mas só o
/// dono pode mutar sua sessão e só tracks publicados na mesma sala podem ser
/// assinados. Estado quente segue a mesma limitação de processo único da
/// sinalização WebSocket existente.
/// </summary>
public sealed class SfuSessionRegistry
{
    private sealed class Session(Guid roomId, Guid userId)
    {
        public Guid RoomId { get; } = roomId;
        public Guid UserId { get; } = userId;
        public ConcurrentDictionary<string, byte> PublishedTracks { get; } = new(StringComparer.Ordinal);
        public long LastSeen = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    }

    private readonly ConcurrentDictionary<string, Session> _sessions = new(StringComparer.Ordinal);

    public void Register(string sessionId, Guid roomId, Guid userId)
    {
        Prune();
        _sessions[sessionId] = new Session(roomId, userId);
    }

    public bool Owns(string sessionId, Guid roomId, Guid userId) =>
        _sessions.TryGetValue(sessionId, out var session) &&
        session.RoomId == roomId && session.UserId == userId && Touch(session);

    public bool ValidateTrackRequest(string ownerSessionId, Guid roomId, Guid userId, JsonElement body, out string error)
    {
        error = "";
        if (!Owns(ownerSessionId, roomId, userId)) { error = "Sessão SFU inválida."; return false; }
        if (!body.TryGetProperty("tracks", out var tracks) || tracks.ValueKind != JsonValueKind.Array || tracks.GetArrayLength() is < 1 or > 16)
        { error = "Lista de tracks inválida."; return false; }

        foreach (var track in tracks.EnumerateArray())
        {
            var location = track.TryGetProperty("location", out var locationNode) ? locationNode.GetString() : null;
            var trackName = track.TryGetProperty("trackName", out var nameNode) ? nameNode.GetString() : null;
            if (trackName is null || trackName.Length is < 1 or > 160 || (location != "local" && location != "remote"))
            { error = "Descrição de track inválida."; return false; }
            if (location == "remote")
            {
                var remoteSessionId = track.TryGetProperty("sessionId", out var sessionNode) ? sessionNode.GetString() : null;
                if (remoteSessionId is null || !_sessions.TryGetValue(remoteSessionId, out var publisher) ||
                    publisher.RoomId != roomId || !publisher.PublishedTracks.ContainsKey(trackName))
                { error = "Track remota indisponível nesta sala."; return false; }
            }
        }
        return true;
    }

    public void RegisterPublishedTracks(string sessionId, JsonElement body)
    {
        if (!_sessions.TryGetValue(sessionId, out var session) || !body.TryGetProperty("tracks", out var tracks)) return;
        foreach (var track in tracks.EnumerateArray())
        {
            if (track.TryGetProperty("location", out var location) && location.GetString() == "local" &&
                track.TryGetProperty("trackName", out var name) && name.GetString() is { Length: > 0 } trackName)
                session.PublishedTracks[trackName] = 0;
        }
    }

    public void RemovePublishedTracks(string sessionId, JsonElement body)
    {
        if (!_sessions.TryGetValue(sessionId, out var session) || !body.TryGetProperty("tracks", out var tracks)) return;
        foreach (var track in tracks.EnumerateArray())
            if (track.TryGetProperty("trackName", out var name) && name.GetString() is { Length: > 0 } trackName)
                session.PublishedTracks.TryRemove(trackName, out _);
    }

    private static bool Touch(Session session)
    {
        Interlocked.Exchange(ref session.LastSeen, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        return true;
    }

    private void Prune()
    {
        var cutoff = DateTimeOffset.UtcNow.AddHours(-6).ToUnixTimeMilliseconds();
        foreach (var stale in _sessions.Where(entry => Interlocked.Read(ref entry.Value.LastSeen) < cutoff).Select(entry => entry.Key))
            _sessions.TryRemove(stale, out _);
    }
}

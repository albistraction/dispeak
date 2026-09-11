using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Circulo.Api;

public sealed class VoiceSignalingRegistry(ILogger<VoiceSignalingRegistry> logger)
{
    public sealed record SignalingTicket(string Token, Guid SessionId);
    private sealed record Ticket(Guid ChannelId, Guid SessionId, Guid UserId, string DisplayName, string? AvatarUrl, string AccentColor, DateTimeOffset ExpiresAt);
    private sealed class Client(Guid sessionId, Guid userId, string displayName, string? avatarUrl, string accentColor, WebSocket socket)
    {
        private readonly long _joinedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private long _lastSeen = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private int _level;
        private int _muted;
        private int _outputMuted;
        private int _screenSharing;
        private int _syncSession;

        public Guid SessionId { get; } = sessionId;
        public Guid UserId { get; } = userId;
        public string DisplayName { get; } = displayName;
        public string? AvatarUrl { get; } = avatarUrl;
        public string AccentColor { get; } = accentColor;
        public WebSocket Socket { get; } = socket;
        public SemaphoreSlim SendLock { get; } = new(1, 1);
        public long LastSeen => Interlocked.Read(ref _lastSeen);

        public void UpdatePresence(int level, bool muted, bool outputMuted, bool screenSharing = false, bool syncSession = false)
        {
            Volatile.Write(ref _level, Math.Clamp(level, 0, 100));
            Volatile.Write(ref _muted, muted ? 1 : 0);
            Volatile.Write(ref _outputMuted, outputMuted ? 1 : 0);
            Volatile.Write(ref _screenSharing, screenSharing ? 1 : 0);
            Volatile.Write(ref _syncSession, syncSession ? 1 : 0);
            Interlocked.Exchange(ref _lastSeen, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        }

        public void MarkLeft() => Interlocked.Exchange(ref _lastSeen, 0);

        public VoicePresence Snapshot(Guid channelId) => new(
            channelId,
            UserId,
            DisplayName,
            Volatile.Read(ref _level),
            Volatile.Read(ref _muted) == 1,
            Volatile.Read(ref _outputMuted) == 1,
            DateTimeOffset.FromUnixTimeMilliseconds(_joinedAt),
            DateTimeOffset.FromUnixTimeMilliseconds(LastSeen),
            AvatarUrl,
            AccentColor,
            Volatile.Read(ref _screenSharing) == 1,
            Volatile.Read(ref _syncSession) == 1);
    }

    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<Guid, Client>> _rooms = new();
    private readonly ConcurrentDictionary<string, Ticket> _tickets = new();

    public SignalingTicket CreateTicket(Guid channelId, AppUser user)
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var expired in _tickets.Where(entry => entry.Value.ExpiresAt <= now).Select(entry => entry.Key))
            _tickets.TryRemove(expired, out _);

        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var sessionId = Guid.NewGuid();
        _tickets[token] = new Ticket(channelId, sessionId, user.Id, user.DisplayName, user.AvatarUrl, user.AccentColor, now.AddSeconds(45));
        return new SignalingTicket(token, sessionId);
    }

    public IReadOnlyList<VoicePresence> ListPresence()
    {
        var cutoff = DateTimeOffset.UtcNow.AddSeconds(-6).ToUnixTimeMilliseconds();
        return _rooms
            .SelectMany(room => room.Value.Values.Select(client => (ChannelId: room.Key, Client: client)))
            .Where(entry => entry.Client.Socket.State == WebSocketState.Open && entry.Client.LastSeen >= cutoff)
            .GroupBy(entry => entry.Client.UserId)
            .Select(group => group.OrderByDescending(entry => entry.Client.LastSeen).First())
            .Select(entry => entry.Client.Snapshot(entry.ChannelId))
            .OrderBy(member => member.JoinedAt)
            .ToArray();
    }

    public bool UpdatePresence(Guid channelId, Guid userId, int level, bool muted, bool outputMuted, bool screenSharing = false, bool syncSession = false)
    {
        if (!_rooms.TryGetValue(channelId, out var room)) return false;
        var updated = false;
        foreach (var client in room.Values.Where(client => client.UserId == userId && client.Socket.State == WebSocketState.Open))
        {
            client.UpdatePresence(level, muted, outputMuted, screenSharing, syncSession);
            updated = true;
        }
        return updated;
    }

    public void MarkUserLeft(Guid userId)
    {
        foreach (var client in _rooms.Values.SelectMany(room => room.Values).Where(client => client.UserId == userId))
            client.MarkLeft();
    }

    public async Task CloseRoomAsync(Guid channelId)
    {
        foreach (var ticket in _tickets.Where(entry => entry.Value.ChannelId == channelId).Select(entry => entry.Key))
            _tickets.TryRemove(ticket, out _);
        if (!_rooms.TryRemove(channelId, out var room)) return;
        foreach (var client in room.Values)
        {
            client.MarkLeft();
            if (client.Socket.State != WebSocketState.Open) continue;
            try { await client.Socket.CloseOutputAsync((WebSocketCloseStatus)4004, "Sala removida", CancellationToken.None); }
            catch (WebSocketException) { }
            finally { client.Socket.Abort(); }
        }
    }

    private Ticket? ConsumeTicket(string token, Guid channelId)
    {
        if (!_tickets.TryRemove(token, out var ticket) || ticket.ChannelId != channelId || ticket.ExpiresAt <= DateTimeOffset.UtcNow)
            return null;
        return ticket;
    }

    public async Task AcceptAsync(Guid channelId, string token, HttpContext context)
    {
        var ticket = ConsumeTicket(token, channelId);
        if (ticket is null)
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }

        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        await RunAsync(channelId, ticket, socket, context.RequestAborted);
    }

    private async Task RunAsync(Guid channelId, Ticket ticket, WebSocket socket, CancellationToken cancellationToken)
    {
        var room = _rooms.GetOrAdd(channelId, _ => new ConcurrentDictionary<Guid, Client>());
        var current = new Client(ticket.SessionId, ticket.UserId, ticket.DisplayName, ticket.AvatarUrl, ticket.AccentColor, socket);
        var peers = room.Values.Where(client => client.Socket.State == WebSocketState.Open).ToArray();
        room[ticket.SessionId] = current;

        await SendAsync(current, new
        {
            type = "signal_ready",
            sessionId = ticket.SessionId,
            peers = peers.Select(peer =>
            {
                var presence = peer.Snapshot(channelId);
                return new
                {
                    sessionId = peer.SessionId,
                    userId = peer.UserId,
                    displayName = peer.DisplayName,
                    level = presence.Level,
                    muted = presence.Muted,
                    outputMuted = presence.OutputMuted,
                    avatarUrl = presence.AvatarUrl,
                    accentColor = presence.AccentColor,
                    joinedAt = presence.JoinedAt,
                    lastSeen = presence.LastSeen
                };
            })
        }, cancellationToken);

        foreach (var peer in peers)
        {
            var presence = current.Snapshot(channelId);
            await TrySendAsync(peer, new
            {
                type = "peer_joined",
                sessionId = ticket.SessionId,
                userId = ticket.UserId,
                displayName = ticket.DisplayName,
                level = presence.Level,
                muted = presence.Muted,
                outputMuted = presence.OutputMuted,
                avatarUrl = presence.AvatarUrl,
                accentColor = presence.AccentColor,
                joinedAt = presence.JoinedAt,
                lastSeen = presence.LastSeen
            }, cancellationToken);
        }

        var buffer = new byte[16 * 1024];
        try
        {
            while (socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
            {
                using var payload = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await socket.ReceiveAsync(buffer, cancellationToken);
                    if (result.MessageType == WebSocketMessageType.Close) return;
                    if (result.MessageType != WebSocketMessageType.Text) break;
                    await payload.WriteAsync(buffer.AsMemory(0, result.Count), cancellationToken);
                } while (!result.EndOfMessage);

                if (result.MessageType != WebSocketMessageType.Text || payload.Length > 256_000) continue;
                await RouteSignalAsync(channelId, room, current, Encoding.UTF8.GetString(payload.ToArray()), cancellationToken);
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException error) { logger.LogInformation(error, "WebSocket WebRTC encerrado para {UserId}", ticket.UserId); }
        catch (JsonException error) { logger.LogInformation(error, "Sinalização WebRTC inválida de {UserId}", ticket.UserId); }
        finally
        {
            room.TryRemove(ticket.SessionId, out _);
            foreach (var peer in room.Values.Where(client => client.Socket.State == WebSocketState.Open))
                await TrySendAsync(peer, new { type = "peer_left", sessionId = ticket.SessionId, userId = ticket.UserId }, CancellationToken.None);
            if (room.IsEmpty) _rooms.TryRemove(channelId, out _);
            current.SendLock.Dispose();
        }
    }

    private static async Task RouteSignalAsync(Guid channelId, ConcurrentDictionary<Guid, Client> room, Client sender, string raw, CancellationToken cancellationToken)
    {
        using var document = JsonDocument.Parse(raw);
        var root = document.RootElement;
        var type = root.TryGetProperty("type", out var typeElement) ? typeElement.GetString() : null;
        if (type == "presence_update")
        {
            var level = root.TryGetProperty("level", out var levelElement) && levelElement.TryGetInt32(out var value) ? value : 0;
            var muted = root.TryGetProperty("muted", out var mutedElement) && mutedElement.ValueKind is JsonValueKind.True or JsonValueKind.False && mutedElement.GetBoolean();
            var outputMuted = root.TryGetProperty("outputMuted", out var outputMutedElement) && outputMutedElement.ValueKind is JsonValueKind.True or JsonValueKind.False && outputMutedElement.GetBoolean();
            var screenSharing = root.TryGetProperty("screenSharing", out var screenSharingElement) && screenSharingElement.ValueKind is JsonValueKind.True or JsonValueKind.False && screenSharingElement.GetBoolean();
            var syncSession = root.TryGetProperty("syncSession", out var syncSessionElement) && syncSessionElement.ValueKind is JsonValueKind.True or JsonValueKind.False && syncSessionElement.GetBoolean();
            sender.UpdatePresence(level, muted, outputMuted, screenSharing, syncSession);
            var presence = sender.Snapshot(channelId);
            var update = new
            {
                type = "presence_state",
                sessionId = sender.SessionId,
                userId = sender.UserId,
                displayName = sender.DisplayName,
                level = presence.Level,
                muted = presence.Muted,
                outputMuted = presence.OutputMuted,
                screenSharing = presence.ScreenSharing,
                syncSession = presence.SyncSession,
                avatarUrl = presence.AvatarUrl,
                accentColor = presence.AccentColor,
                joinedAt = presence.JoinedAt,
                lastSeen = presence.LastSeen
            };
            await Task.WhenAll(room.Values
                .Where(client => client.SessionId != sender.SessionId && client.Socket.State == WebSocketState.Open)
                .Select(client => TrySendAsync(client, update, cancellationToken)));
            return;
        }
        if (type == "media_stop")
        {
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : null;
            var streamId = root.TryGetProperty("streamId", out var streamElement) ? streamElement.GetString() : null;
            if (kind is not ("screen" or "camera") || string.IsNullOrWhiteSpace(streamId) || streamId.Length > 180) return;
            var update = new
            {
                type = "media_stop",
                senderSessionId = sender.SessionId,
                kind,
                streamId
            };
            await Task.WhenAll(room.Values
                .Where(client => client.SessionId != sender.SessionId && client.Socket.State == WebSocketState.Open)
                .Select(client => TrySendAsync(client, update, cancellationToken)));
            return;
        }
        if (type == "sfu_media_state")
        {
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : null;
            var streamId = root.TryGetProperty("streamId", out var streamElement) ? streamElement.GetString() : null;
            var active = root.TryGetProperty("active", out var activeElement) &&
                activeElement.ValueKind is JsonValueKind.True or JsonValueKind.False && activeElement.GetBoolean();
            if (kind != "screen" || string.IsNullOrWhiteSpace(streamId) || streamId.Length > 180) return;

            JsonElement? tracks = null;
            string? sfuSessionId = null;
            if (active)
            {
                sfuSessionId = root.TryGetProperty("sfuSessionId", out var sessionElement) ? sessionElement.GetString() : null;
                if (string.IsNullOrWhiteSpace(sfuSessionId) || sfuSessionId.Length > 180 ||
                    !root.TryGetProperty("sfuTracks", out var tracksElement) || tracksElement.ValueKind != JsonValueKind.Array ||
                    tracksElement.GetArrayLength() is < 1 or > 4)
                    return;

                foreach (var track in tracksElement.EnumerateArray())
                {
                    var trackSessionId = track.TryGetProperty("sessionId", out var trackSession) ? trackSession.GetString() : null;
                    var trackName = track.TryGetProperty("trackName", out var trackNameElement) ? trackNameElement.GetString() : null;
                    var trackKind = track.TryGetProperty("kind", out var trackKindElement) ? trackKindElement.GetString() : null;
                    if (trackSessionId != sfuSessionId || string.IsNullOrWhiteSpace(trackName) || trackName.Length > 160 ||
                        trackKind is not ("audio" or "video"))
                        return;
                }
                tracks = tracksElement.Clone();
            }

            var update = new
            {
                type = "sfu_media_state",
                senderSessionId = sender.SessionId,
                senderUserId = sender.UserId,
                displayName = sender.DisplayName,
                kind,
                active,
                streamId,
                sfuSessionId,
                sfuTracks = tracks
            };
            await Task.WhenAll(room.Values
                .Where(client => client.SessionId != sender.SessionId && client.Socket.State == WebSocketState.Open)
                .Select(client => TrySendAsync(client, update, cancellationToken)));
            return;
        }
        if (type is not ("offer" or "answer" or "ice_candidate")) return;
        if (!root.TryGetProperty("targetSessionId", out var targetElement) || !targetElement.TryGetGuid(out var targetSessionId)) return;
        if (!room.TryGetValue(targetSessionId, out var target) || target.Socket.State != WebSocketState.Open) return;

        object forwarded;
        if (type == "ice_candidate")
        {
            if (!root.TryGetProperty("candidate", out var candidate)) return;
            forwarded = new { type, senderSessionId = sender.SessionId, candidate = candidate.Clone() };
        }
        else
        {
            if (!root.TryGetProperty("description", out var description)) return;
            forwarded = new { type, senderSessionId = sender.SessionId, description = description.Clone() };
        }
        await SendAsync(target, forwarded, cancellationToken);
    }

    private static Task SendAsync(Client client, object message, CancellationToken cancellationToken) =>
        SendRawAsync(client, JsonSerializer.Serialize(message), cancellationToken);

    private static async Task TrySendAsync(Client client, object message, CancellationToken cancellationToken)
    {
        try { await SendAsync(client, message, cancellationToken); }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
        catch (ObjectDisposedException) { }
    }

    private static async Task SendRawAsync(Client client, string message, CancellationToken cancellationToken)
    {
        await client.SendLock.WaitAsync(cancellationToken);
        try
        {
            if (client.Socket.State == WebSocketState.Open)
                await client.Socket.SendAsync(Encoding.UTF8.GetBytes(message), WebSocketMessageType.Text, true, cancellationToken);
        }
        finally { client.SendLock.Release(); }
    }
}

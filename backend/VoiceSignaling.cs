using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Circulo.Api;

public sealed class VoiceSignalingRegistry(ILogger<VoiceSignalingRegistry> logger)
{
    public sealed record SignalingTicket(string Token, Guid SessionId);
    private sealed record Ticket(Guid ChannelId, Guid SessionId, Guid UserId, string DisplayName, DateTimeOffset ExpiresAt);
    private sealed record Client(Guid SessionId, Guid UserId, string DisplayName, WebSocket Socket, SemaphoreSlim SendLock);

    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<Guid, Client>> _rooms = new();
    private readonly ConcurrentDictionary<string, Ticket> _tickets = new();

    public SignalingTicket CreateTicket(Guid channelId, AppUser user)
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var expired in _tickets.Where(entry => entry.Value.ExpiresAt <= now).Select(entry => entry.Key))
            _tickets.TryRemove(expired, out _);

        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var sessionId = Guid.NewGuid();
        _tickets[token] = new Ticket(channelId, sessionId, user.Id, user.DisplayName, now.AddSeconds(45));
        return new SignalingTicket(token, sessionId);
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
        var current = new Client(ticket.SessionId, ticket.UserId, ticket.DisplayName, socket, new SemaphoreSlim(1, 1));
        var peers = room.Values.Where(client => client.Socket.State == WebSocketState.Open).ToArray();
        room[ticket.SessionId] = current;

        await SendAsync(current, new
        {
            type = "signal_ready",
            sessionId = ticket.SessionId,
            peers = peers.Select(peer => new { sessionId = peer.SessionId, userId = peer.UserId, displayName = peer.DisplayName })
        }, cancellationToken);

        foreach (var peer in peers)
            await SendAsync(peer, new { type = "peer_joined", sessionId = ticket.SessionId, userId = ticket.UserId, displayName = ticket.DisplayName }, cancellationToken);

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
                await RouteSignalAsync(room, current, Encoding.UTF8.GetString(payload.ToArray()), cancellationToken);
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException error) { logger.LogInformation(error, "WebSocket WebRTC encerrado para {UserId}", ticket.UserId); }
        catch (JsonException error) { logger.LogInformation(error, "Sinalização WebRTC inválida de {UserId}", ticket.UserId); }
        finally
        {
            room.TryRemove(ticket.SessionId, out _);
            foreach (var peer in room.Values.Where(client => client.Socket.State == WebSocketState.Open))
                await SendAsync(peer, new { type = "peer_left", sessionId = ticket.SessionId }, CancellationToken.None);
            if (room.IsEmpty) _rooms.TryRemove(channelId, out _);
            current.SendLock.Dispose();
        }
    }

    private static async Task RouteSignalAsync(ConcurrentDictionary<Guid, Client> room, Client sender, string raw, CancellationToken cancellationToken)
    {
        using var document = JsonDocument.Parse(raw);
        var root = document.RootElement;
        var type = root.TryGetProperty("type", out var typeElement) ? typeElement.GetString() : null;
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

using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Circulo.Api;

public sealed class VoiceSignalingRegistry(ILogger<VoiceSignalingRegistry> logger)
{
    private sealed record Client(Guid UserId, WebSocket Socket, SemaphoreSlim SendLock);
    private sealed record Ticket(Guid ChannelId, Guid UserId, DateTimeOffset ExpiresAt);
    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<Guid, Client>> _rooms = new();
    private readonly ConcurrentDictionary<string, Ticket> _tickets = new();

    public string CreateTicket(Guid channelId, Guid userId)
    {
        foreach (var expired in _tickets.Where(entry => entry.Value.ExpiresAt < DateTimeOffset.UtcNow).Select(entry => entry.Key))
            _tickets.TryRemove(expired, out _);
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        _tickets[token] = new Ticket(channelId, userId, DateTimeOffset.UtcNow.AddSeconds(45));
        return token;
    }

    public Guid? ConsumeTicket(string token, Guid channelId)
    {
        if (!_tickets.TryRemove(token, out var ticket) || ticket.ChannelId != channelId || ticket.ExpiresAt < DateTimeOffset.UtcNow) return null;
        return ticket.UserId;
    }

    public async Task RunAsync(Guid channelId, Guid userId, WebSocket socket, CancellationToken cancellationToken)
    {
        var room = _rooms.GetOrAdd(channelId, _ => new());
        var connectionId = Guid.NewGuid();
        var peers = room.Values.Where(client => client.Socket.State == WebSocketState.Open).ToArray();
        if (peers.Length >= 1)
        {
            await SendAsync(new Client(userId, socket, new SemaphoreSlim(1, 1)), new { type = "room_full" }, cancellationToken);
            await socket.CloseAsync(WebSocketCloseStatus.PolicyViolation, "Esta versão conecta duas pessoas por sala.", cancellationToken);
            return;
        }

        var current = new Client(userId, socket, new SemaphoreSlim(1, 1));
        room[connectionId] = current;
        await SendAsync(current, new { type = "signal_ready" }, cancellationToken);
        foreach (var peer in peers) await SendAsync(peer, new { type = "peer_ready" }, cancellationToken);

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

                var raw = Encoding.UTF8.GetString(payload.ToArray());
                using var document = JsonDocument.Parse(raw);
                var type = document.RootElement.TryGetProperty("type", out var typeElement) ? typeElement.GetString() : null;
                if (type is not ("offer" or "answer")) continue;
                foreach (var peer in room.Where(entry => entry.Key != connectionId && entry.Value.Socket.State == WebSocketState.Open).Select(entry => entry.Value))
                    await SendRawAsync(peer, raw, cancellationToken);
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException error) { logger.LogInformation(error, "Sinalização P2P encerrada para {UserId}", userId); }
        finally
        {
            room.TryRemove(connectionId, out _);
            foreach (var peer in room.Values.Where(client => client.Socket.State == WebSocketState.Open))
                await SendAsync(peer, new { type = "peer_left" }, CancellationToken.None);
            if (room.IsEmpty) _rooms.TryRemove(channelId, out _);
            current.SendLock.Dispose();
        }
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

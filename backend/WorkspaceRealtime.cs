using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Circulo.Api;

// Hub de SESSÃO DE USUÁRIO (uma conexão por aba/dispositivo logado, não por
// sala) — substitui o polling REST periódico que existia em
// app/workspace-client.tsx (chamada privada, amizades/DMs, membros de
// servidor, menções e presença de voz global) por eventos empurrados pelo
// servidor. Segue o mesmo padrão de ticket de curta duração já usado por
// VoiceSignalingRegistry (POST autenticado → token opaco de uso único → GET
// de upgrade), mas deliberadamente SEM vaga "adormecida"/retomada: ao
// contrário da malha de voz, uma queda deste socket não tem nenhum efeito
// colateral visível a outros usuários (não existe par remoto assistindo esta
// conexão), então não há nada a preservar além dos próprios dados — o
// cliente só reabre com um ticket novo e resincroniza cada fatia por REST
// (ver resyncAll em workspace-client.tsx). O keep-alive nativo do WebSocket
// (ping/pong do protocolo, `UseWebSockets(KeepAliveInterval=20s)` em
// Program.cs) já garante detecção de queda sem mensagens de aplicação
// repetidas — nenhum heartbeat de aplicação é implementado aqui de propósito.
//
// Nunca guarda nem transporta mídia — só notificações efêmeras "algo mudou,
// refaça o GET" (ou, no caso da presença de voz global, o próprio dado, já
// que o registry de voz que a origina já o mantém em memória).
public sealed class WorkspaceRealtimeRegistry
{
    private const int TicketTtlSeconds = 45;

    private sealed record TicketRecord(Guid UserId, DateTimeOffset ExpiresAt);
    private readonly ConcurrentDictionary<string, TicketRecord> _tickets = new();

    private sealed class Connection(WebSocket socket)
    {
        public WebSocket Socket { get; } = socket;
        public SemaphoreSlim SendLock { get; } = new(1, 1);
    }

    // Todas as conexões vivas de um usuário (uma por aba/dispositivo) —
    // eventos são entregues a TODAS elas, nunca só à mais recente.
    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<Guid, Connection>> _connectionsByUser = new();

    public string CreateTicket(Guid userId)
    {
        PruneExpiredTickets();
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        _tickets[token] = new TicketRecord(userId, DateTimeOffset.UtcNow.AddSeconds(TicketTtlSeconds));
        return token;
    }

    private void PruneExpiredTickets()
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var pair in _tickets)
            if (pair.Value.ExpiresAt <= now) _tickets.TryRemove(pair.Key, out _);
    }

    public async Task AcceptAsync(string token, HttpContext context)
    {
        if (!_tickets.TryRemove(token, out var ticket) || ticket.ExpiresAt <= DateTimeOffset.UtcNow)
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }
        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        await RunAsync(ticket.UserId, socket, context.RequestAborted);
    }

    private async Task RunAsync(Guid userId, WebSocket socket, CancellationToken cancellationToken)
    {
        var connectionId = Guid.NewGuid();
        var connection = new Connection(socket);
        var bucket = _connectionsByUser.GetOrAdd(userId, _ => new());
        bucket[connectionId] = connection;
        try
        {
            var buffer = new byte[4 * 1024];
            while (socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
            {
                using var payloadStream = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await socket.ReceiveAsync(buffer, cancellationToken);
                    if (result.MessageType == WebSocketMessageType.Close) return;
                    if (result.MessageType != WebSocketMessageType.Text) break;
                    await payloadStream.WriteAsync(buffer.AsMemory(0, result.Count), cancellationToken);
                } while (!result.EndOfMessage);
                // Canal deliberadamente unidirecional servidor→cliente — nenhuma
                // mensagem de aplicação é esperada do cliente, então qualquer
                // texto recebido é só descartado (só existimos para drenar o
                // socket e detectar o fechamento).
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
        finally
        {
            bucket.TryRemove(connectionId, out _);
            if (bucket.IsEmpty) _connectionsByUser.TryRemove(userId, out _);
            connection.SendLock.Dispose();
        }
    }

    public Task PushToUserAsync(Guid userId, string type, object? payload = null) =>
        _connectionsByUser.TryGetValue(userId, out var bucket)
            ? Task.WhenAll(bucket.Values.Select(connection => TrySendAsync(connection, BuildMessage(type, payload))))
            : Task.CompletedTask;

    public Task PushToUsersAsync(IEnumerable<Guid> userIds, string type, object? payload = null) =>
        Task.WhenAll(userIds.Distinct().Select(userId => PushToUserAsync(userId, type, payload)));

    private static object BuildMessage(string type, object? payload) => payload is null ? new { type } : new { type, payload };

    private static async Task TrySendAsync(Connection connection, object message)
    {
        try
        {
            await connection.SendLock.WaitAsync();
            try { if (connection.Socket.State == WebSocketState.Open) await connection.Socket.SendAsync(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(message)), WebSocketMessageType.Text, true, CancellationToken.None); }
            finally { connection.SendLock.Release(); }
        }
        catch (WebSocketException) { }
        catch (ObjectDisposedException) { }
    }
}

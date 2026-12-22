using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

/// Persistência da chamada (2026-11-01): ninguém sai da sala em silêncio.
/// Lease perdido vira fechamento 4012 (o cliente entra de novo), exceção
/// transitória do backplane continua tolerada, retomada devolve a sessão à
/// sidebar (Updated), a numeração do roster carrega a época do processo e a
/// saída de uma aba só remove a própria sessão (RT-01).
public class VoiceSessionPersistenceTests
{
    private sealed class RecordingWebSocket : WebSocket
    {
        private readonly Channel<string> _incoming = Channel.CreateUnbounded<string>();
        private WebSocketState _state = WebSocketState.Open;
        private readonly List<string> _sent = [];
        public WebSocketCloseStatus? ClosedWith { get; private set; }
        public override WebSocketCloseStatus? CloseStatus => ClosedWith;
        public override string? CloseStatusDescription => null;
        public override WebSocketState State => _state;
        public override string? SubProtocol => null;
        public override void Abort() { _state = WebSocketState.Aborted; _incoming.Writer.TryComplete(new WebSocketException(WebSocketError.ConnectionClosedPrematurely)); }
        public override Task CloseAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) => CloseOutputAsync(closeStatus, statusDescription, cancellationToken);
        public override Task CloseOutputAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken)
        {
            ClosedWith = closeStatus;
            _state = WebSocketState.Closed;
            _incoming.Writer.TryComplete(new WebSocketException(WebSocketError.ConnectionClosedPrematurely));
            return Task.CompletedTask;
        }
        public override void Dispose() { }
        public override async Task<WebSocketReceiveResult> ReceiveAsync(ArraySegment<byte> buffer, CancellationToken cancellationToken)
        {
            string text;
            try { text = await _incoming.Reader.ReadAsync(cancellationToken); }
            catch (ChannelClosedException closed) when (closed.InnerException is WebSocketException original) { throw original; }
            var bytes = Encoding.UTF8.GetBytes(text);
            bytes.CopyTo(buffer.Array!, buffer.Offset);
            return new WebSocketReceiveResult(bytes.Length, WebSocketMessageType.Text, true);
        }
        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType messageType, bool endOfMessage, CancellationToken cancellationToken)
        {
            lock (_sent) _sent.Add(Encoding.UTF8.GetString(buffer.Array!, buffer.Offset, buffer.Count));
            return Task.CompletedTask;
        }
        public string[] Sent { get { lock (_sent) return [.. _sent]; } }
        public void Enqueue(string json) => _incoming.Writer.TryWrite(json);
        public string? SessionId => Sent.Select(message => JsonDocument.Parse(message).RootElement)
            .Where(root => root.GetProperty("type").GetString() == "signal_ready")
            .Select(root => root.GetProperty("sessionId").GetString()).FirstOrDefault();
    }

    /// Backplane real com uma falha transitória ligável na renovação do lease
    /// (Redis oscilando) — o resto delega para a implementação em memória.
    private sealed class FlakyBackplane(InMemoryVoiceRealtimeBackplane inner) : IVoiceRealtimeBackplane
    {
        public volatile bool ThrowOnRenew;
        public bool IsHealthy => inner.IsHealthy;
        public bool IsRequired => inner.IsRequired;
        public Task PublishEventAsync(BackplaneEnvelope envelope, CancellationToken cancellationToken) => inner.PublishEventAsync(envelope, cancellationToken);
        public IDisposable SubscribeEvents(Func<BackplaneEnvelope, Task> onEvent) => inner.SubscribeEvents(onEvent);
        public Task RegisterSessionAsync(VoiceSessionRecord record, TimeSpan ttl, CancellationToken cancellationToken) => inner.RegisterSessionAsync(record, ttl, cancellationToken);
        public Task<bool> RenewSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl, CancellationToken cancellationToken) =>
            ThrowOnRenew ? throw new InvalidOperationException("Redis indisponível (simulado)") : inner.RenewSessionAsync(roomId, sessionId, expectedInstanceId, expectedGeneration, ttl, cancellationToken);
        public Task<bool> UpdateSessionPresenceAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, bool muted, bool outputMuted, bool screenSharing, bool syncSession, bool syncSessionConductor, TimeSpan ttl, CancellationToken cancellationToken) =>
            inner.UpdateSessionPresenceAsync(roomId, sessionId, expectedInstanceId, expectedGeneration, muted, outputMuted, screenSharing, syncSession, syncSessionConductor, ttl, cancellationToken);
        public Task<bool> UpdateSessionIdentityAsync(Guid roomId, Guid sessionId, string expectedInstanceId, string displayName, string? avatarUrl, string accentColor, CancellationToken cancellationToken) =>
            inner.UpdateSessionIdentityAsync(roomId, sessionId, expectedInstanceId, displayName, avatarUrl, accentColor, cancellationToken);
        public Task<VoiceSessionRecord?> MarkSessionLingeringAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl, CancellationToken cancellationToken) => inner.MarkSessionLingeringAsync(roomId, sessionId, expectedInstanceId, expectedGeneration, ttl, cancellationToken);
        public Task<bool> SetSessionMediaAnnouncementAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string kind, VoiceMediaAnnouncement? announcement, string? clearOnlyStreamId, TimeSpan ttl, CancellationToken cancellationToken) =>
            inner.SetSessionMediaAnnouncementAsync(roomId, sessionId, expectedInstanceId, expectedGeneration, kind, announcement, clearOnlyStreamId, ttl, cancellationToken);
        public Task<bool> TryRemoveSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, CancellationToken cancellationToken) => inner.TryRemoveSessionAsync(roomId, sessionId, expectedInstanceId, expectedGeneration, cancellationToken);
        public Task<VoiceSessionRecord?> GetSessionAsync(Guid roomId, Guid sessionId, CancellationToken cancellationToken) => inner.GetSessionAsync(roomId, sessionId, cancellationToken);
        public Task<IReadOnlyList<VoiceSessionRecord>> GetRoomSessionsAsync(Guid roomId, CancellationToken cancellationToken) => inner.GetRoomSessionsAsync(roomId, cancellationToken);
        public Task<VoiceSessionRecord?> TryTransferSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string newInstanceId, TimeSpan ttl, CancellationToken cancellationToken) => inner.TryTransferSessionAsync(roomId, sessionId, expectedInstanceId, expectedGeneration, newInstanceId, ttl, cancellationToken);
        public Task StoreTicketAsync(string token, VoiceTicketRecord ticket, TimeSpan ttl, CancellationToken cancellationToken) => inner.StoreTicketAsync(token, ticket, ttl, cancellationToken);
        public Task<VoiceTicketRecord?> TryConsumeTicketAsync(string token, CancellationToken cancellationToken) => inner.TryConsumeTicketAsync(token, cancellationToken);
        public Task<VoiceSessionRecord?> TryClaimLingeringSessionAsync(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl, CancellationToken cancellationToken) => inner.TryClaimLingeringSessionAsync(roomId, sessionId, userId, ttl, cancellationToken);
        public Task<VoiceSessionRecord?> TryClaimSessionForReconnectAsync(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl, CancellationToken cancellationToken) => inner.TryClaimSessionForReconnectAsync(roomId, sessionId, userId, ttl, cancellationToken);
        public Task<SyncStateApplyOutcome> TryApplySyncStateAsync(Guid roomId, SyncStateWrite write, TimeSpan ttl, CancellationToken cancellationToken) => inner.TryApplySyncStateAsync(roomId, write, ttl, cancellationToken);
        public Task<SyncSnapshotRecord?> GetSyncSnapshotAsync(Guid roomId, CancellationToken cancellationToken) => inner.GetSyncSnapshotAsync(roomId, cancellationToken);
        public Task<bool> ClearSyncSnapshotIfConductorAsync(Guid roomId, Guid conductorSessionId, CancellationToken cancellationToken) => inner.ClearSyncSnapshotIfConductorAsync(roomId, conductorSessionId, cancellationToken);
        public Task ClearRoomSyncSnapshotAsync(Guid roomId, CancellationToken cancellationToken) => inner.ClearRoomSyncSnapshotAsync(roomId, cancellationToken);
        public Task<long> NextRoomGenerationAsync(Guid roomId, CancellationToken cancellationToken) => inner.NextRoomGenerationAsync(roomId, cancellationToken);
        public Task<long> CurrentRoomGenerationAsync(Guid roomId, CancellationToken cancellationToken) => inner.CurrentRoomGenerationAsync(roomId, cancellationToken);
        public Task AnnounceInstanceEventAsync(string instanceId, string eventKind, CancellationToken cancellationToken) => inner.AnnounceInstanceEventAsync(instanceId, eventKind, cancellationToken);
        public Task RegisterSfuSessionAsync(SfuSessionRecord record, TimeSpan ttl, CancellationToken cancellationToken) => inner.RegisterSfuSessionAsync(record, ttl, cancellationToken);
        public Task<SfuSessionRecord?> TouchSfuSessionAsync(string sessionId, Guid roomId, TimeSpan ttl, CancellationToken cancellationToken) => inner.TouchSfuSessionAsync(sessionId, roomId, ttl, cancellationToken);
        public Task RemoveSfuSessionAsync(string sessionId, CancellationToken cancellationToken) => inner.RemoveSfuSessionAsync(sessionId, cancellationToken);
        public Task AddSfuPublishedTracksAsync(string sessionId, IReadOnlyCollection<string> trackNames, TimeSpan ttl, CancellationToken cancellationToken) => inner.AddSfuPublishedTracksAsync(sessionId, trackNames, ttl, cancellationToken);
        public Task RemoveSfuPublishedTracksAsync(string sessionId, IReadOnlyCollection<string> trackNames, CancellationToken cancellationToken) => inner.RemoveSfuPublishedTracksAsync(sessionId, trackNames, cancellationToken);
    }

    private static AppUser Usuario(string nome = "Fulano") =>
        new(Guid.NewGuid(), nome, $"{nome.ToLowerInvariant()}@exemplo.com", "member", "approved", DateTimeOffset.UtcNow);

    private static async Task WaitUntilAsync(Func<bool> predicate, int timeoutMs = 3000)
    {
        var deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (!predicate() && DateTime.UtcNow < deadline) await Task.Delay(10);
        Assert.True(predicate(), "estado esperado não apareceu dentro do prazo");
    }

    private static bool HasMessage(RecordingWebSocket socket, string type, Func<JsonElement, bool>? where = null) =>
        socket.Sent.Select(message => JsonDocument.Parse(message).RootElement).Any(root => root.GetProperty("type").GetString() == type && (where?.Invoke(root) ?? true));

    [Fact]
    public async Task Registro_sumido_do_roster_fecha_com_4012_e_avisa_a_sala_com_peer_left()
    {
        // Determinístico: em vez de esperar um TTL vencer, apaga o registro como um Redis
        // reiniciado/limpo faria. O socket segue aberto; a próxima mensagem descobre a perda.
        var store = new VoiceBackplaneStore();
        var backplane = new InMemoryVoiceRealtimeBackplane(store);
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a");
        var roomId = Guid.NewGuid();
        var sleeper = Usuario("Dorminhoco");
        var watcher = Usuario("Atento");
        using var cts = new CancellationTokenSource();
        var sleeperSocket = new RecordingWebSocket();
        var watcherSocket = new RecordingWebSocket();
        var sleeperRun = registry.Test_RunSessionAsync(roomId, sleeper.Id, sleeper.DisplayName, sleeperSocket, cts.Token);
        var watcherRun = registry.Test_RunSessionAsync(roomId, watcher.Id, watcher.DisplayName, watcherSocket, cts.Token);
        await WaitUntilAsync(() => sleeperSocket.SessionId is not null && watcherSocket.SessionId is not null);

        var sleeperSessionId = Guid.Parse(sleeperSocket.SessionId!);
        var record = await backplane.GetSessionAsync(roomId, sleeperSessionId, CancellationToken.None);
        Assert.True(await backplane.TryRemoveSessionAsync(roomId, sleeperSessionId, record!.InstanceId, record.Generation, CancellationToken.None));
        sleeperSocket.Enqueue("""{"type":"heartbeat"}""");

        await WaitUntilAsync(() => sleeperSocket.ClosedWith == (WebSocketCloseStatus)VoiceSignalingRegistry.SessionLostCloseCode);
        await WaitUntilAsync(() => HasMessage(watcherSocket, "peer_left", root => root.GetProperty("sessionId").GetString() == sleeperSocket.SessionId));
        // Nada de heartbeat_ack fingindo que a sessão perdida ainda conta.
        Assert.False(HasMessage(sleeperSocket, "heartbeat_ack"));

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(sleeperRun, watcherRun), Task.Delay(1000));
    }

    // M1 (regressão do laço "sai e entra a cada minuto"): a WebView2 na bandeja estrangula os
    // timers e o cliente fica calado além do TTL. Com o socket aberto, o servidor renova o lease
    // sozinho — a sessão continua no roster e o próximo heartbeat atrasado NÃO vira 4012.
    [Fact]
    public async Task Socket_aberto_e_calado_alem_do_TTL_continua_no_roster_sem_4012()
    {
        var store = new VoiceBackplaneStore();
        var backplane = new InMemoryVoiceRealtimeBackplane(store);
        // Renovação a cada TTL/3; calado por 3× o TTL, sem o servidor renovar o lease já teria vencido.
        // TTL de 1,5 s (renova a cada 0,5 s): a renovação teria de atrasar mais de 1 s para o teste
        // falhar. Com 600 ms bastava um atraso de 400 ms, e o runner do GitHub falhou assim (da202fe).
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a") { SessionLeaseTtlOverrideForTests = TimeSpan.FromMilliseconds(1500) };
        var roomId = Guid.NewGuid();
        var user = Usuario("Bandeja");
        using var cts = new CancellationTokenSource();
        var socket = new RecordingWebSocket();
        var run = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, cts.Token);
        await WaitUntilAsync(() => socket.SessionId is not null);
        var sessionId = Guid.Parse(socket.SessionId!);

        await Task.Delay(4500);
        var record = await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None);
        Assert.NotNull(record);
        Assert.Equal("active", record!.State);

        socket.Enqueue("""{"type":"heartbeat"}""");
        await WaitUntilAsync(() => HasMessage(socket, "heartbeat_ack", root => root.GetProperty("rosterActive").GetBoolean()));
        Assert.Null(socket.ClosedWith);

        cts.Cancel();
        await Task.WhenAny(run, Task.Delay(1000));
    }

    [Fact]
    public async Task Excecao_transitoria_do_backplane_nao_fecha_o_socket_e_avisa_presenca_nao_confirmada()
    {
        var backplane = new FlakyBackplane(new InMemoryVoiceRealtimeBackplane());
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a");
        var roomId = Guid.NewGuid();
        var user = Usuario();
        using var cts = new CancellationTokenSource();
        var socket = new RecordingWebSocket();
        var run = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, cts.Token);
        await WaitUntilAsync(() => socket.SessionId is not null);

        socket.Enqueue("""{"type":"heartbeat"}""");
        await WaitUntilAsync(() => HasMessage(socket, "heartbeat_ack", root => root.GetProperty("rosterActive").GetBoolean()));

        backplane.ThrowOnRenew = true;
        socket.Enqueue("""{"type":"heartbeat"}""");
        await WaitUntilAsync(() => HasMessage(socket, "heartbeat_ack", root => !root.GetProperty("rosterActive").GetBoolean()));
        Assert.Null(socket.ClosedWith);
        Assert.Equal(WebSocketState.Open, socket.State);

        cts.Cancel();
        await Task.WhenAny(run, Task.Delay(1000));
    }

    [Fact]
    public async Task Retomada_bem_sucedida_devolve_a_sessao_ao_hub_com_Updated()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var user = Usuario();
        var changes = new List<VoiceRosterChange>();
        registry.RosterChanged += change => { lock (changes) changes.Add(change); };

        using (var dropped = new RecordingWebSocket())
        {
            var first = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, dropped, CancellationToken.None);
            await WaitUntilAsync(() => dropped.SessionId is not null);
            dropped.Abort(); // queda sem fechamento limpo: a vaga fica em linger
            await Task.WhenAny(first, Task.Delay(1000));
        }
        var sessionId = Guid.Parse(changes.Single().Presence.SessionId.ToString());
        var ticket = await registry.CreateTicketAsync(roomId, user, sessionId, CancellationToken.None);
        Assert.Equal(sessionId, ticket.SessionId);

        using var cts = new CancellationTokenSource();
        var resumed = new RecordingWebSocket();
        var run = registry.Test_ResumeSessionAsync(roomId, sessionId, user.Id, user.DisplayName, resumed, cts.Token);
        await WaitUntilAsync(() => { lock (changes) return changes.Any(change => change.Kind == VoiceRosterChangeKind.Updated && change.Presence.SessionId == sessionId); });
        lock (changes) Assert.DoesNotContain(changes, change => change.Kind == VoiceRosterChangeKind.Left);

        cts.Cancel();
        await Task.WhenAny(run, Task.Delay(1000));
    }

    [Fact]
    public async Task Eventos_do_roster_carregam_a_epoca_do_processo_que_reinicia_a_numeracao()
    {
        var before = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var after = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance); // o mesmo backend depois de um deploy
        Assert.NotEqual(before.RosterEpoch, after.RosterEpoch);

        var roomId = Guid.NewGuid();
        var user = Usuario();
        var changes = new List<VoiceRosterChange>();
        after.RosterChanged += change => { lock (changes) changes.Add(change); };
        using var cts = new CancellationTokenSource();
        var socket = new RecordingWebSocket();
        var run = after.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, cts.Token);
        await WaitUntilAsync(() => { lock (changes) return changes.Count == 1; });

        var joined = changes.Single();
        Assert.Equal(1, joined.Revision); // a numeração recomeça…
        Assert.Equal(after.RosterEpoch, joined.Epoch); // …mas numa época nova, que o cliente não compara com a antiga

        cts.Cancel();
        await Task.WhenAny(run, Task.Delay(1000));
    }

    [Fact]
    public async Task Saida_de_uma_aba_marca_so_a_propria_sessao()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var user = Usuario();
        using var cts = new CancellationTokenSource();
        var tabA = new RecordingWebSocket();
        var tabB = new RecordingWebSocket();
        var runA = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, tabA, cts.Token);
        var runB = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, tabB, cts.Token);
        await WaitUntilAsync(() => tabA.SessionId is not null && tabB.SessionId is not null);

        var stillHasAnother = await registry.MarkSessionLeftAsync(user.Id, Guid.Parse(tabA.SessionId!));

        Assert.True(stillHasAnother);
        var remaining = Assert.Single(registry.ListPresence());
        Assert.Equal(Guid.Parse(tabB.SessionId!), remaining.SessionId);

        Assert.False(await registry.MarkSessionLeftAsync(user.Id, Guid.Parse(tabB.SessionId!)));
        Assert.Empty(registry.ListPresence());

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(runA, runB), Task.Delay(1000));
    }

    [Fact]
    public async Task Pedido_de_republicacao_SFU_vai_so_para_quem_transmite()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        using var cts = new CancellationTokenSource();
        var publisher = new RecordingWebSocket();
        var viewer = new RecordingWebSocket();
        var bystander = new RecordingWebSocket();
        var runs = new[]
        {
            registry.Test_RunSessionAsync(roomId, Guid.NewGuid(), "Transmite", publisher, cts.Token),
            registry.Test_RunSessionAsync(roomId, Guid.NewGuid(), "Assiste", viewer, cts.Token),
            registry.Test_RunSessionAsync(roomId, Guid.NewGuid(), "Passa", bystander, cts.Token),
        };
        await WaitUntilAsync(() => publisher.SessionId is not null && viewer.SessionId is not null && bystander.SessionId is not null);

        viewer.Enqueue($$"""{"type":"sfu_republish_request","targetSessionId":"{{publisher.SessionId}}","streamId":"stream-1","sfuSessionId":"cf-1"}""");

        await WaitUntilAsync(() => HasMessage(publisher, "sfu_republish_request", root => root.GetProperty("senderSessionId").GetString() == viewer.SessionId && root.GetProperty("streamId").GetString() == "stream-1"));
        await Task.Delay(50);
        Assert.False(HasMessage(bystander, "sfu_republish_request"));

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(runs), Task.Delay(1000));
    }
}

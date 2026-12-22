using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

// Cronômetro da CHAMADA (callStartedAt), não de quem está conectado: começa
// quando a sala passa de 0 para 1, não zera quando alguém sai e outro
// continua, só quando a sala esvazia — igual para todo mundo que olha.
public class VoiceCallTimerTests
{
    private sealed class ScriptedWebSocket : WebSocket
    {
        private readonly Channel<string?> _incoming = Channel.CreateUnbounded<string?>();
        private WebSocketState _state = WebSocketState.Open;
        public List<string> SentMessages { get; } = [];
        public override WebSocketCloseStatus? CloseStatus => null;
        public override string? CloseStatusDescription => null;
        public override WebSocketState State => _state;
        public override string? SubProtocol => null;
        public override void Abort() { _state = WebSocketState.Aborted; _incoming.Writer.TryComplete(new WebSocketException(WebSocketError.ConnectionClosedPrematurely)); }
        public override Task CloseAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) { _state = WebSocketState.Closed; return Task.CompletedTask; }
        public override Task CloseOutputAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) { _state = WebSocketState.Closed; return Task.CompletedTask; }
        public override void Dispose() { }
        public override async Task<WebSocketReceiveResult> ReceiveAsync(ArraySegment<byte> buffer, CancellationToken cancellationToken)
        {
            var text = await _incoming.Reader.ReadAsync(cancellationToken);
            if (text is null)
            {
                _state = WebSocketState.CloseReceived;
                return new WebSocketReceiveResult(0, WebSocketMessageType.Close, true, WebSocketCloseStatus.NormalClosure, "saiu");
            }
            var bytes = Encoding.UTF8.GetBytes(text);
            bytes.CopyTo(buffer.Array!, buffer.Offset);
            return new WebSocketReceiveResult(bytes.Length, WebSocketMessageType.Text, true);
        }
        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType messageType, bool endOfMessage, CancellationToken cancellationToken)
        {
            lock (SentMessages) SentMessages.Add(Encoding.UTF8.GetString(buffer.Array!, buffer.Offset, buffer.Count));
            return Task.CompletedTask;
        }
        /// Saída limpa (fechamento normal) — remoção definitiva, sem linger.
        public void Leave() => _incoming.Writer.TryWrite(null);
    }

    private static AppUser Usuario(string nome) =>
        new(Guid.NewGuid(), nome, $"{nome.ToLowerInvariant()}@exemplo.com", "member", "approved", DateTimeOffset.UtcNow);

    private static async Task WaitUntilAsync(Func<bool> predicate, int timeoutMs = 2000)
    {
        var deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (!predicate() && DateTime.UtcNow < deadline) await Task.Delay(10);
        Assert.True(predicate(), "estado esperado não apareceu dentro do prazo");
    }

    private static VoicePresence PresencaDe(VoiceSignalingRegistry registry, Guid userId) => registry.ListPresence().Single(member => member.UserId == userId);

    [Fact]
    public async Task Cronometro_nao_zera_quando_quem_abriu_a_chamada_sai_e_outro_continua()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var ana = Usuario("Ana");
        var bia = Usuario("Bia");
        var socketAna = new ScriptedWebSocket();
        var socketBia = new ScriptedWebSocket();
        using var cts = new CancellationTokenSource();

        var runAna = registry.Test_RunSessionAsync(roomId, ana.Id, ana.DisplayName, socketAna, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == ana.Id));
        var inicio = PresencaDe(registry, ana.Id).CallStartedAt;
        Assert.NotNull(inicio);
        Assert.Equal(PresencaDe(registry, ana.Id).JoinedAt, inicio);

        await Task.Delay(40);
        var runBia = registry.Test_RunSessionAsync(roomId, bia.Id, bia.DisplayName, socketBia, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == bia.Id));
        Assert.Equal(inicio, PresencaDe(registry, bia.Id).CallStartedAt);
        Assert.True(PresencaDe(registry, bia.Id).JoinedAt > inicio);

        socketAna.Leave();
        await Task.WhenAny(runAna, Task.Delay(1000));
        await WaitUntilAsync(() => registry.ListPresence().All(member => member.UserId != ana.Id));
        Assert.Equal(inicio, PresencaDe(registry, bia.Id).CallStartedAt);

        cts.Cancel();
        await Task.WhenAny(runBia, Task.Delay(1000));
    }

    [Fact]
    public async Task Cronometro_zera_quando_a_sala_esvazia_e_uma_chamada_nova_comeca()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var ana = Usuario("Ana");
        var bia = Usuario("Bia");
        using var cts = new CancellationTokenSource();

        var socketAna = new ScriptedWebSocket();
        var runAna = registry.Test_RunSessionAsync(roomId, ana.Id, ana.DisplayName, socketAna, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == ana.Id));
        var primeiraChamada = PresencaDe(registry, ana.Id).CallStartedAt;
        socketAna.Leave();
        await Task.WhenAny(runAna, Task.Delay(1000));

        await Task.Delay(40);
        var socketBia = new ScriptedWebSocket();
        var runBia = registry.Test_RunSessionAsync(roomId, bia.Id, bia.DisplayName, socketBia, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == bia.Id));
        var segunda = PresencaDe(registry, bia.Id);
        Assert.True(segunda.CallStartedAt > primeiraChamada);
        Assert.Equal(segunda.JoinedAt, segunda.CallStartedAt);

        cts.Cancel();
        await Task.WhenAny(runBia, Task.Delay(1000));
    }

    [Fact]
    public async Task Cronometro_zera_quando_so_resta_a_vaga_em_linger_de_quem_fechou_o_app()
    {
        // Ana está sozinha, fecha o app (queda, não saída limpa — a vaga fica
        // em linger) e entra de novo como sessão nova: chamada nova, não herda
        // o tempo da própria sessão-fantasma.
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance) { LingerGraceOverrideForTests = TimeSpan.FromMinutes(5) };
        var roomId = Guid.NewGuid();
        var ana = Usuario("Ana");
        using var cts = new CancellationTokenSource();

        var socketAntigo = new ScriptedWebSocket();
        var runAntigo = registry.Test_RunSessionAsync(roomId, ana.Id, ana.DisplayName, socketAntigo, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == ana.Id));
        var primeiraChamada = PresencaDe(registry, ana.Id).CallStartedAt;
        socketAntigo.Abort();
        await Task.WhenAny(runAntigo, Task.Delay(1000));
        await WaitUntilAsync(() => !registry.ListPresence().Any(member => member.UserId == ana.Id));

        await Task.Delay(40);
        var socketNovo = new ScriptedWebSocket();
        var runNovo = registry.Test_RunSessionAsync(roomId, ana.Id, ana.DisplayName, socketNovo, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == ana.Id));
        var nova = PresencaDe(registry, ana.Id);
        Assert.True(nova.CallStartedAt > primeiraChamada);
        Assert.Equal(nova.JoinedAt, nova.CallStartedAt);

        cts.Cancel();
        await Task.WhenAny(runNovo, Task.Delay(1000));
    }

    [Fact]
    public async Task Evento_de_roster_e_signal_ready_carregam_callStartedAt_da_chamada()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var ana = Usuario("Ana");
        var bia = Usuario("Bia");
        var changes = new List<VoiceRosterChange>();
        registry.RosterChanged += change => { lock (changes) changes.Add(change); };
        using var cts = new CancellationTokenSource();

        var socketAna = new ScriptedWebSocket();
        var runAna = registry.Test_RunSessionAsync(roomId, ana.Id, ana.DisplayName, socketAna, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == ana.Id));
        await Task.Delay(30);
        var socketBia = new ScriptedWebSocket();
        var runBia = registry.Test_RunSessionAsync(roomId, bia.Id, bia.DisplayName, socketBia, cts.Token);
        await WaitUntilAsync(() => { lock (socketBia.SentMessages) return socketBia.SentMessages.Any(message => message.Contains("\"type\":\"signal_ready\"", StringComparison.Ordinal)); });

        var inicio = PresencaDe(registry, ana.Id).CallStartedAt!.Value;
        lock (changes)
        {
            var joined = changes.Where(change => change.Kind == VoiceRosterChangeKind.Joined).ToArray();
            Assert.Equal(2, joined.Length);
            Assert.All(joined, change => Assert.Equal(inicio, change.Presence.CallStartedAt));
        }
        lock (socketBia.SentMessages)
        {
            using var ready = JsonDocument.Parse(socketBia.SentMessages.Single(message => message.Contains("\"type\":\"signal_ready\"", StringComparison.Ordinal)));
            Assert.Equal(inicio, ready.RootElement.GetProperty("callStartedAt").GetDateTimeOffset());
            Assert.Equal(inicio, ready.RootElement.GetProperty("peers")[0].GetProperty("callStartedAt").GetDateTimeOffset());
        }

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(runAna, runBia), Task.Delay(1000));
    }

    // Réplica que não viu a sala nascer: sem registro local, adota o menor
    // JoinedAt do roster global (limitação documentada em VoiceSignaling.cs).
    [Fact]
    public async Task Outra_instancia_adota_o_menor_JoinedAt_do_roster_global()
    {
        var store = new VoiceBackplaneStore();
        var registryA = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, new InMemoryVoiceRealtimeBackplane(store), "a");
        var registryB = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, new InMemoryVoiceRealtimeBackplane(store), "b");
        var roomId = Guid.NewGuid();
        var ana = Usuario("Ana");
        var bia = Usuario("Bia");
        using var cts = new CancellationTokenSource();

        var runAna = registryA.Test_RunSessionAsync(roomId, ana.Id, ana.DisplayName, new ScriptedWebSocket(), cts.Token);
        await WaitUntilAsync(() => registryA.ListPresence().Any(member => member.UserId == ana.Id));
        await Task.Delay(40);
        var runBia = registryB.Test_RunSessionAsync(roomId, bia.Id, bia.DisplayName, new ScriptedWebSocket(), cts.Token);
        await WaitUntilAsync(() => registryB.ListPresence().Any(member => member.UserId == bia.Id));

        var anaNoRoster = (await new InMemoryVoiceRealtimeBackplane(store).GetRoomSessionsAsync(roomId, CancellationToken.None)).Single(session => session.UserId == ana.Id);
        var biaEmB = PresencaDe(registryB, bia.Id);
        Assert.Equal(anaNoRoster.JoinedAt, biaEmB.CallStartedAt);
        Assert.True(biaEmB.JoinedAt > biaEmB.CallStartedAt);

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(runAna, runBia), Task.Delay(1000));
    }

    [Fact]
    public void Snapshot_REST_usa_o_mesmo_callStartedAt_por_canal_e_cai_no_menor_JoinedAt()
    {
        var agora = DateTimeOffset.UtcNow;
        var comRegistro = Guid.NewGuid();
        var semRegistro = Guid.NewGuid();
        VoicePresence Membro(Guid canal, DateTimeOffset entrou, DateTimeOffset? chamada) =>
            new(canal, Guid.NewGuid(), "x", 0, false, false, entrou, agora, CallStartedAt: chamada);

        var resultado = VoiceRosterBridge.WithCallStartedAt([
            Membro(comRegistro, agora.AddMinutes(-5), null), // linha fria do Postgres
            Membro(comRegistro, agora.AddMinutes(-1), agora.AddMinutes(-30)),
            Membro(semRegistro, agora.AddMinutes(-7), null),
            Membro(semRegistro, agora.AddMinutes(-2), null),
        ]);

        Assert.All(resultado.Where(member => member.ChannelId == comRegistro), member => Assert.Equal(agora.AddMinutes(-30), member.CallStartedAt));
        Assert.All(resultado.Where(member => member.ChannelId == semRegistro), member => Assert.Equal(agora.AddMinutes(-7), member.CallStartedAt));
    }

    [Fact]
    public async Task Trocar_o_perfil_no_meio_da_chamada_atualiza_a_sala_a_sidebar_e_quem_entra_depois()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var (ana, bia, caio) = (Usuario("Ana"), Usuario("Bia"), Usuario("Caio"));
        var (socketAna, socketBia, socketCaio) = (new ScriptedWebSocket(), new ScriptedWebSocket(), new ScriptedWebSocket());
        using var cts = new CancellationTokenSource();
        var runAna = registry.Test_RunSessionAsync(roomId, ana.Id, ana.DisplayName, socketAna, cts.Token);
        var runBia = registry.Test_RunSessionAsync(roomId, bia.Id, bia.DisplayName, socketBia, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Count == 2);
        var changes = new System.Collections.Concurrent.ConcurrentQueue<VoiceRosterChange>();
        registry.RosterChanged += changes.Enqueue;

        await registry.UpdateUserIdentityAsync(ana.Id, "Ana Nova", "/nova.png", "#112233", CancellationToken.None);

        Assert.Equal(("Ana Nova", "/nova.png", "#112233"), (PresencaDe(registry, ana.Id).DisplayName, PresencaDe(registry, ana.Id).AvatarUrl, PresencaDe(registry, ana.Id).AccentColor));
        Assert.Equal("Bia", PresencaDe(registry, bia.Id).DisplayName);
        lock (socketBia.SentMessages) Assert.Contains(socketBia.SentMessages, text => text.Contains("presence_state") && text.Contains("/nova.png"));
        Assert.Equal(VoiceRosterChangeKind.Updated, Assert.Single(changes).Kind);

        // Mesmo perfil de novo (ex.: só a bio mudou): nenhum evento de voz.
        await registry.UpdateUserIdentityAsync(ana.Id, "Ana Nova", "/nova.png", "#112233", CancellationToken.None);
        Assert.Single(changes);

        var runCaio = registry.Test_RunSessionAsync(roomId, caio.Id, caio.DisplayName, socketCaio, cts.Token);
        await WaitUntilAsync(() => { lock (socketCaio.SentMessages) return socketCaio.SentMessages.Any(text => text.Contains("signal_ready")); });
        lock (socketCaio.SentMessages) Assert.Contains(socketCaio.SentMessages, text => text.Contains("signal_ready") && text.Contains("Ana Nova"));

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(runAna, runBia, runCaio), Task.Delay(1000));
    }

    [Fact]
    public async Task Identidade_no_backplane_vale_em_linger_e_nao_estende_o_prazo()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane();
        var (roomId, sessionId, agora) = (Guid.NewGuid(), Guid.NewGuid(), DateTimeOffset.UtcNow);
        await backplane.RegisterSessionAsync(new VoiceSessionRecord(roomId, sessionId, Guid.NewGuid(), "a", "Ana", "/velha.png", "#68806e", false, false, false, false, false, agora, agora, "lingering", agora, 0), TimeSpan.FromSeconds(30), CancellationToken.None);
        var antes = await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None);

        Assert.False(await backplane.UpdateSessionIdentityAsync(roomId, sessionId, "outra", "X", null, "#000000", CancellationToken.None));
        Assert.True(await backplane.UpdateSessionIdentityAsync(roomId, sessionId, "a", "Ana Nova", null, "#112233", CancellationToken.None));

        Assert.Equal(antes! with { DisplayName = "Ana Nova", AvatarUrl = null, AccentColor = "#112233" }, await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None));
    }

    [Fact]
    public void Payload_publico_do_membro_expoe_callStartedAt()
    {
        var inicio = DateTimeOffset.UtcNow.AddMinutes(-12);
        var presenca = new VoicePresence(Guid.NewGuid(), Guid.NewGuid(), "Ana", 0, false, false, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow, CallStartedAt: inicio);
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(VoiceRosterBridge.BuildVoiceMemberPayload(presenca)));
        Assert.Equal(inicio, json.RootElement.GetProperty("callStartedAt").GetDateTimeOffset());
    }
}

using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

public class VoiceSignalingConcurrencyTests
{
    private sealed class AbruptDropWebSocket : WebSocket
    {
        public override WebSocketCloseStatus? CloseStatus => null;
        public override string? CloseStatusDescription => null;
        public override WebSocketState State => WebSocketState.Open;
        public override string? SubProtocol => null;
        public override void Abort() { }
        public override Task CloseAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) => Task.CompletedTask;
        public override Task CloseOutputAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) => Task.CompletedTask;
        public override void Dispose() { }
        public override Task<WebSocketReceiveResult> ReceiveAsync(ArraySegment<byte> buffer, CancellationToken cancellationToken) =>
            throw new WebSocketException(WebSocketError.ConnectionClosedPrematurely, "queda simulada");
        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType messageType, bool endOfMessage, CancellationToken cancellationToken) => Task.CompletedTask;
    }

    private sealed class ControllableWebSocket : WebSocket
    {
        private readonly Channel<string> _incoming = Channel.CreateUnbounded<string>();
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
            string text;
            try { text = await _incoming.Reader.ReadAsync(cancellationToken); }
            catch (ChannelClosedException closed) when (closed.InnerException is WebSocketException original) { throw original; }
            var bytes = Encoding.UTF8.GetBytes(text);
            bytes.CopyTo(buffer.Array!, buffer.Offset);
            return new WebSocketReceiveResult(bytes.Length, WebSocketMessageType.Text, true);
        }
        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType messageType, bool endOfMessage, CancellationToken cancellationToken)
        {
            lock (SentMessages) SentMessages.Add(Encoding.UTF8.GetString(buffer.Array!, buffer.Offset, buffer.Count));
            return Task.CompletedTask;
        }
        public void Enqueue(string json) => _incoming.Writer.TryWrite(json);
        public void Drop() => _incoming.Writer.TryComplete(new WebSocketException(WebSocketError.ConnectionClosedPrematurely, "queda simulada"));
    }

    private static AppUser Usuario(string nome = "Fulano") =>
        new(Guid.NewGuid(), nome, $"{nome.ToLowerInvariant()}@exemplo.com", "member", "approved", DateTimeOffset.UtcNow);

    private static async Task<Guid> SeedLingeringAsync(VoiceSignalingRegistry registry, Guid roomId, AppUser user)
    {
        using var socket = new AbruptDropWebSocket();
        return await registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, CancellationToken.None);
    }

    private static async Task WaitUntilAsync(Func<bool> predicate, int timeoutMs = 2000)
    {
        var deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (!predicate() && DateTime.UtcNow < deadline) await Task.Delay(10);
        Assert.True(predicate(), "estado esperado não apareceu dentro do prazo");
    }

    [Fact]
    public async Task Vinte_tickets_concorrentes_so_deixam_um_retomar_a_vaga()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var user = Usuario();
        var sessionId = await SeedLingeringAsync(registry, roomId, user);
        var tickets = await Task.WhenAll(Enumerable.Range(0, 20)
            .Select(_ => Task.Run(() => registry.CreateTicketAsync(roomId, user, sessionId, CancellationToken.None))));
        Assert.All(tickets, ticket => Assert.Equal(sessionId, ticket.SessionId));
        Assert.Equal(1, tickets.Count(ticket => !ticket.RetryResume));
        Assert.Equal(19, tickets.Count(ticket => ticket.RetryResume));
        Assert.Single(tickets.Where(ticket => !ticket.RetryResume).Select(ticket => ticket.Token).Distinct());
    }

    [Fact]
    public async Task Retomada_pedida_antes_do_backend_observar_1006_substitui_socket_sem_criar_fantasma()
    {
        var store = new VoiceBackplaneStore();
        var backplane = new InMemoryVoiceRealtimeBackplane(store);
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a");
        var roomId = Guid.NewGuid();
        var user = Usuario();
        using var cts = new CancellationTokenSource();
        var socket = new ControllableWebSocket();
        var run = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, cts.Token);

        await WaitUntilAsync(() => backplane.GetRoomSessionsAsync(roomId, CancellationToken.None).Result.Count == 1);
        var active = Assert.Single(await backplane.GetRoomSessionsAsync(roomId, CancellationToken.None));
        Assert.Equal("active", active.State);

        // Simula exatamente a ordem vista em produção: o navegador já
        // recebeu 1006, mas o ReceiveAsync do backend ainda não terminou.
        var resumeTicket = await registry.CreateTicketAsync(roomId, user, active.SessionId, CancellationToken.None);
        Assert.False(resumeTicket.RetryResume);
        Assert.Equal(active.SessionId, resumeTicket.SessionId);
        Assert.NotEmpty(resumeTicket.Token);
        Assert.Single(await backplane.GetRoomSessionsAsync(roomId, CancellationToken.None));

        using var resumedCts = new CancellationTokenSource();
        var resumedSocket = new ControllableWebSocket();
        var resumedRun = registry.Test_ResumeSessionAsync(roomId, active.SessionId, user.Id, user.DisplayName, resumedSocket, resumedCts.Token);
        await WaitUntilAsync(() => backplane.GetSessionAsync(roomId, active.SessionId, CancellationToken.None).Result?.State == "active");

        // O Abort do socket antigo desbloqueia seu RunAsync. O finally antigo
        // não pode transformar a conexão nova em lingering nem removê-la.
        await Task.WhenAny(run, Task.Delay(1000));
        await Task.Delay(50);
        var resumed = await backplane.GetSessionAsync(roomId, active.SessionId, CancellationToken.None);
        Assert.NotNull(resumed);
        Assert.Equal("active", resumed!.State);
        Assert.Single(await backplane.GetRoomSessionsAsync(roomId, CancellationToken.None));

        resumedCts.Cancel();
        await Task.WhenAny(resumedRun, Task.Delay(1000));
    }

    [Fact]
    public async Task Retomada_na_mesma_instancia_volta_a_active_e_nao_emite_peer_left()
    {
        var store = new VoiceBackplaneStore();
        var backplane = new InMemoryVoiceRealtimeBackplane(store);
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a");
        var roomId = Guid.NewGuid();
        var user = Usuario();
        var sessionId = await SeedLingeringAsync(registry, roomId, user);
        var ticket = await registry.CreateTicketAsync(roomId, user, sessionId, CancellationToken.None);
        Assert.Equal(sessionId, ticket.SessionId);
        using var cts = new CancellationTokenSource();
        var socket = new ControllableWebSocket();
        var run = registry.Test_ResumeSessionAsync(roomId, sessionId, user.Id, user.DisplayName, socket, cts.Token);
        await WaitUntilAsync(() => backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None).Result?.State == "active");
        var record = await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None);
        Assert.Equal("instance-a", record!.InstanceId);
        Assert.True(record.Generation >= 2);
        lock (socket.SentMessages) Assert.DoesNotContain(socket.SentMessages, message => message.Contains("peer_left", StringComparison.Ordinal));
        cts.Cancel();
        await Task.WhenAny(run, Task.Delay(1000));
    }

    [Fact]
    public async Task Retomada_em_outra_instancia_transfere_a_posse_sem_duplicar_sessao()
    {
        var store = new VoiceBackplaneStore();
        var backplaneA = new InMemoryVoiceRealtimeBackplane(store);
        var backplaneB = new InMemoryVoiceRealtimeBackplane(store);
        var registryA = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplaneA, "instance-a");
        var registryB = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplaneB, "instance-b");
        var roomId = Guid.NewGuid();
        var user = Usuario();
        var sessionId = await SeedLingeringAsync(registryA, roomId, user);
        var ticket = await registryB.CreateTicketAsync(roomId, user, sessionId, CancellationToken.None);
        using var cts = new CancellationTokenSource();
        var socket = new ControllableWebSocket();
        var run = registryB.Test_ResumeSessionAsync(roomId, ticket.SessionId, user.Id, user.DisplayName, socket, cts.Token);
        await WaitUntilAsync(() => backplaneB.GetSessionAsync(roomId, sessionId, CancellationToken.None).Result?.InstanceId == "instance-b");
        var roster = await backplaneB.GetRoomSessionsAsync(roomId, CancellationToken.None);
        Assert.Single(roster, item => item.SessionId == sessionId && item.State == "active");
        cts.Cancel();
        await Task.WhenAny(run, Task.Delay(1000));
    }

    [Fact]
    public async Task Sync_state_chega_a_outra_instancia_e_ao_participante_tardio()
    {
        var store = new VoiceBackplaneStore();
        var registryA = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, new InMemoryVoiceRealtimeBackplane(store), "a");
        var registryB = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, new InMemoryVoiceRealtimeBackplane(store), "b");
        var roomId = Guid.NewGuid();
        using var ctsA = new CancellationTokenSource();
        using var ctsB = new CancellationTokenSource();
        var socketA = new ControllableWebSocket();
        var socketB = new ControllableWebSocket();
        var runA = registryA.Test_RunSessionAsync(roomId, Usuario("Ana").Id, "Ana", socketA, ctsA.Token);
        await Task.Delay(30);
        socketA.Enqueue("""{"type":"sync_state","active":true,"epoch":"epoch-1","revision":1,"id":"filme-1","mediaUrl":"https://example.com/video.mp4","mediaTitle":"Filme","kind":"video","positionSeconds":12,"paused":false}""");
        await Task.Delay(80);
        var runB = registryB.Test_RunSessionAsync(roomId, Usuario("Bia").Id, "Bia", socketB, ctsB.Token);
        await WaitUntilAsync(() => { lock (socketB.SentMessages) return socketB.SentMessages.Any(message => message.Contains("filme-1", StringComparison.Ordinal)); });
        lock (socketB.SentMessages)
        {
            var ready = socketB.SentMessages.Single(message => message.Contains("\"type\":\"signal_ready\"", StringComparison.Ordinal));
            using var document = JsonDocument.Parse(ready);
            Assert.Equal("filme-1", document.RootElement.GetProperty("syncState").GetProperty("id").GetString());
        }
        ctsA.Cancel();
        ctsB.Cancel();
        await Task.WhenAny(Task.WhenAll(runA, runB), Task.Delay(1000));
    }

    // Regressão do bug real: o timer antigo de linger, ao encontrar a vaga já
    // "claimed" (ticket de retomada emitido, handshake do WebSocket ainda em
    // voo), removia a sessão na hora usando a geração da própria reivindicação
    // — publicando peer_left para uma retomada que ia terminar de se conectar
    // instantes depois. `ClaimHandshakeGraceOverrideForTests` dá tempo real
    // (fixo, não o TTL da reivindicação) para o handshake terminar antes de
    // desistir — ver o comentário em RemoveDefinitivelyAsync.
    [Fact]
    public async Task Timer_antigo_de_linger_nao_derruba_retomada_claimed_que_termina_dentro_da_folga()
    {
        var store = new VoiceBackplaneStore();
        var backplane = new InMemoryVoiceRealtimeBackplane(store);
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a")
        {
            LingerGraceOverrideForTests = TimeSpan.FromMilliseconds(50),
            ClaimHandshakeGraceOverrideForTests = TimeSpan.FromMilliseconds(500),
        };
        var roomId = Guid.NewGuid();
        var user = Usuario();
        var observer = Usuario("Observadora");
        using var observerCts = new CancellationTokenSource();
        var observerSocket = new ControllableWebSocket();
        var observerRun = registry.Test_RunSessionAsync(roomId, observer.Id, observer.DisplayName, observerSocket, observerCts.Token);
        await Task.Delay(30); // observadora entra antes do resto da sequência, pra poder testemunhar um peer_left indevido

        var sessionId = await SeedLingeringAsync(registry, roomId, user);
        var ticket = await registry.CreateTicketAsync(roomId, user, sessionId, CancellationToken.None);
        Assert.Equal(sessionId, ticket.SessionId); // reivindicou a vaga adormecida (senão teria vindo uma sessão nova)

        // Garante que o timer antigo de linger (50ms) já disparou e encontrou
        // a vaga "claimed" (entrou na folga extra) ANTES da retomada de
        // verdade sequer começar — é exatamente a janela onde o bug antigo
        // derrubava a sessão.
        await Task.Delay(120);
        Assert.Equal("claimed", (await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None))?.State);

        using var resumeCts = new CancellationTokenSource();
        var resumeSocket = new ControllableWebSocket();
        var resumeRun = registry.Test_ResumeSessionAsync(roomId, sessionId, user.Id, user.DisplayName, resumeSocket, resumeCts.Token);
        await WaitUntilAsync(() => backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None).Result?.State == "active", timeoutMs: 3000);

        // Espera passar da folga extra inteira (500ms) para garantir que a
        // releitura atrasada do timer antigo já rodou e não desfez nada.
        await Task.Delay(600);
        var record = await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None);
        Assert.Equal("active", record!.State);
        lock (observerSocket.SentMessages) Assert.DoesNotContain(observerSocket.SentMessages, message => message.Contains("peer_left", StringComparison.Ordinal));

        resumeCts.Cancel();
        observerCts.Cancel();
        await Task.WhenAny(Task.WhenAll(resumeRun, observerRun), Task.Delay(1000));
    }

    // Contraparte do teste acima: uma reivindicação que NUNCA termina de fato
    // (o handshake nunca chega) continua sendo limpa de verdade — a folga
    // extra dá mais tempo, não imunidade permanente.
    [Fact]
    public async Task Reivindicacao_abandonada_ainda_assim_publica_peer_left_apos_a_folga()
    {
        var store = new VoiceBackplaneStore();
        var backplane = new InMemoryVoiceRealtimeBackplane(store);
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a")
        {
            LingerGraceOverrideForTests = TimeSpan.FromMilliseconds(30),
            ClaimHandshakeGraceOverrideForTests = TimeSpan.FromMilliseconds(120),
        };
        var roomId = Guid.NewGuid();
        var user = Usuario();
        var observer = Usuario("Observadora");
        using var observerCts = new CancellationTokenSource();
        var observerSocket = new ControllableWebSocket();
        var observerRun = registry.Test_RunSessionAsync(roomId, observer.Id, observer.DisplayName, observerSocket, observerCts.Token);
        await Task.Delay(30);

        var sessionId = await SeedLingeringAsync(registry, roomId, user);
        var ticket = await registry.CreateTicketAsync(roomId, user, sessionId, CancellationToken.None);
        Assert.Equal(sessionId, ticket.SessionId);
        // Nunca abre o WebSocket de retomada de verdade — simula um ticket
        // reivindicado e abandonado (aba fechada antes de completar).

        await WaitUntilAsync(() =>
        {
            lock (observerSocket.SentMessages) return observerSocket.SentMessages.Any(message => message.Contains("peer_left", StringComparison.Ordinal));
        }, timeoutMs: 3000);
        Assert.Null(await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None));

        observerCts.Cancel();
        await Task.WhenAny(observerRun, Task.Delay(1000));
    }

    // Regressão do fantasma relatado: a aba fecha (o socket cai sem 1000) e o
    // beacon de saída chega com a vaga já lingando. Antes, o beacon só zerava
    // o LastSeen; a sala só recebia peer_left ao fim dos 75s do linger.
    [Fact]
    public async Task Saida_avisada_pela_aba_encerra_o_linger_na_hora()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore()), "instance-a")
        {
            LingerGraceOverrideForTests = TimeSpan.FromMinutes(5),
        };
        var roomId = Guid.NewGuid();
        var user = Usuario();
        var observer = Usuario("Observadora");
        using var observerCts = new CancellationTokenSource();
        var observerSocket = new ControllableWebSocket();
        var observerRun = registry.Test_RunSessionAsync(roomId, observer.Id, observer.DisplayName, observerSocket, observerCts.Token);
        await Task.Delay(30);
        var left = new List<VoiceRosterChangeKind>();
        registry.RosterChanged += change => { lock (left) if (change.Kind == VoiceRosterChangeKind.Left) left.Add(change.Kind); };

        var sessionId = await SeedLingeringAsync(registry, roomId, user);
        lock (observerSocket.SentMessages) Assert.DoesNotContain(observerSocket.SentMessages, message => message.Contains("peer_left", StringComparison.Ordinal));

        Assert.False(await registry.MarkSessionLeftAsync(user.Id, sessionId));

        await WaitUntilAsync(() => { lock (observerSocket.SentMessages) return observerSocket.SentMessages.Any(message => message.Contains("peer_left", StringComparison.Ordinal)); });
        await Task.Delay(50); // nenhum segundo peer_left (timer e saída disputando a remoção)
        lock (observerSocket.SentMessages) Assert.Single(observerSocket.SentMessages, message => message.Contains("peer_left", StringComparison.Ordinal));
        lock (left) Assert.Single(left);
        observerCts.Cancel();
        await Task.WhenAny(observerRun, Task.Delay(1000));
    }

    // Ordem inversa: o beacon chega com o socket ainda aberto e o fechamento
    // anormal vem depois. O finally remove de vez em vez de lingar.
    [Fact]
    public async Task Saida_avisada_antes_do_socket_cair_nao_linga()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore());
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a")
        {
            LingerGraceOverrideForTests = TimeSpan.FromMinutes(5),
        };
        var roomId = Guid.NewGuid();
        var user = Usuario();
        var observer = Usuario("Observadora");
        using var observerCts = new CancellationTokenSource();
        var observerSocket = new ControllableWebSocket();
        var observerRun = registry.Test_RunSessionAsync(roomId, observer.Id, observer.DisplayName, observerSocket, observerCts.Token);
        await Task.Delay(30);
        var socket = new ControllableWebSocket();
        var run = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, CancellationToken.None);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == user.Id));
        var sessionId = registry.ListPresence().Single(member => member.UserId == user.Id).SessionId;

        Assert.False(await registry.MarkSessionLeftAsync(user.Id, sessionId));
        socket.Drop();
        await Task.WhenAny(run, Task.Delay(1000));

        Assert.Null(await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None));
        await WaitUntilAsync(() => { lock (observerSocket.SentMessages) return observerSocket.SentMessages.Any(message => message.Contains("peer_left", StringComparison.Ordinal)); });
        await Task.Delay(50); // nenhum segundo peer_left (timer e saída disputando a remoção)
        lock (observerSocket.SentMessages) Assert.Single(observerSocket.SentMessages, message => message.Contains("peer_left", StringComparison.Ordinal));
        observerCts.Cancel();
        await Task.WhenAny(observerRun, Task.Delay(1000));
    }

    // Regressão do gap descrito em docs/agent-index/realtime.md: antes desta
    // correção, a mensagem "heartbeat" só renovava o lease global (30s) —
    // Client.LastSeen (usado por ListPresence, exposto em
    // GET /api/voice/presence) só era tocado por UpdatePresence
    // (presence_update, que para de chegar com a aba em segundo plano porque
    // depende do requestAnimationFrame do medidor de microfone). Uma sessão
    // saudável, mandando só heartbeat, "sumia" de ListPresence sem que o
    // socket ou a malha WebRTC tivessem caído.
    [Fact]
    public async Task Heartbeat_renova_LastSeen_local_e_responde_heartbeat_ack()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var user = Usuario();
        using var cts = new CancellationTokenSource();
        var socket = new ControllableWebSocket();
        var run = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == user.Id));
        var before = registry.ListPresence().Single(member => member.UserId == user.Id).LastSeen;

        await Task.Delay(30);
        socket.Enqueue("""{"type":"heartbeat"}""");
        await WaitUntilAsync(() => { lock (socket.SentMessages) return socket.SentMessages.Any(message => message.Contains("heartbeat_ack", StringComparison.Ordinal)); });

        var after = registry.ListPresence().Single(member => member.UserId == user.Id).LastSeen;
        Assert.True(after > before, "heartbeat deveria renovar LastSeen local, não só o lease do backplane");
        // heartbeat não é um evento de negócio — não deve, sozinho, aparecer
        // como presence_state/voice_roster_changed (isso já é coberto por
        // TryClaimGlobalBroadcast só mudar em transições reais).
        lock (socket.SentMessages) Assert.DoesNotContain(socket.SentMessages, message => message.Contains("presence_state", StringComparison.Ordinal));

        cts.Cancel();
        await Task.WhenAny(run, Task.Delay(1000));
    }

    // Item 3 — exclusividade cross-plataforma: a conta só deveria estar numa
    // chamada de voz por vez. Uma sessão NOVA em plataforma DIFERENTE (web↔
    // desktop) expulsa a antiga (qualquer sala); a MESMA plataforma nunca se
    // expulsa (duas abas coexistem de propósito, ver voice-roster.ts).
    [Fact]
    public async Task Sessao_nova_em_plataforma_diferente_expulsa_a_antiga_com_codigo_distinto()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var user = Usuario();
        using var ctsWeb = new CancellationTokenSource();
        var webSocket = new ControllableWebSocket();
        var webRun = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, webSocket, ctsWeb.Token, "web");
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == user.Id));

        using var ctsDesktop = new CancellationTokenSource();
        var desktopSocket = new ControllableWebSocket();
        var desktopRun = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, desktopSocket, ctsDesktop.Token, "desktop");

        await WaitUntilAsync(() => webSocket.State != WebSocketState.Open);
        lock (webSocket.SentMessages) Assert.Contains(webSocket.SentMessages, message => message.Contains("evicted_by_other_platform", StringComparison.Ordinal));
        // A sessão desktop (mais nova) continua viva e é a única restante —
        // a antiga (web) saiu de verdade do roster, não só do socket.
        await WaitUntilAsync(() => { lock (desktopSocket.SentMessages) return desktopSocket.SentMessages.Any(message => message.Contains("\"type\":\"signal_ready\"", StringComparison.Ordinal)); });
        await WaitUntilAsync(() => registry.ListPresence().Count(member => member.UserId == user.Id) == 1);

        ctsWeb.Cancel();
        ctsDesktop.Cancel();
        await Task.WhenAny(Task.WhenAll(webRun, desktopRun), Task.Delay(1000));
    }

    [Fact]
    public async Task Duas_sessoes_da_mesma_plataforma_nunca_se_expulsam()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var user = Usuario();
        using var ctsFirst = new CancellationTokenSource();
        var firstSocket = new ControllableWebSocket();
        var firstRun = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, firstSocket, ctsFirst.Token, "web");
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == user.Id));

        using var ctsSecond = new CancellationTokenSource();
        var secondSocket = new ControllableWebSocket();
        var secondRun = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, secondSocket, ctsSecond.Token, "web");
        await WaitUntilAsync(() => registry.ListPresence().Count(member => member.UserId == user.Id) >= 1);

        // Dá tempo de sobra para uma expulsão indevida acontecer, se o bug
        // existisse — duas abas/dispositivos da MESMA plataforma precisam
        // coexistir (ver app/workspace-client/voice-roster.ts).
        await Task.Delay(150);
        Assert.Equal(WebSocketState.Open, firstSocket.State);
        Assert.Equal(WebSocketState.Open, secondSocket.State);
        lock (firstSocket.SentMessages) Assert.DoesNotContain(firstSocket.SentMessages, message => message.Contains("evicted_by_other_platform", StringComparison.Ordinal));

        ctsFirst.Cancel();
        ctsSecond.Cancel();
        await Task.WhenAny(Task.WhenAll(firstRun, secondRun), Task.Delay(1000));
    }

    [Fact]
    public async Task Snapshot_de_uma_sessao_viva_sempre_carrega_SessionId()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var user = Usuario();
        using var cts = new CancellationTokenSource();
        var socket = new ControllableWebSocket();
        var run = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Any(member => member.UserId == user.Id));
        var presence = registry.ListPresence().Single(member => member.UserId == user.Id);
        Assert.NotEqual(Guid.Empty, presence.SessionId);
        cts.Cancel();
        await Task.WhenAny(run, Task.Delay(1000));
    }

    // ADR 0003/0004: a webcam também vai pelo SFU, e o anúncio leva o aviso de E2EE (só a flag; a chave nunca
    // passa pelo backend). Antes, kind "camera" era descartado em silêncio e quem entrava pelo WebSocket nunca via.
    [Fact]
    public async Task Sfu_media_state_repassa_webcam_e_flag_e2ee_e_descarta_kind_desconhecido()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var publisher = Usuario("Quem transmite");
        var viewer = Usuario("Quem assiste");
        using var cts = new CancellationTokenSource();
        var publisherSocket = new ControllableWebSocket();
        var viewerSocket = new ControllableWebSocket();
        var publisherRun = registry.Test_RunSessionAsync(roomId, publisher.Id, publisher.DisplayName, publisherSocket, cts.Token);
        var viewerRun = registry.Test_RunSessionAsync(roomId, viewer.Id, viewer.DisplayName, viewerSocket, cts.Token);
        await WaitUntilAsync(() => registry.ListPresence().Count(member => member.UserId == publisher.Id || member.UserId == viewer.Id) == 2);

        publisherSocket.Enqueue("""{"type":"sfu_media_state","kind":"desconhecido","active":true,"streamId":"s0","sfuSessionId":"sess","sfuTracks":[{"sessionId":"sess","trackName":"t0","kind":"video"}]}""");
        publisherSocket.Enqueue("""{"type":"sfu_media_state","kind":"camera","active":true,"streamId":"cam1","sfuSessionId":"sess","e2ee":true,"sfuTracks":[{"sessionId":"sess","trackName":"t1","kind":"video","simulcast":true}]}""");
        string? relayed = null;
        await WaitUntilAsync(() => { lock (viewerSocket.SentMessages) relayed = viewerSocket.SentMessages.FirstOrDefault(message => message.Contains("sfu_media_state", StringComparison.Ordinal)); return relayed is not null; });

        using var document = JsonDocument.Parse(relayed!);
        var root = document.RootElement;
        Assert.Equal("camera", root.GetProperty("kind").GetString());
        Assert.Equal("cam1", root.GetProperty("streamId").GetString());
        Assert.True(root.GetProperty("e2ee").GetBoolean());
        Assert.True(root.GetProperty("sfuTracks")[0].GetProperty("simulcast").GetBoolean());
        lock (viewerSocket.SentMessages) Assert.DoesNotContain(viewerSocket.SentMessages, message => message.Contains("\"s0\"", StringComparison.Ordinal));

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(publisherRun, viewerRun), Task.Delay(1000));
    }

    // ---- Transmissões fantasmas: o backend é a fonte da verdade do anúncio de tela (ARQ-08) ----

    private const string ScreenAnnounce = """{"type":"sfu_media_state","kind":"screen","active":true,"streamId":"tela-1","sfuSessionId":"sfu-a","e2ee":true,"sfuTracks":[{"sessionId":"sfu-a","trackName":"v","kind":"video"}]}""";

    private static JsonElement? FindMessage(ControllableWebSocket socket, string type, Func<JsonElement, bool>? where = null)
    {
        lock (socket.SentMessages)
            foreach (var message in socket.SentMessages)
            {
                var root = JsonDocument.Parse(message).RootElement;
                if (root.GetProperty("type").GetString() == type && (where?.Invoke(root) ?? true)) return root.Clone();
            }
        return null;
    }

    private static Guid SessionIdOf(ControllableWebSocket socket) => Guid.Parse(FindMessage(socket, "signal_ready")!.Value.GetProperty("sessionId").GetString()!);

    private static JsonElement PeerIn(JsonElement signalReady, Guid sessionId) =>
        signalReady.GetProperty("peers").EnumerateArray().Single(peer => peer.GetProperty("sessionId").GetGuid() == sessionId);

    private static async Task<(ControllableWebSocket Socket, Task Run, Guid SessionId)> JoinAsync(VoiceSignalingRegistry registry, Guid roomId, AppUser user, CancellationToken token)
    {
        var socket = new ControllableWebSocket();
        var run = registry.Test_RunSessionAsync(roomId, user.Id, user.DisplayName, socket, token);
        await WaitUntilAsync(() => FindMessage(socket, "signal_ready") is not null);
        return (socket, run, SessionIdOf(socket));
    }

    // Reprodução do relato: o WebSocket de quem assiste está em retomada quando quem transmite para a tela. O
    // media_stop não chega a ninguém com socket fechado; antes, o signal_ready da retomada não trazia a mídia de
    // cada par e a capa "Assistir" ficava até quem transmitia sair ou retransmitir.
    [Fact]
    public async Task Parada_perdida_durante_a_retomada_some_no_signal_ready_de_quem_assiste()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore());
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a") { LingerGraceOverrideForTests = TimeSpan.FromMinutes(5) };
        var roomId = Guid.NewGuid();
        var publisher = Usuario("Ana");
        var viewer = Usuario("Bia");
        using var cts = new CancellationTokenSource();
        var a = await JoinAsync(registry, roomId, publisher, cts.Token);
        var b = await JoinAsync(registry, roomId, viewer, cts.Token);
        a.Socket.Enqueue(ScreenAnnounce);
        await WaitUntilAsync(() => FindMessage(b.Socket, "sfu_media_state") is not null);

        b.Socket.Drop();
        await WaitUntilAsync(() => backplane.GetSessionAsync(roomId, b.SessionId, CancellationToken.None).Result?.State == "lingering");
        a.Socket.Enqueue("""{"type":"media_stop","kind":"screen","streamId":"tela-1"}""");
        await Task.Delay(80);

        var ticket = await registry.CreateTicketAsync(roomId, viewer, b.SessionId, CancellationToken.None);
        Assert.Equal(b.SessionId, ticket.SessionId);
        var resumed = new ControllableWebSocket();
        var resumedRun = registry.Test_ResumeSessionAsync(roomId, b.SessionId, viewer.Id, viewer.DisplayName, resumed, cts.Token);
        await WaitUntilAsync(() => FindMessage(resumed, "signal_ready") is not null);
        var peer = PeerIn(FindMessage(resumed, "signal_ready")!.Value, a.SessionId);
        Assert.True(peer.TryGetProperty("media", out var media), "signal_ready precisa trazer o anúncio de cada par");
        Assert.Empty(media.EnumerateArray());

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(a.Run, b.Run, resumedRun), Task.Delay(1000));
    }

    [Fact]
    public async Task Quem_entra_depois_recebe_o_anuncio_de_tela_no_snapshot_com_a_flag_e2ee()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        using var cts = new CancellationTokenSource();
        var a = await JoinAsync(registry, roomId, Usuario("Ana"), cts.Token);
        a.Socket.Enqueue("""{"type":"presence_update","level":0,"muted":false,"outputMuted":false,"screenSharing":true}""");
        a.Socket.Enqueue(ScreenAnnounce);
        await Task.Delay(80);
        var c = await JoinAsync(registry, roomId, Usuario("Caio"), cts.Token);

        var peer = PeerIn(FindMessage(c.Socket, "signal_ready")!.Value, a.SessionId);
        Assert.True(peer.GetProperty("screenSharing").GetBoolean());
        var media = Assert.Single(peer.GetProperty("media").EnumerateArray());
        Assert.Equal("screen", media.GetProperty("kind").GetString());
        Assert.Equal("tela-1", media.GetProperty("streamId").GetString());
        Assert.Equal("sfu-a", media.GetProperty("sfuSessionId").GetString());
        Assert.True(media.GetProperty("e2ee").GetBoolean());
        Assert.Equal("v", media.GetProperty("sfuTracks")[0].GetProperty("trackName").GetString());

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(a.Run, c.Run), Task.Delay(1000));
    }

    // Saída abrupta de quem transmite: antes a capa e o "Ao vivo" ficavam os 75 s inteiros do linger.
    [Fact]
    public async Task Quem_transmite_entra_em_linger_e_a_sala_recebe_media_stop_na_hora()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore());
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a") { LingerGraceOverrideForTests = TimeSpan.FromMinutes(5) };
        var roomId = Guid.NewGuid();
        using var cts = new CancellationTokenSource();
        var a = await JoinAsync(registry, roomId, Usuario("Ana"), cts.Token);
        var b = await JoinAsync(registry, roomId, Usuario("Bia"), cts.Token);
        var updates = new List<VoiceRosterChange>();
        a.Socket.Enqueue("""{"type":"presence_update","level":0,"muted":false,"outputMuted":false,"screenSharing":true}""");
        a.Socket.Enqueue(ScreenAnnounce);
        await WaitUntilAsync(() => FindMessage(b.Socket, "sfu_media_state") is not null);
        await Task.Delay(30);
        registry.RosterChanged += change => { lock (updates) updates.Add(change); };

        a.Socket.Drop();
        await WaitUntilAsync(() => FindMessage(b.Socket, "media_stop") is not null);
        var stop = FindMessage(b.Socket, "media_stop")!.Value;
        Assert.Equal(a.SessionId, stop.GetProperty("senderSessionId").GetGuid());
        Assert.Equal("tela-1", stop.GetProperty("streamId").GetString());
        Assert.Equal("linger", stop.GetProperty("reason").GetString());
        lock (b.Socket.SentMessages) Assert.DoesNotContain(b.Socket.SentMessages, message => message.Contains("peer_left", StringComparison.Ordinal));
        var record = await backplane.GetSessionAsync(roomId, a.SessionId, CancellationToken.None);
        Assert.Equal("lingering", record!.State);
        Assert.Null(record.ScreenAnnouncement);
        Assert.False(record.ScreenSharing);
        // a sidebar dos outros perde o "Ao vivo" sem esperar o fim do linger
        await WaitUntilAsync(() => { lock (updates) return updates.Any(change => change.Kind == VoiceRosterChangeKind.Updated && change.Presence.SessionId == a.SessionId && !change.Presence.ScreenSharing); });

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(a.Run, b.Run), Task.Delay(1000));
    }

    // "Ao vivo" fantasma (2026-12-02): o aviso de que a tela parou se perdeu (ou nunca saiu, aba sem microfone). O
    // heartbeat de 10 s reafirma o estado verdadeiro e o backend corrige a sala e a sidebar.
    [Fact]
    public async Task Heartbeat_com_estado_de_midia_corrige_ao_vivo_que_nao_existe_mais()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore());
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a");
        var roomId = Guid.NewGuid();
        using var cts = new CancellationTokenSource();
        var a = await JoinAsync(registry, roomId, Usuario("Ana"), cts.Token);
        var b = await JoinAsync(registry, roomId, Usuario("Bia"), cts.Token);
        a.Socket.Enqueue("""{"type":"presence_update","level":0,"muted":true,"outputMuted":false,"screenSharing":true,"syncSession":true,"syncSessionConductor":true}""");
        await WaitUntilAsync(() => backplane.GetSessionAsync(roomId, a.SessionId, CancellationToken.None).Result?.ScreenSharing == true);
        var updates = new List<VoiceRosterChange>();
        registry.RosterChanged += change => { lock (updates) updates.Add(change); };

        a.Socket.Enqueue("""{"type":"heartbeat","media":{"screenSharing":false,"syncSession":false,"syncSessionConductor":false}}""");

        await WaitUntilAsync(() => { lock (updates) return updates.Any(change => change.Presence.SessionId == a.SessionId && !change.Presence.ScreenSharing && !change.Presence.SyncSessionConductor); });
        var record = await backplane.GetSessionAsync(roomId, a.SessionId, CancellationToken.None);
        Assert.False(record!.ScreenSharing);
        Assert.False(record.SyncSessionConductor);
        Assert.True(record.Muted); // reafirmação não mexe em mudo
        Assert.NotNull(FindMessage(b.Socket, "presence_state", root => root.GetProperty("sessionId").GetGuid() == a.SessionId && !root.GetProperty("screenSharing").GetBoolean()));
        Assert.Equal(1, registry.Metrics.Get(SignalingMetrics.Events.GhostScreenCleared));

        // Heartbeat igual ao estado (ou sem o campo, cliente antigo) não gera evento nenhum.
        lock (updates) updates.Clear();
        a.Socket.Enqueue("""{"type":"heartbeat","media":{"screenSharing":false,"syncSession":false,"syncSessionConductor":false}}""");
        a.Socket.Enqueue("""{"type":"heartbeat"}""");
        await Task.Delay(80);
        lock (updates) Assert.Empty(updates);

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(a.Run, b.Run), Task.Delay(1000));
    }

    // O condutor da sessão sincronizada cai: o "Ao vivo" dele ficava os 75 s do linger (só a tela era limpa).
    [Fact]
    public async Task Condutor_em_linger_perde_o_ao_vivo_da_sessao_sincronizada_na_hora()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore());
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a") { LingerGraceOverrideForTests = TimeSpan.FromMinutes(5) };
        var roomId = Guid.NewGuid();
        using var cts = new CancellationTokenSource();
        var a = await JoinAsync(registry, roomId, Usuario("Ana"), cts.Token);
        a.Socket.Enqueue("""{"type":"presence_update","level":0,"muted":false,"outputMuted":false,"screenSharing":false,"syncSession":true,"syncSessionConductor":true}""");
        await WaitUntilAsync(() => backplane.GetSessionAsync(roomId, a.SessionId, CancellationToken.None).Result?.SyncSessionConductor == true);
        var updates = new List<VoiceRosterChange>();
        registry.RosterChanged += change => { lock (updates) updates.Add(change); };

        a.Socket.Drop();

        await WaitUntilAsync(() => { lock (updates) return updates.Any(change => change.Kind == VoiceRosterChangeKind.Updated && change.Presence.SessionId == a.SessionId && !change.Presence.SyncSessionConductor && !change.Presence.SyncSession); });
        var record = await backplane.GetSessionAsync(roomId, a.SessionId, CancellationToken.None);
        Assert.Equal("lingering", record!.State);
        Assert.False(record.SyncSession);
        Assert.False(record.SyncSessionConductor);

        cts.Cancel();
        await Task.WhenAny(a.Run, Task.Delay(1000));
    }

    [Fact]
    public async Task Presenca_sem_tela_limpa_o_anuncio_guardado_e_parada_de_stream_antigo_nao_leva_o_atual()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore());
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance, backplane, "instance-a");
        var roomId = Guid.NewGuid();
        using var cts = new CancellationTokenSource();
        var a = await JoinAsync(registry, roomId, Usuario("Ana"), cts.Token);
        VoiceMediaAnnouncement? Stored() => backplane.GetSessionAsync(roomId, a.SessionId, CancellationToken.None).Result?.ScreenAnnouncement;

        a.Socket.Enqueue("""{"type":"presence_update","level":0,"muted":false,"outputMuted":false,"screenSharing":true}""");
        a.Socket.Enqueue(ScreenAnnounce);
        await WaitUntilAsync(() => Stored() is not null);
        a.Socket.Enqueue("""{"type":"media_stop","kind":"screen","streamId":"tela-velha"}""");
        a.Socket.Enqueue("""{"type":"presence_update","level":5,"muted":false,"outputMuted":false,"screenSharing":true}""");
        await Task.Delay(80);
        Assert.Equal("tela-1", Stored()?.StreamId);

        a.Socket.Enqueue("""{"type":"presence_update","level":0,"muted":false,"outputMuted":false,"screenSharing":false}""");
        await WaitUntilAsync(() => Stored() is null);

        cts.Cancel();
        await Task.WhenAny(a.Run, Task.Delay(1000));
    }

    // RT-01: POST /api/voice/{id}/presence atualizava todas as sessões do usuário na sala — a aba que entrava (sem
    // tela) apagava o screenSharing da outra aba que transmitia.
    [Fact]
    public async Task Presenca_REST_atualiza_so_a_sessao_informada()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var roomId = Guid.NewGuid();
        var user = Usuario("Ana");
        using var cts = new CancellationTokenSource();
        var first = await JoinAsync(registry, roomId, user, cts.Token);
        var second = await JoinAsync(registry, roomId, user, cts.Token);
        first.Socket.Enqueue("""{"type":"presence_update","level":0,"muted":false,"outputMuted":false,"screenSharing":true}""");
        await WaitUntilAsync(() => registry.Test_SessionSnapshot(roomId, first.SessionId)?.ScreenSharing == true);

        Assert.True(registry.UpdatePresence(roomId, user.Id, second.SessionId, 0, true, false, screenSharing: false));
        Assert.True(registry.Test_SessionSnapshot(roomId, first.SessionId)!.ScreenSharing);
        Assert.False(registry.Test_SessionSnapshot(roomId, first.SessionId)!.Muted);
        Assert.True(registry.Test_SessionSnapshot(roomId, second.SessionId)!.Muted);
        Assert.False(registry.UpdatePresence(roomId, user.Id, null, 0, true, false), "sem sessão não mexe em nenhuma");
        Assert.False(registry.UpdatePresence(roomId, Guid.NewGuid(), first.SessionId, 0, true, false), "sessão de outra conta");
        Assert.True(registry.Test_SessionSnapshot(roomId, first.SessionId)!.ScreenSharing);

        cts.Cancel();
        await Task.WhenAny(Task.WhenAll(first.Run, second.Run), Task.Delay(1000));
    }
}

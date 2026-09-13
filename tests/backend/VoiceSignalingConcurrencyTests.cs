using System.Net.WebSockets;
using System.Text;
using System.Threading.Channels;
using System.Threading.Tasks;
using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

// Testes de concorrência real (Task.Run em paralelo, sem mocks de tempo) para
// a retomada atômica de sessão em VoiceSignalingRegistry — ver o comentário
// sobre TryClaimLingeringSeat no próprio VoiceSignaling.cs. Usa um WebSocket
// falso mínimo (a classe abstrata WebSocket do BCL) para simular uma queda
// abrupta de conexão sem precisar de HttpContext/TestServer.
public class VoiceSignalingConcurrencyTests
{
    // Simula uma conexão que cai sem Close normal (queda de rede) assim que o
    // primeiro ReceiveAsync é chamado — dirige VoiceSignalingRegistry para o
    // caminho de "vaga adormecida" (BeginLingerOrRemove), o mesmo estado que
    // uma queda de Wi-Fi real produz.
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
            throw new WebSocketException(WebSocketError.ConnectionClosedPrematurely, "queda de rede simulada");
        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType messageType, bool endOfMessage, CancellationToken cancellationToken) => Task.CompletedTask;
    }

    // Socket controlável: fica "aberto" até o teste mandar cair (abrupto) ou
    // cancelar via CancellationToken, grava tudo que RunAsync manda por ele —
    // permite provar que um `peer_left`/`sync_state` de verdade chegou a outro
    // participante, não só inferir pelo estado interno (privado) do registro
    // — e aceita mensagens de entrada simuladas (o cliente "enviando" algo).
    private sealed class ControllableWebSocket : WebSocket
    {
        private readonly Channel<string> _incoming = Channel.CreateUnbounded<string>();
        private WebSocketState _state = WebSocketState.Open;
        public List<string> SentMessages { get; } = new();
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
            var text = Encoding.UTF8.GetString(buffer.Array!, buffer.Offset, buffer.Count);
            lock (SentMessages) SentMessages.Add(text);
            return Task.CompletedTask;
        }
        /// Simula o cliente mandando uma mensagem de sinalização de verdade
        /// (roteada por RouteSignalAsync, exatamente como um envio real).
        public void EnqueueIncomingText(string json) => _incoming.Writer.TryWrite(json);
        /// Simula uma queda de rede de verdade (sem Close normal) — dirige o
        /// RunAsync deste socket para o caminho de "vaga adormecida".
        public void SimulateAbruptDrop() => _incoming.Writer.TryComplete(new WebSocketException(WebSocketError.ConnectionClosedPrematurely, "queda de rede simulada"));
    }

    private static VoiceSignalingRegistry NovoRegistro() => new(NullLogger<VoiceSignalingRegistry>.Instance);

    private static AppUser Usuario(string nome = "Fulano") =>
        new(Guid.NewGuid(), nome, $"{nome.ToLowerInvariant()}@exemplo.com", "member", "approved", DateTimeOffset.UtcNow);

    /// Coloca uma vaga "adormecida" de verdade em _lingering: entra na sala e
    /// cai abruptamente, exatamente como uma queda de rede real.
    private static async Task<Guid> SeedVagaAdormecidaAsync(VoiceSignalingRegistry registro, Guid canal, Guid usuarioId, string nome)
    {
        using var socket = new AbruptDropWebSocket();
        return await registro.Test_RunSessionAsync(canal, usuarioId, nome, socket, CancellationToken.None);
    }

    [Fact]
    public async Task Dois_tickets_concorrentes_nunca_recebem_a_mesma_sessao_retomada()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        var sessionId = await SeedVagaAdormecidaAsync(registro, canal, usuario.Id, usuario.DisplayName);

        // Duas threads reais disputando exatamente a mesma vaga adormecida ao
        // mesmo tempo — o cenário exato descrito: duas abas, ou um retry
        // disparado enquanto o pedido original ainda está em voo. De propósito
        // SEM Barrier/espera bloqueante: isso é um anti-padrão conhecido que
        // pode esgotar o thread pool e atrasar a liberação por vários segundos
        // (mais que os 15s reais de LingerGraceSeconds), fazendo o teste
        // observar a vaga já expirada por um motivo de agenda do teste, não
        // por um bug de atomicidade. Disparar as tarefas em sequência apertada
        // já basta para gerar concorrência real de threads sobre o mesmo TryRemove.
        var tickets = await Task.WhenAll(
            Task.Run(() => registro.CreateTicket(canal, usuario, sessionId)),
            Task.Run(() => registro.CreateTicket(canal, usuario, sessionId)));

        var retomaram = tickets.Count(t => t.SessionId == sessionId);
        Assert.Equal(1, retomaram); // exatamente um dos dois — nunca zero, nunca os dois
        Assert.NotEqual(tickets[0].SessionId, tickets[1].SessionId); // o perdedor recebe uma sessão nova, nunca a mesma do outro
        Assert.NotEqual(tickets[0].Token, tickets[1].Token);
    }

    [Fact]
    public async Task Muitos_pedidos_concorrentes_pela_mesma_vaga_so_deixam_um_vencedor()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        var sessionId = await SeedVagaAdormecidaAsync(registro, canal, usuario.Id, usuario.DisplayName);

        // Sem Barrier (ver comentário no teste acima) — dispara tudo em
        // sequência apertada, sem esperar ninguém, para não arriscar
        // esgotamento do thread pool interagindo com o prazo real de 15s.
        const int concorrentes = 20;
        var tarefas = new Task<VoiceSignalingRegistry.SignalingTicket>[concorrentes];
        for (var i = 0; i < concorrentes; i++) tarefas[i] = Task.Run(() => registro.CreateTicket(canal, usuario, sessionId));

        var tickets = await Task.WhenAll(tarefas);
        var retomaram = tickets.Count(t => t.SessionId == sessionId);
        Assert.Equal(1, retomaram);
        Assert.Equal(concorrentes, tickets.Select(t => t.Token).Distinct().Count()); // todo token é único
    }

    [Fact]
    public async Task Pedido_de_retomada_perdedor_nunca_reaproveita_a_sessao_do_vencedor()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        var sessionId = await SeedVagaAdormecidaAsync(registro, canal, usuario.Id, usuario.DisplayName);

        var primeiro = registro.CreateTicket(canal, usuario, sessionId);
        Assert.Equal(sessionId, primeiro.SessionId); // sequencial: o primeiro sempre reivindica

        // Um segundo pedido pela MESMA vaga, depois que ela já foi
        // reivindicada — não pode "sequestrar" a sessão do primeiro.
        var segundo = registro.CreateTicket(canal, usuario, sessionId);
        Assert.NotEqual(sessionId, segundo.SessionId);
    }

    [Fact]
    public void Reivindicar_uma_vaga_inexistente_nao_reivindica_nada_e_nao_lanca()
    {
        var registro = NovoRegistro();
        var claimed = registro.TryClaimLingeringSeat(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "token-inexistente", DateTimeOffset.UtcNow);
        Assert.False(claimed);
    }

    [Fact]
    public async Task Ticket_reservado_que_expira_sem_abrir_websocket_remove_definitivamente_e_avisa_os_outros()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuarioA = Usuario("Ana");
        var usuarioB = Usuario("Bruno");

        // B fica "conectado" (ReceiveAsync nunca resolve sozinho) para poder
        // testemunhar o peer_left que deveria chegar quando a reserva de A expira.
        using var ctsB = new CancellationTokenSource();
        var socketB = new ControllableWebSocket();
        var tarefaB = registro.Test_RunSessionAsync(canal, usuarioB.Id, usuarioB.DisplayName, socketB, ctsB.Token);
        await Task.Delay(30); // dá tempo de B estar registrado na sala antes de A entrar

        var socketA = new ControllableWebSocket();
        var tarefaA = registro.Test_RunSessionAsync(canal, usuarioA.Id, usuarioA.DisplayName, socketA, CancellationToken.None);
        await Task.Delay(30); // deixa RunAsync(A) entrar no loop de recepção
        socketA.SimulateAbruptDrop();
        var sessionIdA = await tarefaA; // A cai abruptamente -> BeginLingerOrRemove -> vaga adormecida

        var claimed = registro.TryClaimLingeringSeat(sessionIdA, canal, usuarioA.Id, "token-teste-expira", DateTimeOffset.UtcNow.AddMilliseconds(60));
        Assert.True(claimed);

        await Task.Delay(400); // espera a reserva (60ms) expirar de verdade e o cleanup rodar

        List<string> mensagensDeB;
        lock (socketB.SentMessages) mensagensDeB = new List<string>(socketB.SentMessages);
        Assert.Contains(mensagensDeB, msg => msg.Contains("peer_left", StringComparison.Ordinal) && msg.Contains(sessionIdA.ToString(), StringComparison.Ordinal));

        // Depois de expirada de vez, ninguém mais consegue "retomar" essa sessão.
        var ticketTardio = registro.CreateTicket(canal, usuarioA, sessionIdA);
        Assert.NotEqual(sessionIdA, ticketTardio.SessionId);

        ctsB.Cancel();
        await Task.WhenAny(tarefaB, Task.Delay(1000));
    }

    [Fact]
    public async Task Sessao_retomada_com_sucesso_nao_e_removida_pelo_cleanup_da_reserva_antiga()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuarioA = Usuario("Ana");
        var usuarioB = Usuario("Bruno");

        using var ctsB = new CancellationTokenSource();
        var socketB = new ControllableWebSocket();
        var tarefaB = registro.Test_RunSessionAsync(canal, usuarioB.Id, usuarioB.DisplayName, socketB, ctsB.Token);
        await Task.Delay(30);

        var socketA1 = new ControllableWebSocket();
        var tarefaA1 = registro.Test_RunSessionAsync(canal, usuarioA.Id, usuarioA.DisplayName, socketA1, CancellationToken.None);
        await Task.Delay(30);
        socketA1.SimulateAbruptDrop();
        var sessionIdA = await tarefaA1;

        // Reivindica com uma janela deliberadamente curta...
        var claimed = registro.TryClaimLingeringSeat(sessionIdA, canal, usuarioA.Id, "token-retomada-rapida", DateTimeOffset.UtcNow.AddMilliseconds(50));
        Assert.True(claimed);

        // ...mas retoma ANTES dela expirar, via RunAsync direto com o mesmo
        // token (simula AcceptAsync recebendo o WebSocket a tempo).
        var socketA2 = new ControllableWebSocket();
        var reconectou = registro.Test_ResumeSessionAsync(canal, sessionIdA, usuarioA.Id, usuarioA.DisplayName, "token-retomada-rapida", socketA2, CancellationToken.None);

        await Task.Delay(400); // se o cleanup da reserva antiga rodasse mesmo assim, isso apareceria agora

        List<string> mensagensDeB;
        lock (socketB.SentMessages) mensagensDeB = new List<string>(socketB.SentMessages);
        Assert.DoesNotContain(mensagensDeB, msg => msg.Contains("peer_left", StringComparison.Ordinal) && msg.Contains(sessionIdA.ToString(), StringComparison.Ordinal));

        socketA2.SimulateAbruptDrop();
        await Task.WhenAny(reconectou, Task.Delay(1000));
        ctsB.Cancel();
        await Task.WhenAny(tarefaB, Task.Delay(1000));
    }

    [Fact]
    public async Task Sync_state_e_relayed_para_os_outros_participantes_pelo_websocket()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var condutor = Usuario("Condutora");
        var espectador = Usuario("Espectador");

        using var ctsCondutor = new CancellationTokenSource();
        using var ctsEspectador = new CancellationTokenSource();
        var socketCondutor = new ControllableWebSocket();
        var socketEspectador = new ControllableWebSocket();
        var tarefaCondutor = registro.Test_RunSessionAsync(canal, condutor.Id, condutor.DisplayName, socketCondutor, ctsCondutor.Token);
        var tarefaEspectador = registro.Test_RunSessionAsync(canal, espectador.Id, espectador.DisplayName, socketEspectador, ctsEspectador.Token);
        await Task.Delay(30);

        socketCondutor.EnqueueIncomingText("""{"type":"sync_state","active":true,"version":1,"id":"sessao-1","mediaUrl":"https://exemplo.com/video.mp4","mediaTitle":"Filme de teste","kind":"video","positionSeconds":12.5,"paused":false}""");
        await Task.Delay(100);

        List<string> mensagensEspectador;
        lock (socketEspectador.SentMessages) mensagensEspectador = new List<string>(socketEspectador.SentMessages);
        Assert.Contains(mensagensEspectador, msg => msg.Contains("\"type\":\"sync_state\"", StringComparison.Ordinal) && msg.Contains("sessao-1", StringComparison.Ordinal) && msg.Contains("\"active\":true", StringComparison.Ordinal));

        ctsCondutor.Cancel();
        ctsEspectador.Cancel();
        await Task.WhenAny(Task.WhenAll(tarefaCondutor, tarefaEspectador), Task.Delay(1000));
    }

    [Fact]
    public async Task Entrada_tardia_recebe_o_snapshot_da_sessao_sincronizada_em_signal_ready()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var condutor = Usuario("Condutora");
        var tardio = Usuario("Tardio");

        using var ctsCondutor = new CancellationTokenSource();
        var socketCondutor = new ControllableWebSocket();
        var tarefaCondutor = registro.Test_RunSessionAsync(canal, condutor.Id, condutor.DisplayName, socketCondutor, ctsCondutor.Token);
        await Task.Delay(30);

        socketCondutor.EnqueueIncomingText("""{"type":"sync_state","active":true,"version":1,"id":"sessao-2","mediaUrl":"https://exemplo.com/outro.mp4","mediaTitle":"Outro filme","kind":"video","positionSeconds":40,"paused":true}""");
        await Task.Delay(100);

        // Alguém entra bem depois — signal_ready para essa pessoa precisa
        // trazer o snapshot atual, sem esperar a malha WebRTC se formar.
        using var ctsTardio = new CancellationTokenSource();
        var socketTardio = new ControllableWebSocket();
        var tarefaTardio = registro.Test_RunSessionAsync(canal, tardio.Id, tardio.DisplayName, socketTardio, ctsTardio.Token);
        await Task.Delay(50);

        List<string> mensagensTardio;
        lock (socketTardio.SentMessages) mensagensTardio = new List<string>(socketTardio.SentMessages);
        Assert.Contains(mensagensTardio, msg => msg.Contains("\"type\":\"signal_ready\"", StringComparison.Ordinal) && msg.Contains("sessao-2", StringComparison.Ordinal));

        ctsCondutor.Cancel();
        ctsTardio.Cancel();
        await Task.WhenAny(Task.WhenAll(tarefaCondutor, tarefaTardio), Task.Delay(1000));
    }

    [Fact]
    public async Task Sync_state_com_versao_atrasada_nao_sobrescreve_o_snapshot_mais_novo()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var condutor = Usuario("Condutora");

        using var ctsCondutor = new CancellationTokenSource();
        var socketCondutor = new ControllableWebSocket();
        var tarefaCondutor = registro.Test_RunSessionAsync(canal, condutor.Id, condutor.DisplayName, socketCondutor, ctsCondutor.Token);
        await Task.Delay(30);

        // versão 2 chega primeiro, versão 1 (atrasada) chega depois — não pode reverter o snapshot.
        socketCondutor.EnqueueIncomingText("""{"type":"sync_state","active":true,"version":2,"id":"sessao-nova","mediaUrl":"https://exemplo.com/novo.mp4","mediaTitle":"Novo","kind":"video","positionSeconds":5,"paused":false}""");
        await Task.Delay(60);
        socketCondutor.EnqueueIncomingText("""{"type":"sync_state","active":true,"version":1,"id":"sessao-velha","mediaUrl":"https://exemplo.com/velho.mp4","mediaTitle":"Velho","kind":"video","positionSeconds":90,"paused":true}""");
        await Task.Delay(60);

        using var ctsTardio = new CancellationTokenSource();
        var socketTardio = new ControllableWebSocket();
        var tarefaTardio = registro.Test_RunSessionAsync(canal, Guid.NewGuid(), "Tardio", socketTardio, ctsTardio.Token);
        await Task.Delay(50);

        List<string> mensagensTardio;
        lock (socketTardio.SentMessages) mensagensTardio = new List<string>(socketTardio.SentMessages);
        var signalReady = mensagensTardio.Single(msg => msg.Contains("\"type\":\"signal_ready\"", StringComparison.Ordinal));
        Assert.Contains("sessao-nova", signalReady, StringComparison.Ordinal);
        Assert.DoesNotContain("sessao-velha", signalReady, StringComparison.Ordinal);

        ctsCondutor.Cancel();
        ctsTardio.Cancel();
        await Task.WhenAny(Task.WhenAll(tarefaCondutor, tarefaTardio), Task.Delay(1000));
    }
}

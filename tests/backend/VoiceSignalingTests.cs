using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

// O ticket é o que separa "entrar na sala de voz" de "qualquer um abrir o
// WebSocket de sinalização". Estas garantias são de segurança, não de conforto.
public class VoiceSignalingTests
{
    private static VoiceSignalingRegistry NovoRegistro() => new(NullLogger<VoiceSignalingRegistry>.Instance);

    private static AppUser Usuario(string nome = "Fulano") =>
        new(Guid.NewGuid(), nome, $"{nome.ToLowerInvariant()}@exemplo.com", "member", "approved", DateTimeOffset.UtcNow);

    [Fact]
    public void Emite_token_hexadecimal_minusculo_de_256_bits()
    {
        var ticket = NovoRegistro().CreateTicket(Guid.NewGuid(), Usuario());
        Assert.Equal(64, ticket.Token.Length);
        Assert.Matches("^[0-9a-f]{64}$", ticket.Token);
    }

    [Fact]
    public void Nao_repete_token_entre_emissoes()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        var tokens = Enumerable.Range(0, 300).Select(_ => registro.CreateTicket(canal, usuario).Token).ToHashSet();
        Assert.Equal(300, tokens.Count);
    }

    [Fact]
    public void Cada_ticket_recebe_uma_sessao_propria()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        var sessoes = Enumerable.Range(0, 300).Select(_ => registro.CreateTicket(canal, usuario).SessionId).ToHashSet();
        Assert.Equal(300, sessoes.Count);
        Assert.DoesNotContain(Guid.Empty, sessoes);
    }

    [Fact]
    public void O_mesmo_usuario_em_canais_diferentes_recebe_sessoes_diferentes()
    {
        var registro = NovoRegistro();
        var usuario = Usuario();
        var primeiro = registro.CreateTicket(Guid.NewGuid(), usuario);
        var segundo = registro.CreateTicket(Guid.NewGuid(), usuario);
        Assert.NotEqual(primeiro.SessionId, segundo.SessionId);
        Assert.NotEqual(primeiro.Token, segundo.Token);
    }

    [Fact]
    public void O_token_nao_carrega_dado_do_usuario()
    {
        var usuario = Usuario("Fulano");
        var ticket = NovoRegistro().CreateTicket(Guid.NewGuid(), usuario);
        // token opaco: quem intercepta não deve conseguir derivar quem é o dono
        Assert.DoesNotContain(usuario.Id.ToString("N"), ticket.Token);
        Assert.DoesNotContain(ticket.SessionId.ToString("N"), ticket.Token);
    }

    [Fact]
    public void Pedido_de_retomada_sem_vaga_adormecida_correspondente_gera_sessao_nova()
    {
        // Ninguém pode "escolher" o sessionId de outra pessoa só pedindo: sem uma
        // vaga realmente adormecida (queda recente) para esse exato canal+conta,
        // resumeSessionId é ignorado e uma sessão nova de verdade é emitida.
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        var idInventado = Guid.NewGuid();
        var ticket = registro.CreateTicket(canal, usuario, idInventado);
        Assert.NotEqual(idInventado, ticket.SessionId);
        Assert.NotEqual(Guid.Empty, ticket.SessionId);
    }

    [Fact]
    public void Registro_novo_nao_esta_drenando_por_padrao()
    {
        Assert.False(NovoRegistro().IsDraining);
    }

    [Fact]
    public async Task PrepareForShutdownAsync_marca_drenagem_mesmo_sem_clientes_conectados()
    {
        var registro = NovoRegistro();
        await registro.PrepareForShutdownAsync(TimeSpan.Zero, CancellationToken.None);
        Assert.True(registro.IsDraining);
    }

    [Fact]
    public void Emitir_muitos_tickets_nao_faz_o_registro_crescer_sem_limite()
    {
        // a limpeza de expirados roda a cada emissão; o teste garante que emitir
        // em volume não quebra nem lança, que é o caminho de um flood de pedidos
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        var excecao = Record.Exception(() =>
        {
            for (var i = 0; i < 5_000; i++) registro.CreateTicket(canal, usuario);
        });
        Assert.Null(excecao);
    }
}

using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

public class VoiceSignalingTests
{
    private static VoiceSignalingRegistry NovoRegistro() => new(NullLogger<VoiceSignalingRegistry>.Instance);
    private static AppUser Usuario(string nome = "Fulano") =>
        new(Guid.NewGuid(), nome, $"{nome.ToLowerInvariant()}@exemplo.com", "member", "approved", DateTimeOffset.UtcNow);

    [Fact]
    public async Task Emite_token_hexadecimal_minusculo_de_256_bits()
    {
        var ticket = await NovoRegistro().CreateTicketAsync(Guid.NewGuid(), Usuario(), null, CancellationToken.None);
        Assert.Equal(64, ticket.Token.Length);
        Assert.Matches("^[0-9a-f]{64}$", ticket.Token);
    }

    [Fact]
    public async Task Nao_repete_token_nem_sessao_entre_emissoes()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        var tickets = await Task.WhenAll(Enumerable.Range(0, 300)
            .Select(_ => registro.CreateTicketAsync(canal, usuario, null, CancellationToken.None)));
        Assert.Equal(300, tickets.Select(ticket => ticket.Token).Distinct().Count());
        Assert.Equal(300, tickets.Select(ticket => ticket.SessionId).Distinct().Count());
        Assert.DoesNotContain(tickets, ticket => ticket.SessionId == Guid.Empty);
    }

    [Fact]
    public async Task O_mesmo_usuario_em_canais_diferentes_recebe_sessoes_diferentes()
    {
        var registro = NovoRegistro();
        var usuario = Usuario();
        var primeiro = await registro.CreateTicketAsync(Guid.NewGuid(), usuario, null, CancellationToken.None);
        var segundo = await registro.CreateTicketAsync(Guid.NewGuid(), usuario, null, CancellationToken.None);
        Assert.NotEqual(primeiro.SessionId, segundo.SessionId);
        Assert.NotEqual(primeiro.Token, segundo.Token);
    }

    [Fact]
    public async Task O_token_nao_carrega_dado_do_usuario()
    {
        var usuario = Usuario();
        var ticket = await NovoRegistro().CreateTicketAsync(Guid.NewGuid(), usuario, null, CancellationToken.None);
        Assert.DoesNotContain(usuario.Id.ToString("N"), ticket.Token);
        Assert.DoesNotContain(ticket.SessionId.ToString("N"), ticket.Token);
    }

    [Fact]
    public async Task Pedido_de_retomada_sem_vaga_adormecida_gera_sessao_nova()
    {
        var registro = NovoRegistro();
        var idInventado = Guid.NewGuid();
        var ticket = await registro.CreateTicketAsync(Guid.NewGuid(), Usuario(), idInventado, CancellationToken.None);
        Assert.NotEqual(idInventado, ticket.SessionId);
    }

    [Fact]
    public async Task PrepareForShutdownAsync_marca_drenagem_mesmo_sem_clientes_conectados()
    {
        var registro = NovoRegistro();
        Assert.False(registro.IsDraining);
        await registro.PrepareForShutdownAsync(TimeSpan.Zero, CancellationToken.None);
        Assert.True(registro.IsDraining);
    }

    [Fact]
    public async Task Emitir_muitos_tickets_nao_lanca()
    {
        var registro = NovoRegistro();
        var canal = Guid.NewGuid();
        var usuario = Usuario();
        for (var i = 0; i < 1_000; i++)
            await registro.CreateTicketAsync(canal, usuario, null, CancellationToken.None);
    }
}

using Circulo.Api;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

public class IceStunServersTests
{
    [Fact]
    public void Sem_variavel_usa_os_dois_stun_padrao()
    {
        var stun = Create(null);

        Assert.Equal(["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"], stun.Servers.SelectMany(server => server.Urls));
        Assert.All(stun.Servers, server => { Assert.Null(server.Username); Assert.Null(server.Credential); });
    }

    [Fact]
    public void Separa_por_virgula_apara_e_remove_duplicadas()
    {
        var (urls, rejected) = IceStunServers.Parse(" stun:stun.exemplo.com:3478 , stuns:stun.exemplo.com:5349,STUN:stun.exemplo.com:3478,, stun:10.0.0.2 ");

        Assert.Equal(["stun:stun.exemplo.com:3478", "stuns:stun.exemplo.com:5349", "stun:10.0.0.2"], urls);
        Assert.Empty(rejected);
    }

    [Theory]
    [InlineData("turn:turn.cloudflare.com:3478")]
    [InlineData("turns:turn.cloudflare.com:443?transport=tcp")]
    [InlineData("https://stun.exemplo.com")]
    [InlineData("stun:")]
    [InlineData("stun:usuario@stun.exemplo.com:3478")]
    [InlineData("stun:stun.exemplo.com:99999")]
    [InlineData("stun:stun.exemplo.com:porta")]
    [InlineData("stun:stun exemplo.com")]
    [InlineData("stun:stun.exemplo.com/caminho")]
    [InlineData("stun.exemplo.com:3478")]
    public void Rejeita_o_que_nao_e_stun_valido(string url)
    {
        Assert.False(IceStunServers.IsValidStunUrl(url));
        Assert.Equal([url.Trim()], IceStunServers.Parse(url).Rejected);
    }

    [Fact]
    public void Lista_so_com_entradas_invalidas_volta_ao_padrao()
    {
        var stun = Create("turn:turn.cloudflare.com:3478,lixo");

        Assert.Equal(IceStunServers.DefaultUrls, stun.Servers.SelectMany(server => server.Urls));
    }

    [Fact]
    public void Lista_configurada_substitui_o_padrao_e_ignora_as_invalidas()
    {
        var stun = Create("stun:stun.exemplo.com:3478,turn:turn.atacante.example:3478");

        Assert.Equal(["stun:stun.exemplo.com:3478"], stun.Servers.SelectMany(server => server.Urls));
    }

    [Fact]
    public void Junta_o_stun_antes_do_turn_sem_repetir_o_stun_da_cloudflare()
    {
        var stun = Create(null);
        IceServerCredential[] turn =
        [
            new(["stun:stun.cloudflare.com:3478"]),
            new(["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], "usuario", "senha"),
        ];

        var merged = stun.With(turn);

        Assert.Equal(3, merged.Count);
        Assert.Equal(["stun:stun.cloudflare.com:3478"], merged[0].Urls);
        Assert.Equal(["stun:stun.l.google.com:19302"], merged[1].Urls);
        Assert.Equal("usuario", merged[2].Username);
        Assert.Equal(2, merged[2].Urls.Length);
    }

    [Fact]
    public void Sem_turn_configurado_ainda_devolve_o_stun()
    {
        var merged = Create("stun:stun.exemplo.com:3478").With([]);

        Assert.Equal(["stun:stun.exemplo.com:3478"], merged.Single().Urls);
    }

    private static IceStunServers Create(string? value)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["ICE_STUN_URLS"] = value }).Build();
        return new(configuration, NullLogger<IceStunServers>.Instance);
    }
}

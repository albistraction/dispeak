using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public class ServerProfileRulesTests
{
    [Fact]
    public void Criar_so_com_nome_usa_a_cor_padrao_e_deixa_o_resto_vazio()
    {
        var profile = ServerProfileRules.Normalize("  Cinema de sexta  ", null, null, null, null);
        Assert.NotNull(profile);
        Assert.Equal("Cinema de sexta", profile!.Name);
        Assert.Null(profile.Description);
        Assert.Null(profile.IconUrl);
        Assert.Null(profile.BannerUrl);
        Assert.Equal(ServerProfileRules.DefaultAccent, profile.AccentColor);
    }

    [Fact]
    public void Perfil_completo_de_uma_vez_e_limpo_e_normalizado()
    {
        var profile = ServerProfileRules.Normalize("Cinema", "  Filmes toda sexta.  ", " https://cdn.exemplo.com/icone.png ", "https://cdn.exemplo.com/banner.webp", "#AB12CD");
        Assert.NotNull(profile);
        Assert.Equal("Filmes toda sexta.", profile!.Description);
        Assert.Equal("https://cdn.exemplo.com/icone.png", profile.IconUrl);
        Assert.Equal("https://cdn.exemplo.com/banner.webp", profile.BannerUrl);
        Assert.Equal("#ab12cd", profile.AccentColor);
    }

    [Fact]
    public void Campos_opcionais_em_branco_viram_nulos_e_cor_invalida_vira_a_padrao()
    {
        var profile = ServerProfileRules.Normalize("Cinema", "   ", "", " ", "vermelho");
        Assert.NotNull(profile);
        Assert.Null(profile!.Description);
        Assert.Null(profile.IconUrl);
        Assert.Null(profile.BannerUrl);
        Assert.Equal(ServerProfileRules.DefaultAccent, profile.AccentColor);
    }

    [Theory]
    [InlineData("A", null, null, null)]
    [InlineData("", null, null, null)]
    [InlineData("Cinema", null, "http://inseguro.com/icone.png", null)]
    [InlineData("Cinema", null, null, "javascript:alert(1)")]
    [InlineData("Cinema", null, "/caminho/relativo.png", null)]
    public void Rejeita_nome_curto_e_imagem_que_nao_e_https(string name, string? description, string? icon, string? banner)
    {
        Assert.Null(ServerProfileRules.Normalize(name, description, icon, banner, null));
    }

    [Fact]
    public void Rejeita_nome_longo_e_descricao_acima_de_280()
    {
        Assert.Null(ServerProfileRules.Normalize(new string('a', 61), null, null, null, null));
        Assert.Null(ServerProfileRules.Normalize("Cinema", new string('a', 281), null, null, null));
        Assert.NotNull(ServerProfileRules.Normalize(new string('a', 60), new string('a', 280), null, null, null));
    }

    [Fact]
    public void O_pedido_de_criacao_aceita_so_o_nome_como_antes()
    {
        var request = System.Text.Json.JsonSerializer.Deserialize<CreateServerRequest>("{\"name\":\"Cinema\"}", new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web));
        Assert.NotNull(request);
        Assert.Equal("Cinema", request!.Name);
        Assert.Null(request.IconUrl);
        Assert.Null(request.AccentColor);
    }
}

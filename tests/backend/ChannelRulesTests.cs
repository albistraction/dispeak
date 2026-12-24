using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public sealed class ChannelRulesTests
{
    [Theory]
    [InlineData("  Geral ", "geral")]
    [InlineData("Sala de Filmes", "sala de filmes")]
    [InlineData("ab", "ab")]
    public void NormalizeName_limpa_e_passa_para_minusculas(string raw, string expected) => Assert.Equal(expected, ChannelRules.NormalizeName(raw));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  a  ")]
    public void NormalizeName_recusa_nome_curto(string? raw) => Assert.Null(ChannelRules.NormalizeName(raw));

    [Fact]
    public void NormalizeName_respeita_o_limite_da_coluna()
    {
        Assert.NotNull(ChannelRules.NormalizeName(new string('a', 60)));
        Assert.Null(ChannelRules.NormalizeName(new string('a', 61)));
    }
}

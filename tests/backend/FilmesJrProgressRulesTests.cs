using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public class FilmesJrProgressRulesTests
{
    [Fact]
    public void Episodio_e_posicao_validos_sao_limpos_e_arredondados()
    {
        var values = FilmesJrProgressRules.Normalize("  serie-42  ", 2, 5, 1421.37, 2700.04);
        Assert.NotNull(values);
        Assert.Equal("serie-42", values!.TitleId);
        Assert.Equal(2, values.SeasonNumber);
        Assert.Equal(5, values.EpisodeNumber);
        Assert.Equal(1421.4, values.PositionSeconds);
        Assert.Equal(2700.0, values.DurationSeconds);
    }

    [Fact]
    public void Filme_nao_tem_temporada_nem_episodio()
    {
        var values = FilmesJrProgressRules.Normalize("filme", null, null, 60, null);
        Assert.NotNull(values);
        Assert.Null(values!.SeasonNumber);
        Assert.Null(values.EpisodeNumber);
        Assert.Null(values.DurationSeconds);
    }

    [Fact]
    public void Posicao_nunca_passa_da_duracao_conhecida()
    {
        var values = FilmesJrProgressRules.Normalize("filme", null, null, 7300, 7200);
        Assert.Equal(7200, values!.PositionSeconds);
    }

    [Fact]
    public void Duracao_invalida_vira_desconhecida_sem_recusar_o_progresso()
    {
        Assert.Null(FilmesJrProgressRules.Normalize("filme", null, null, 30, double.PositiveInfinity)!.DurationSeconds);
        Assert.Null(FilmesJrProgressRules.Normalize("filme", null, null, 30, 0)!.DurationSeconds);
    }

    [Theory]
    [InlineData(null, 1, 1, 10)]
    [InlineData("", 1, 1, 10)]
    [InlineData("   ", 1, 1, 10)]
    [InlineData("ok", -1, 1, 10)]
    [InlineData("ok", 1, 10_000, 10)]
    [InlineData("ok", 1, 1, -1)]
    [InlineData("ok", 1, 1, 90_000)]
    [InlineData("ok", 1, 1, double.NaN)]
    [InlineData("tab\tid", 1, 1, 10)]
    public void Valores_invalidos_sao_recusados(string? titleId, int? season, int? episode, double position)
    {
        Assert.Null(FilmesJrProgressRules.Normalize(titleId, season, episode, position, null));
    }

    [Fact]
    public void Identificador_longo_demais_e_recusado()
    {
        Assert.Null(FilmesJrProgressRules.Normalize(new string('a', FilmesJrProgressRules.MaxTitleIdLength + 1), null, null, 0, null));
        Assert.NotNull(FilmesJrProgressRules.Normalize(new string('a', FilmesJrProgressRules.MaxTitleIdLength), null, null, 0, null));
    }
}

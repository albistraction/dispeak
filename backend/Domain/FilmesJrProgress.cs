namespace Circulo.Api;

/// Progresso já limpo e validado de um título do catálogo FilmesJr numa sala (episódio + posição em segundos).
public sealed record FilmesJrProgressValues(string TitleId, int? SeasonNumber, int? EpisodeNumber, double PositionSeconds, double? DurationSeconds);

/// Regras do "continuar de onde parou" do catálogo FilmesJr. A posição é metadado de reprodução (o servidor nunca vê o
/// vídeo): quem conduz a sessão grava episódio e minuto a cada ~15 s. Puras para serem testadas sem banco — ver
/// tests/backend/FilmesJrProgressRulesTests.cs.
public static class FilmesJrProgressRules
{
    public const int MaxTitleIdLength = 160;
    public const int MaxEpisodeNumber = 9_999;
    /// Nenhum filme ou episódio passa de 24 h; acima disso o valor é lixo do player (duração infinita de ao vivo etc.).
    public const double MaxSeconds = 86_400;

    /// Identificador do título 1–160 (sem controle), temporada/episódio 0–9999 ou nenhum, posição 0–24 h e duração
    /// opcional 1 s–24 h; a posição nunca passa da duração conhecida. Devolve null quando algo é inválido.
    public static FilmesJrProgressValues? Normalize(string? titleId, int? seasonNumber, int? episodeNumber, double positionSeconds, double? durationSeconds)
    {
        var id = titleId?.Trim() ?? "";
        if (id.Length is < 1 or > MaxTitleIdLength || id.Any(char.IsControl)) return null;
        if (seasonNumber is < 0 or > MaxEpisodeNumber || episodeNumber is < 0 or > MaxEpisodeNumber) return null;
        if (!double.IsFinite(positionSeconds) || positionSeconds < 0 || positionSeconds > MaxSeconds) return null;
        double? duration = durationSeconds is { } value && double.IsFinite(value) && value >= 1 && value <= MaxSeconds ? value : null;
        var position = duration is { } known ? Math.Min(positionSeconds, known) : positionSeconds;
        return new FilmesJrProgressValues(id, seasonNumber, episodeNumber, Math.Round(position, 1), duration is null ? null : Math.Round(duration.Value, 1));
    }
}

namespace Circulo.Api;

/// Perfil de servidor já limpo e validado (nome, descrição, ícone, banner e
/// cor). Uma regra só para criar (POST /api/servers, que agora aceita o perfil
/// inteiro de uma vez) e editar (PATCH /api/servers/{id}).
public sealed record ServerProfileValues(string Name, string? Description, string? IconUrl, string? BannerUrl, string AccentColor);

public static class ServerProfileRules
{
    public const string DefaultAccent = "#1a76cb";

    public static bool ValidMediaUrl(string? raw) => Uri.TryCreate(raw, UriKind.Absolute, out var uri)
        && uri.Scheme == Uri.UriSchemeHttps && raw!.Length <= 2048;

    public static bool ValidAccent(string? raw) => raw is not null && System.Text.RegularExpressions.Regex.IsMatch(raw, "^#[0-9a-fA-F]{6}$");

    static string? CleanOptional(string? raw) => string.IsNullOrWhiteSpace(raw) ? null : raw.Trim();

    /// Nome 2–60, descrição até 280, ícone/banner só https (ou vazio); cor
    /// inválida/ausente vira a cor padrão. Devolve null quando algo é inválido.
    public static ServerProfileValues? Normalize(string? name, string? description, string? iconUrl, string? bannerUrl, string? accentColor)
    {
        var cleanName = name?.Trim() ?? "";
        var cleanDescription = CleanOptional(description);
        var icon = CleanOptional(iconUrl);
        var banner = CleanOptional(bannerUrl);
        if (cleanName.Length is < 2 or > 60 || (cleanDescription?.Length ?? 0) > 280) return null;
        if ((icon is not null && !ValidMediaUrl(icon)) || (banner is not null && !ValidMediaUrl(banner))) return null;
        return new ServerProfileValues(cleanName, cleanDescription, icon, banner, ValidAccent(accentColor) ? accentColor!.ToLowerInvariant() : DefaultAccent);
    }
}

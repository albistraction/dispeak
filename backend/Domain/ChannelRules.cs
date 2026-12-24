namespace Circulo.Api;

// Regras de nome de sala, iguais ao criar e ao renomear.
public static class ChannelRules
{
    public const int MinNameChars = 2;
    public const int MaxNameChars = 60;

    /// Nome pronto para gravar (sem espaço nas pontas, minúsculo) ou null se inválido.
    public static string? NormalizeName(string? raw)
    {
        var name = raw?.Trim().ToLowerInvariant() ?? "";
        return name.Length is < MinNameChars or > MaxNameChars ? null : name;
    }
}

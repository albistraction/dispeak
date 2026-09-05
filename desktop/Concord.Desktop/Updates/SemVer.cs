using System.Text.RegularExpressions;

namespace Concord.Desktop.Updates;

/// <summary>Comparação de versão semântica <c>major.minor.patch</c> — sem dependência externa,
/// suficiente para decidir "existe uma versão mais nova" e "atende à mínima exigida".</summary>
public readonly partial struct SemVer : IComparable<SemVer>
{
    public int Major { get; }
    public int Minor { get; }
    public int Patch { get; }

    public SemVer(int major, int minor, int patch)
    {
        Major = major; Minor = minor; Patch = patch;
    }

    public static bool TryParse(string? text, out SemVer version)
    {
        version = default;
        if (string.IsNullOrWhiteSpace(text)) return false;
        var match = VersionPattern().Match(text.Trim());
        if (!match.Success) return false;
        version = new SemVer(int.Parse(match.Groups[1].Value), int.Parse(match.Groups[2].Value), int.Parse(match.Groups[3].Value));
        return true;
    }

    public static SemVer Parse(string text) =>
        TryParse(text, out var version) ? version : throw new FormatException($"Versão inválida: '{text}'.");

    public int CompareTo(SemVer other)
    {
        var major = Major.CompareTo(other.Major);
        if (major != 0) return major;
        var minor = Minor.CompareTo(other.Minor);
        return minor != 0 ? minor : Patch.CompareTo(other.Patch);
    }

    public static bool operator <(SemVer a, SemVer b) => a.CompareTo(b) < 0;
    public static bool operator >(SemVer a, SemVer b) => a.CompareTo(b) > 0;
    public static bool operator <=(SemVer a, SemVer b) => a.CompareTo(b) <= 0;
    public static bool operator >=(SemVer a, SemVer b) => a.CompareTo(b) >= 0;

    public override string ToString() => $"{Major}.{Minor}.{Patch}";

    [GeneratedRegex(@"^v?(\d+)\.(\d+)\.(\d+)")]
    private static partial Regex VersionPattern();
}

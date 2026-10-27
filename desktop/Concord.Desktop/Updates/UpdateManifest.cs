using System.Text.Json.Serialization;

namespace Concord.Desktop.Updates;

/// <summary>Espelha o manifesto que o backend expõe em <c>/api/desktop/manifest</c>.</summary>
public sealed record UpdateManifest(
    [property: JsonPropertyName("version")] string Version,
    [property: JsonPropertyName("minimumVersion")] string MinimumVersion,
    [property: JsonPropertyName("downloadUrl")] string DownloadUrl,
    [property: JsonPropertyName("sha256")] string Sha256,
    [property: JsonPropertyName("mandatory")] bool Mandatory,
    [property: JsonPropertyName("publishedAt")] DateTimeOffset PublishedAt,
    [property: JsonPropertyName("feedUrl")] string? FeedUrl = null)
{
    /// <summary>Pasta do feed Velopack (<c>releases.win.json</c> + pacotes), resolvida em runtime pelo backend
    /// (<c>DESKTOP_FEED_URL</c>) — nunca hardcoded no app. Só https absoluto é aceito.</summary>
    public bool HasValidFeedUrl() =>
        Uri.TryCreate(FeedUrl, UriKind.Absolute, out var feed) && feed.Scheme == Uri.UriSchemeHttps;

    public bool IsNewerThan(string installedVersion) =>
        SemVer.TryParse(Version, out var latest) && SemVer.TryParse(installedVersion, out var installed) && latest > installed;

    public bool RequiresUpdateFrom(string installedVersion) =>
        SemVer.TryParse(MinimumVersion, out var minimum) && SemVer.TryParse(installedVersion, out var installed) && installed < minimum;

    public bool IsValidSha256() => Sha256.Length == 64 && Sha256.All(Uri.IsHexDigit);
}

public sealed record FrontendVersionInfo(
    [property: JsonPropertyName("version")] string Version,
    [property: JsonPropertyName("commit")] string? Commit,
    [property: JsonPropertyName("builtAt")] DateTimeOffset? BuiltAt);

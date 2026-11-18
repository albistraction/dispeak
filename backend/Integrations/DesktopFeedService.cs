using System.Text.Json;

namespace Circulo.Api;

// Manifesto do app desktop montado a partir do próprio feed do Velopack.
// Só existe UMA configuração, DESKTOP_FEED_URL (ex.:
// https://github.com/<dono>/<repo>/releases/latest/download/): versão, hash do
// pacote completo e link do instalador saem do releases.win.json publicado
// pelo `vpk pack`. Publicar uma versão nova = subir a release; nada muda no
// Railway. O binário nunca passa pelo backend.
public sealed class DesktopFeedService(HttpClient client, IConfiguration config, ILogger<DesktopFeedService> logger)
{
    private const string SetupFileName = "ConcordDesktop-win-Setup.exe";
    // App Linux (ADR 0007): o workflow desktop-release.yml anexa à mesma release
    // uma cópia com este nome fixo, para o link de "latest" nunca mudar.
    private const string LinuxArchiveFileName = "Dispeak-linux-x86_64.tar.gz";
    private static readonly TimeSpan CacheDuration = TimeSpan.FromMinutes(5);
    private readonly SemaphoreSlim _gate = new(1, 1);
    private (DesktopUpdateManifest? Manifest, DateTimeOffset FetchedAt)? _cache;

    public async Task<DesktopUpdateManifest?> GetManifestAsync(CancellationToken ct)
    {
        var feedUrl = FeedUrl();
        if (feedUrl is null) return null;
        if (_cache is { } cached && DateTimeOffset.UtcNow - cached.FetchedAt < CacheDuration) return cached.Manifest;

        await _gate.WaitAsync(ct);
        try
        {
            if (_cache is { } fresh && DateTimeOffset.UtcNow - fresh.FetchedAt < CacheDuration) return fresh.Manifest;
            var manifest = await FetchAsync(feedUrl, ct);
            _cache = (manifest, DateTimeOffset.UtcNow);
            return manifest;
        }
        finally { _gate.Release(); }
    }

    private string? FeedUrl()
    {
        var raw = config["DESKTOP_FEED_URL"];
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps) return null;
        return raw!.EndsWith('/') ? raw : raw + "/";
    }

    private async Task<DesktopUpdateManifest?> FetchAsync(string feedUrl, CancellationToken ct)
    {
        try
        {
            await using var stream = await client.GetStreamAsync(new Uri(new Uri(feedUrl), "releases.win.json"), ct);
            using var json = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            return FromFeed(json.RootElement, feedUrl, config["DESKTOP_MANDATORY"] == "true");
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or TaskCanceledException)
        {
            // Feed fora do ar não derruba nada: o app só não vê atualização nativa até a próxima consulta.
            logger.LogWarning(exception, "Não foi possível ler o feed do app desktop em {FeedUrl}", feedUrl);
            return null;
        }
    }

    /// <summary>Escolhe o pacote completo de maior versão do <c>releases.win.json</c>.</summary>
    public static DesktopUpdateManifest? FromFeed(JsonElement feed, string feedUrl, bool mandatory)
    {
        if (!feed.TryGetProperty("Assets", out var assets) || assets.ValueKind != JsonValueKind.Array) return null;
        (Version Parsed, string Text, string Sha256)? latest = null;
        foreach (var asset in assets.EnumerateArray())
        {
            if (asset.TryGetProperty("Type", out var type) && type.GetString() != "Full") continue;
            var text = asset.TryGetProperty("Version", out var v) ? v.GetString() : null;
            var sha = asset.TryGetProperty("SHA256", out var s) ? s.GetString() : null;
            if (text is null || sha is null || !Version.TryParse(text.Split('-', '+')[0], out var parsed)) continue;
            if (latest is null || parsed > latest.Value.Parsed) latest = (parsed, text, sha);
        }
        if (latest is not { } chosen) return null;
        return new DesktopUpdateManifest(
            chosen.Text,
            chosen.Text,
            feedUrl + SetupFileName,
            chosen.Sha256,
            Mandatory: mandatory,
            PublishedAt: DateTimeOffset.UtcNow,
            FeedUrl: feedUrl,
            LinuxDownloadUrl: feedUrl + LinuxArchiveFileName);
    }
}

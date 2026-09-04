using System.Text.Json;

namespace Circulo.Api;

public sealed record YouTubeVideo(string VideoId, string Title, string ChannelTitle, string ThumbnailUrl);
public sealed record YouTubeSearchResult(IReadOnlyList<YouTubeVideo> Results);

public sealed class YouTubeSearchService(HttpClient client, IConfiguration configuration, ILogger<YouTubeSearchService> logger)
{
    private readonly string? _apiKey = configuration["YOUTUBE_API_KEY"]?.Trim();
    public bool IsConfigured => !string.IsNullOrWhiteSpace(_apiKey);

    public async Task<YouTubeSearchResult?> SearchAsync(string query, CancellationToken ct)
    {
        if (!IsConfigured) return null;
        var path = $"search?part=snippet&type=video&maxResults=12&q={Uri.EscapeDataString(query)}&key={Uri.EscapeDataString(_apiKey!)}";
        using var response = await client.GetAsync(path, ct);
        if (!response.IsSuccessStatusCode)
        {
            logger.LogWarning("Busca de vídeos do YouTube falhou com status {Status}", response.StatusCode);
            return null;
        }
        await using var body = await response.Content.ReadAsStreamAsync(ct);
        using var json = await JsonDocument.ParseAsync(body, cancellationToken: ct);
        var results = new List<YouTubeVideo>();
        if (json.RootElement.TryGetProperty("items", out var items))
        {
            foreach (var item in items.EnumerateArray())
            {
                if (!item.TryGetProperty("id", out var idElement) || !idElement.TryGetProperty("videoId", out var videoIdElement)) continue;
                var videoId = videoIdElement.GetString();
                if (string.IsNullOrWhiteSpace(videoId) || !item.TryGetProperty("snippet", out var snippet)) continue;
                var thumbnailUrl = ThumbnailUrl(snippet);
                if (thumbnailUrl is null) continue;
                var title = snippet.TryGetProperty("title", out var titleElement) ? titleElement.GetString() : null;
                var channelTitle = snippet.TryGetProperty("channelTitle", out var channelElement) ? channelElement.GetString() : null;
                results.Add(new(videoId, title ?? "Vídeo do YouTube", channelTitle ?? "", thumbnailUrl));
            }
        }
        return new(results);
    }

    private static string? ThumbnailUrl(JsonElement snippet)
    {
        if (!snippet.TryGetProperty("thumbnails", out var thumbnails)) return null;
        foreach (var size in new[] { "medium", "default", "high" })
        {
            if (!thumbnails.TryGetProperty(size, out var thumb) || !thumb.TryGetProperty("url", out var url)) continue;
            var value = url.GetString();
            if (Uri.TryCreate(value, UriKind.Absolute, out var parsed) && parsed.Scheme == Uri.UriSchemeHttps) return value;
        }
        return null;
    }
}

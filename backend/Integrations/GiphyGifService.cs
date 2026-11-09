using System.Text.Json;

namespace Circulo.Api;

public sealed record GiphyGif(string Id, string Url, string PreviewUrl, string Description);
public sealed record GiphyGifSearch(IReadOnlyList<GiphyGif> Results, string? Next);

public sealed class GiphyGifService(HttpClient client, IConfiguration configuration)
{
    private readonly string? _apiKey = configuration["GIPHY_API_KEY"]?.Trim();
    public bool IsConfigured => !string.IsNullOrWhiteSpace(_apiKey);

    public Task<GiphyGifSearch?> SearchAsync(string query, string? position, CancellationToken ct) =>
        RequestAsync("v2/search", query, position, ct);

    public Task<GiphyGifSearch?> FeaturedAsync(CancellationToken ct) =>
        RequestAsync("v2/featured", null, null, ct);

    private async Task<GiphyGifSearch?> RequestAsync(string endpoint, string? query, string? position, CancellationToken ct)
    {
        if (!IsConfigured) return null;
        var path = $"{endpoint}?key={Uri.EscapeDataString(_apiKey!)}&client_key=concord_chat&limit=18&country=BR&locale=pt_BR&contentfilter=medium&media_filter=gif,tinygif";
        if (!string.IsNullOrWhiteSpace(query)) path += $"&q={Uri.EscapeDataString(query)}";
        if (!string.IsNullOrWhiteSpace(position)) path += $"&pos={Uri.EscapeDataString(position)}";

        using var response = await client.GetAsync(path, ct);
        if (!response.IsSuccessStatusCode) return null;
        await using var body = await response.Content.ReadAsStreamAsync(ct);
        using var json = await JsonDocument.ParseAsync(body, cancellationToken: ct);
        var results = new List<GiphyGif>();
        if (json.RootElement.TryGetProperty("results", out var items))
        {
            foreach (var item in items.EnumerateArray())
            {
                if (!item.TryGetProperty("id", out var id) || !item.TryGetProperty("media_formats", out var formats)) continue;
                var url = MediaUrl(formats, "gif");
                var preview = MediaUrl(formats, "tinygif") ?? url;
                if (url is null || preview is null) continue;
                var description = item.TryGetProperty("content_description", out var text) ? text.GetString() : null;
                results.Add(new(id.GetString() ?? Guid.NewGuid().ToString("N"), url, preview, description ?? "GIF do Giphy"));
            }
        }
        var next = json.RootElement.TryGetProperty("next", out var nextValue) ? nextValue.GetString() : null;
        return new(results, next);
    }

    private static string? MediaUrl(JsonElement formats, string name)
    {
        if (!formats.TryGetProperty(name, out var format) || !format.TryGetProperty("url", out var url)) return null;
        var value = url.GetString();
        return Uri.TryCreate(value, UriKind.Absolute, out var parsed) && parsed.Scheme == Uri.UriSchemeHttps ? value : null;
    }
}

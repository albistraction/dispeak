using System.Text.Json;

namespace Circulo.Api;

public sealed record MyInstantsSound(string Id, string Title, string Mp3Url);
public sealed record MyInstantsSearchResult(IReadOnlyList<MyInstantsSound> Results, int Page, bool HasNext);

// API pública não-oficial do MyInstants (github.com/abdipr/myinstants-api),
// sem chave/credencial — por isso não existe IsConfigured aqui como em
// GiphyGifService/YouTubeSearchService (ambos dependem de uma chave externa).
public sealed class MyInstantsService(HttpClient client, ILogger<MyInstantsService> logger)
{
    public Task<MyInstantsSearchResult?> SearchAsync(string query, int page, CancellationToken ct) =>
        RequestAsync($"search?q={Uri.EscapeDataString(query)}&page={page}", ct);

    public Task<MyInstantsSearchResult?> TrendingAsync(int page, CancellationToken ct) =>
        RequestAsync($"trending?page={page}", ct);

    private async Task<MyInstantsSearchResult?> RequestAsync(string path, CancellationToken ct)
    {
        using var response = await client.GetAsync(path, ct);
        if (!response.IsSuccessStatusCode)
        {
            logger.LogWarning("Busca de sons do MyInstants falhou com status {Status}", response.StatusCode);
            return null;
        }
        await using var body = await response.Content.ReadAsStreamAsync(ct);
        using var json = await JsonDocument.ParseAsync(body, cancellationToken: ct);
        var results = new List<MyInstantsSound>();
        if (json.RootElement.TryGetProperty("data", out var items))
        {
            foreach (var item in items.EnumerateArray())
            {
                if (!item.TryGetProperty("id", out var idElement) || !item.TryGetProperty("title", out var titleElement)) continue;
                var mp3Url = Mp3Url(item);
                if (mp3Url is null) continue;
                var id = idElement.GetString();
                var title = titleElement.GetString();
                if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(title)) continue;
                results.Add(new(id, title, mp3Url));
            }
        }
        var page = json.RootElement.TryGetProperty("page", out var pageElement) && pageElement.TryGetInt32(out var pageValue) ? pageValue : 1;
        var hasNext = json.RootElement.TryGetProperty("has_next", out var hasNextElement) && hasNextElement.ValueKind == JsonValueKind.True;
        return new(results, page, hasNext);
    }

    private static string? Mp3Url(JsonElement item)
    {
        if (!item.TryGetProperty("mp3", out var mp3Element)) return null;
        var value = mp3Element.GetString();
        return Uri.TryCreate(value, UriKind.Absolute, out var parsed) && parsed.Scheme == Uri.UriSchemeHttps ? value : null;
    }
}

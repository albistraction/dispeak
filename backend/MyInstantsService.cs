using System.Text.RegularExpressions;
using HtmlAgilityPack;

namespace Circulo.Api;

public sealed record MyInstantsSound(string Id, string Title, string Mp3Url);
public sealed record MyInstantsSearchResult(IReadOnlyList<MyInstantsSound> Results, int Page, bool HasNext);

// MyInstants não tem API pública/JSON. O wrapper de terceiro que existia
// antes (github.com/abdipr/myinstants-api) ficou indisponível
// (DEPLOYMENT_PAUSED na Vercel) — por isso este serviço lê o HTML
// renderizado pelo próprio servidor myinstants.com, igual ao que aquele
// wrapper fazia internamente (PHP + simple_html_dom). Estrutura confirmada
// por inspeção direta da página real (2026-10-16): cada som é um
// `<div class="instant">` com um `<button class="small-button"
// onclick="play('/media/sounds/<slug>.mp3', 'loader-<id>', '<slug>')">` e um
// `<a class="instant-link link-secondary" href="/en/instant/<slug>/">Título</a>`
// — sem chave/credencial, igual à API antiga.
public sealed class MyInstantsService(HttpClient client, ILogger<MyInstantsService> logger)
{
    // Observado empiricamente (2026-10-16): tanto /en/search/ quanto
    // /en/trending/<região>/ devolvem até 36 resultados por página, sem
    // nenhum campo de "total"/"has_next" (a paginação real do site é
    // scroll infinito via JS, não uma API com esse metadado). Heurística:
    // uma página "cheia" sugere que pode haver mais; uma página mais curta
    // é o fim da lista. Dá uma margem abaixo de 36 pra não falhar por uma
    // variação pequena no tamanho real da página.
    private const int FullPageThreshold = 30;

    public Task<MyInstantsSearchResult?> SearchAsync(string query, int page, CancellationToken ct) =>
        RequestAsync($"en/search/?name={Uri.EscapeDataString(query)}&page={page}", page, ct);

    // Região fixa ("us") por simplicidade/determinismo — o site geodetecta
    // a região pelo IP quando você visita a home sem path, mas fixar evita
    // depender de onde o container do Railway está e dá o mesmo resultado
    // pra todo mundo.
    public Task<MyInstantsSearchResult?> TrendingAsync(int page, CancellationToken ct) =>
        RequestAsync($"en/trending/us/?page={page}", page, ct);

    private async Task<MyInstantsSearchResult?> RequestAsync(string path, int page, CancellationToken ct)
    {
        HttpResponseMessage response;
        try
        {
            response = await client.GetAsync(path, ct);
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException)
        {
            logger.LogWarning(error, "Busca de sons do MyInstants falhou (rede/timeout)");
            return null;
        }
        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("Busca de sons do MyInstants falhou com status {Status}", response.StatusCode);
                return null;
            }
            var html = await response.Content.ReadAsStringAsync(ct);
            var results = ParseInstants(html);
            return new MyInstantsSearchResult(results, page, results.Count >= FullPageThreshold);
        }
    }

    private static readonly Regex PlayOnClick = new(@"play\('([^']+)'", RegexOptions.Compiled);

    private static List<MyInstantsSound> ParseInstants(string html)
    {
        var doc = new HtmlDocument();
        doc.LoadHtml(html);
        var results = new List<MyInstantsSound>();
        var nodes = doc.DocumentNode.SelectNodes("//div[@class='instant']");
        if (nodes is null) return results;

        foreach (var node in nodes)
        {
            var button = node.SelectSingleNode(".//button[contains(@class,'small-button')]");
            var onClick = button?.GetAttributeValue("onclick", null);
            var mp3Match = onClick is null ? null : PlayOnClick.Match(onClick);
            if (mp3Match is null || !mp3Match.Success) continue;
            var mp3Path = mp3Match.Groups[1].Value;

            var link = node.SelectSingleNode(".//a[contains(@class,'instant-link')]");
            var title = link?.InnerText is null ? null : HtmlEntity.DeEntitize(link.InnerText).Trim();
            if (string.IsNullOrWhiteSpace(title)) continue;

            var slug = ExtractSlug(link?.GetAttributeValue("href", null)) ?? mp3Path;
            var mp3Url = $"https://www.myinstants.com{mp3Path}";
            if (!Uri.TryCreate(mp3Url, UriKind.Absolute, out var parsed) || parsed.Scheme != Uri.UriSchemeHttps) continue;

            results.Add(new MyInstantsSound(slug, title, mp3Url));
        }
        return results;
    }

    // "/en/instant/<slug>/" -> "<slug>".
    private static string? ExtractSlug(string? href)
    {
        if (string.IsNullOrWhiteSpace(href)) return null;
        var trimmed = href.Trim('/');
        var lastSegment = trimmed.Split('/').LastOrDefault();
        return string.IsNullOrWhiteSpace(lastSegment) ? null : lastSegment;
    }
}

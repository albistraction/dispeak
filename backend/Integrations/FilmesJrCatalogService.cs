using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace Circulo.Api;

public sealed record FilmesJrPlayback(
    string Label,
    string? Name,
    string Url,
    string? BackupUrl,
    int? SeasonNumber,
    int? EpisodeNumber,
    int? DurationMinutes,
    string? ImageUrl
);

public sealed record FilmesJrTitle(
    string Id,
    string Name,
    int? Year,
    bool IsSeries,
    string? ImageUrl,
    string? BackdropUrl,
    string? Description,
    IReadOnlyList<string> Genres,
    IReadOnlyList<string> StreamingProviders,
    IReadOnlyList<FilmesJrPlayback> Playbacks
);

public sealed record FilmesJrSearchResult(IReadOnlyList<FilmesJrTitle> Results);

/// <summary>
/// Adaptador server-to-server para a API particular FilmesJr. As credenciais e
/// o Bearer nunca saem do backend do Concord; o navegador recebe somente o
/// catálogo normalizado e a URL de reprodução que precisa carregar no player.
/// </summary>
public sealed class FilmesJrCatalogService(HttpClient client, IConfiguration configuration, ILogger<FilmesJrCatalogService> logger)
{
    private readonly Uri? _baseUri = ValidBaseUri(configuration["FILMESJR_API_URL"]);
    private readonly string? _email = configuration["FILMESJR_EMAIL"]?.Trim();
    private readonly string? _password = configuration["FILMESJR_PASSWORD"];
    private readonly SemaphoreSlim _authGate = new(1, 1);
    private string? _accessToken;
    private string? _refreshToken;
    private DateTimeOffset _accessTokenValidUntil;

    public bool IsConfigured => _baseUri is not null && !string.IsNullOrWhiteSpace(_email) && !string.IsNullOrWhiteSpace(_password);

    public async Task<FilmesJrSearchResult?> SearchAsync(string query, CancellationToken ct)
    {
        if (!IsConfigured) return null;
        try
        {
            var encoded = Uri.EscapeDataString(query);
            using var response = await SendAuthorizedAsync(
                () => new HttpRequestMessage(HttpMethod.Get, new Uri(_baseUri!, $"browse/search/{encoded}?page=1")), ct);
            if (response is null) return null;
            if (response.IsSuccessStatusCode)
            {
                var live = await ParseSearchAsync(response, ct);
                if (live.Results.Count > 0) return live;
            }
            using var fallback = await SendAuthorizedAsync(
                () => new HttpRequestMessage(HttpMethod.Get, new Uri(_baseUri!, $"catalog/titles/search/{encoded}?page=1&pageSize=18")), ct);
            return fallback?.IsSuccessStatusCode == true ? await ParseSearchAsync(fallback, ct) : null;
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or NotSupportedException)
        {
            logger.LogWarning(exception, "Falha ao buscar na API FilmesJr");
            return null;
        }
    }

    public async Task<FilmesJrSearchResult?> BrowseAsync(CancellationToken ct)
    {
        if (!IsConfigured) return null;
        try
        {
            var live = await BrowseLiveAsync(ct);
            if (live?.Results.Count > 0) return live;
            using var fallback = await SendAuthorizedAsync(
                () => new HttpRequestMessage(HttpMethod.Get, new Uri(_baseUri!, "catalog/titles?page=1&pageSize=18")), ct);
            return fallback?.IsSuccessStatusCode == true ? await ParseSearchAsync(fallback, ct) : null;
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or NotSupportedException)
        {
            logger.LogWarning(exception, "Falha ao abrir o catálogo da API FilmesJr");
            return null;
        }
    }

    private async Task<FilmesJrSearchResult?> BrowseLiveAsync(CancellationToken ct)
    {
        try
        {
            using var genresResponse = await SendAuthorizedAsync(
                () => new HttpRequestMessage(HttpMethod.Get, new Uri(_baseUri!, "browse/genres")), ct);
            if (genresResponse?.IsSuccessStatusCode != true) return null;
            await using var genresBody = await genresResponse.Content.ReadAsStreamAsync(ct);
            using var genresJson = await JsonDocument.ParseAsync(genresBody, cancellationToken: ct);
            var tagId = FindItems(genresJson.RootElement)
                .Where(item => string.Equals(ReadString(item, "groupName", "group_name"), "Filmes", StringComparison.OrdinalIgnoreCase))
                .Select(item => ReadInt(item, "tagId", "tag_id", "id"))
                .FirstOrDefault(id => id is not null);
            if (tagId is null) return null;

            using var itemsResponse = await SendAuthorizedAsync(
                () => new HttpRequestMessage(HttpMethod.Get, new Uri(_baseUri!, $"browse/genres/{tagId}/items?page=1&pageSize=18")), ct);
            return itemsResponse?.IsSuccessStatusCode == true ? await ParseSearchAsync(itemsResponse, ct) : null;
        }
        catch (TaskCanceledException exception) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(exception, "A navegação ao vivo da API FilmesJr excedeu o tempo limite; usando catálogo persistido");
            return null;
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or NotSupportedException)
        {
            logger.LogWarning(exception, "Falha na navegação ao vivo da API FilmesJr; usando catálogo persistido");
            return null;
        }
    }

    public async Task<FilmesJrTitle?> GetTitleAsync(string id, CancellationToken ct)
    {
        if (!IsConfigured) return null;
        try
        {
            var encodedId = Uri.EscapeDataString(id);
            using var response = await SendAuthorizedAsync(
                () => new HttpRequestMessage(HttpMethod.Get, new Uri(_baseUri!, $"browse/titles/{encodedId}")), ct);
            if (response?.IsSuccessStatusCode == true) return await ParseTitleAsync(response, id, ct);
            if (!Guid.TryParse(id, out _)) return null;

            using var persistedResponse = await SendAuthorizedAsync(
                () => new HttpRequestMessage(HttpMethod.Get, new Uri(_baseUri!, $"catalog/titles/{encodedId}")), ct);
            return persistedResponse?.IsSuccessStatusCode == true
                ? await ParseTitleAsync(persistedResponse, id, ct)
                : null;
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or NotSupportedException)
        {
            logger.LogWarning(exception, "Falha ao carregar título da API FilmesJr");
            return null;
        }
    }

    private async Task<FilmesJrTitle?> ParseTitleAsync(HttpResponseMessage response, string fallbackId, CancellationToken ct)
    {
        await using var body = await response.Content.ReadAsStreamAsync(ct);
        using var json = await JsonDocument.ParseAsync(body, cancellationToken: ct);
        return NormalizeTitle(Unwrap(json.RootElement), fallbackId, _baseUri);
    }

    private async Task<HttpResponseMessage?> SendAuthorizedAsync(Func<HttpRequestMessage> requestFactory, CancellationToken ct)
    {
        if (!await AuthenticateAsync(force: false, ct)) return null;
        var response = await SendWithCurrentTokenAsync(requestFactory(), ct);
        if (response.StatusCode != HttpStatusCode.Unauthorized) return response;

        response.Dispose();
        if (!await AuthenticateAsync(force: true, ct)) return null;
        return await SendWithCurrentTokenAsync(requestFactory(), ct);
    }

    private async Task<HttpResponseMessage> SendWithCurrentTokenAsync(HttpRequestMessage request, CancellationToken ct)
    {
        using (request)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _accessToken);
            return await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        }
    }

    private async Task<bool> AuthenticateAsync(bool force, CancellationToken ct)
    {
        if (!force && !string.IsNullOrWhiteSpace(_accessToken) && _accessTokenValidUntil > DateTimeOffset.UtcNow) return true;
        await _authGate.WaitAsync(ct);
        try
        {
            if (!force && !string.IsNullOrWhiteSpace(_accessToken) && _accessTokenValidUntil > DateTimeOffset.UtcNow) return true;
            _accessToken = null;
            if (!string.IsNullOrWhiteSpace(_refreshToken)
                && await RequestTokenAsync("auth/refresh", new { refreshToken = _refreshToken }, "refresh", ct)) return true;
            _refreshToken = null;
            return await RequestTokenAsync("auth/login", new { email = _email, password = _password }, "login", ct);
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException or NotSupportedException)
        {
            logger.LogWarning(exception, "Não foi possível autenticar na API FilmesJr");
            return false;
        }
        finally
        {
            _authGate.Release();
        }
    }

    private async Task<bool> RequestTokenAsync(string route, object payload, string operation, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(_baseUri!, route)) { Content = JsonContent.Create(payload) };
        using var response = await client.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode)
        {
            logger.LogWarning("{Operation} na API FilmesJr falhou com status {Status}", operation, response.StatusCode);
            return false;
        }
        await using var body = await response.Content.ReadAsStreamAsync(ct);
        using var json = await JsonDocument.ParseAsync(body, cancellationToken: ct);
        _accessToken = FindString(json.RootElement, "accessToken", "access_token", "token", "jwt");
        _refreshToken = FindString(json.RootElement, "refreshToken", "refresh_token") ?? _refreshToken;
        if (string.IsNullOrWhiteSpace(_accessToken))
        {
            logger.LogWarning("A API FilmesJr concluiu {Operation}, mas não devolveu um access token reconhecível", operation);
            return false;
        }
        var expiresIn = FindInt(json.RootElement, "expiresIn", "expires_in") ?? 1_200;
        _accessTokenValidUntil = DateTimeOffset.UtcNow.AddSeconds(Math.Clamp(expiresIn - 60, 60, 86_400));
        return true;
    }

    private async Task<FilmesJrSearchResult> ParseSearchAsync(HttpResponseMessage response, CancellationToken ct)
    {
        await using var body = await response.Content.ReadAsStreamAsync(ct);
        using var json = await JsonDocument.ParseAsync(body, cancellationToken: ct);
        var results = FindItems(json.RootElement)
            .Select(item => NormalizeTitle(item, baseUri: _baseUri))
            .Where(item => item is not null)
            .Cast<FilmesJrTitle>()
            .GroupBy(item => item.Id, StringComparer.OrdinalIgnoreCase)
            .Select(group => group.First())
            .Take(18)
            .ToArray();
        return new(results);
    }

    private static FilmesJrTitle? NormalizeTitle(JsonElement candidate, string? fallbackId = null, Uri? baseUri = null)
    {
        var outer = Unwrap(candidate);
        var entity = outer;
        if (!HasAny(outer, "name", "title")
            && TryGet(outer, "movie", out var movie)
            && movie.ValueKind == JsonValueKind.Object) entity = Unwrap(movie);
        else if (!HasAny(outer, "name", "title")
            && TryGet(outer, "series", out var series)
            && series.ValueKind == JsonValueKind.Object) entity = Unwrap(series);

        var name = ReadString(entity, "name", "title") ?? ReadString(outer, "name", "title");
        var id = ReadString(entity, "id", "externalId", "external_id")
            ?? ReadString(outer, "id", "externalId", "external_id")
            ?? fallbackId;
        if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(id)) return null;

        var playbacks = new List<FilmesJrPlayback>();
        AddPlayback(playbacks, entity, "Filme", null, null, null, baseUri);
        if (TryGet(entity, "seasons", out var seasons) && seasons.ValueKind == JsonValueKind.Array)
        {
            foreach (var season in seasons.EnumerateArray())
            {
                var seasonNumber = ReadInt(season, "number", "seasonNumber", "season_number");
                if (!TryGet(season, "episodes", out var episodes) || episodes.ValueKind != JsonValueKind.Array) continue;
                foreach (var episode in episodes.EnumerateArray())
                {
                    var episodeNumber = ReadInt(episode, "number", "episodeNumber", "episode_number");
                    var episodeName = ReadString(episode, "name", "title");
                    var label = $"T{seasonNumber ?? 0:00} E{episodeNumber ?? 0:00}" + (string.IsNullOrWhiteSpace(episodeName) ? "" : $" — {episodeName}");
                    AddPlayback(playbacks, episode, label, episodeName, seasonNumber, episodeNumber, baseUri);
                }
            }
        }

        var type = ReadString(entity, "type", "kind", "mediaType", "media_type");
        var inferredSeries = TryGet(entity, "seasons", out _)
            || string.Equals(type, "series", StringComparison.OrdinalIgnoreCase)
            || string.Equals(type, "tv", StringComparison.OrdinalIgnoreCase);
        var isSeries = ReadBool(entity, "isSeries", "is_series") ?? inferredSeries;
        var normalizedPlaybacks = NormalizePlaybacks(playbacks, isSeries);
        var backdrop = ReadNestedString(entity, "images", "backdropUrl", "backdrop_url")
            ?? ReadString(entity, "backdropUrl", "backdrop_url");
        var image = ReadNestedString(entity, "images", "logoBigUrl", "logoFullUrl", "logoUrl", "logoSmallUrl", "posterUrl", "poster_url", "coverUrl", "cover_url")
            ?? ReadString(entity, "imageUrl", "image_url", "thumbnailUrl", "thumbnail_url", "posterUrl", "poster_url", "coverUrl", "cover_url")
            ?? backdrop;

        return new(
            id,
            name,
            ReadInt(entity, "year", "releaseYear", "release_year"),
            isSeries,
            ValidImageUrl(image, baseUri),
            ValidImageUrl(backdrop, baseUri) ?? ValidImageUrl(image, baseUri),
            ReadString(entity, "description", "overview", "synopsis"),
            ReadStringList(entity, "genres", "genreNames", "genre_names"),
            ReadStringList(entity, "streamingProviders", "streamingProviderNames", "streaming_provider_names", "providers"),
            normalizedPlaybacks
        );
    }

    private static IReadOnlyList<FilmesJrPlayback> NormalizePlaybacks(IEnumerable<FilmesJrPlayback> source, bool isSeries)
    {
        var unique = new Dictionary<string, FilmesJrPlayback>(StringComparer.OrdinalIgnoreCase);
        foreach (var playback in source
            .OrderBy(item => item.SeasonNumber ?? 0)
            .ThenBy(item => item.EpisodeNumber ?? 0))
        {
            var key = isSeries && playback.SeasonNumber.HasValue && playback.EpisodeNumber.HasValue
                ? $"episode:{playback.SeasonNumber}:{playback.EpisodeNumber}"
                : $"url:{playback.Url}";
            if (!unique.TryGetValue(key, out var existing))
            {
                unique[key] = playback;
                continue;
            }

            var alternative = new[] { existing.BackupUrl, playback.Url, playback.BackupUrl }
                .FirstOrDefault(url => !string.IsNullOrWhiteSpace(url) && !string.Equals(url, existing.Url, StringComparison.OrdinalIgnoreCase));
            unique[key] = existing with
            {
                BackupUrl = alternative,
                Name = existing.Name ?? playback.Name,
                DurationMinutes = existing.DurationMinutes is > 0 ? existing.DurationMinutes : playback.DurationMinutes,
                ImageUrl = existing.ImageUrl ?? playback.ImageUrl
            };
        }
        return unique.Values.ToArray();
    }

    private static void AddPlayback(List<FilmesJrPlayback> target, JsonElement source, string label, string? name, int? season, int? episode, Uri? baseUri)
    {
        var primary = ValidMediaUrl(ReadString(source, "videoUrl", "video_url", "streamUrl", "stream_url", "playbackUrl", "playback_url"));
        var backup = ValidMediaUrl(ReadString(source, "backupVideoUrl", "backup_video_url", "backupUrl", "backup_url"));
        var url = primary ?? backup;
        if (url is null) return;
        var image = ReadNestedString(source, "images", "backdropUrl", "backdrop_url", "thumbnailUrl", "thumbnail_url")
            ?? ReadString(source, "imageUrl", "image_url", "thumbnailUrl", "thumbnail_url", "backdropUrl", "backdrop_url");
        target.Add(new(label, name, url, primary is null ? null : backup, season, episode, ReadInt(source, "durationMinutes", "duration_minutes"), ValidImageUrl(image, baseUri)));
    }

    private static IEnumerable<JsonElement> FindItems(JsonElement root)
    {
        if (root.ValueKind == JsonValueKind.Array) return root.EnumerateArray().ToArray();
        if (root.ValueKind != JsonValueKind.Object) return [];
        foreach (var name in new[] { "results", "items", "titles", "value" })
            if (TryGet(root, name, out var items) && items.ValueKind == JsonValueKind.Array) return items.EnumerateArray().ToArray();
        foreach (var name in new[] { "data", "result" })
            if (TryGet(root, name, out var nested))
            {
                var found = FindItems(nested).ToArray();
                if (found.Length > 0) return found;
            }
        return [];
    }

    private static JsonElement Unwrap(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Object) return value;
        foreach (var name in new[] { "data", "result", "item", "title" })
            if (TryGet(value, name, out var nested) && nested.ValueKind == JsonValueKind.Object) return nested;
        return value;
    }

    private static bool HasAny(JsonElement value, params string[] names) => names.Any(name => TryGet(value, name, out _));

    private static bool TryGet(JsonElement value, string name, out JsonElement result)
    {
        if (value.ValueKind == JsonValueKind.Object)
            foreach (var property in value.EnumerateObject())
                if (string.Equals(property.Name, name, StringComparison.OrdinalIgnoreCase))
                {
                    result = property.Value;
                    return true;
                }
        result = default;
        return false;
    }

    private static string? ReadString(JsonElement value, params string[] names)
    {
        foreach (var name in names)
            if (TryGet(value, name, out var result))
            {
                if (result.ValueKind == JsonValueKind.String) return result.GetString();
                if (result.ValueKind == JsonValueKind.Number) return result.GetRawText();
            }
        return null;
    }

    private static string? ReadNestedString(JsonElement value, string objectName, params string[] names) =>
        TryGet(value, objectName, out var nested) ? ReadString(nested, names) : null;

    private static IReadOnlyList<string> ReadStringList(JsonElement value, params string[] names)
    {
        foreach (var name in names)
        {
            if (!TryGet(value, name, out var result)) continue;
            if (result.ValueKind == JsonValueKind.String)
                return (result.GetString() ?? "")
                    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .Where(item => item.Length > 0)
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .Take(8)
                    .ToArray();
            if (result.ValueKind != JsonValueKind.Array) continue;
            return result.EnumerateArray()
                .Select(item => item.ValueKind == JsonValueKind.String ? item.GetString() : ReadString(item, "name", "title", "label"))
                .Where(item => !string.IsNullOrWhiteSpace(item))
                .Select(item => item!.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .Take(8)
                .ToArray();
        }
        return [];
    }

    private static int? ReadInt(JsonElement value, params string[] names)
    {
        foreach (var name in names)
            if (TryGet(value, name, out var result))
            {
                if (result.ValueKind == JsonValueKind.Number && result.TryGetInt32(out var number)) return number;
                if (result.ValueKind == JsonValueKind.String && int.TryParse(result.GetString(), out number)) return number;
            }
        return null;
    }

    private static int? FindInt(JsonElement value, params string[] names)
    {
        var direct = ReadInt(value, names);
        if (direct is not null) return direct;
        if (value.ValueKind == JsonValueKind.Object)
            foreach (var property in value.EnumerateObject())
            {
                var nested = FindInt(property.Value, names);
                if (nested is not null) return nested;
            }
        return null;
    }

    private static bool? ReadBool(JsonElement value, params string[] names)
    {
        foreach (var name in names)
            if (TryGet(value, name, out var result))
            {
                if (result.ValueKind is JsonValueKind.True or JsonValueKind.False) return result.GetBoolean();
                if (result.ValueKind == JsonValueKind.String && bool.TryParse(result.GetString(), out var parsed)) return parsed;
            }
        return null;
    }

    private static string? FindString(JsonElement value, params string[] names)
    {
        var direct = ReadString(value, names);
        if (!string.IsNullOrWhiteSpace(direct)) return direct;
        if (value.ValueKind == JsonValueKind.Object)
            foreach (var property in value.EnumerateObject())
            {
                var nested = FindString(property.Value, names);
                if (!string.IsNullOrWhiteSpace(nested)) return nested;
            }
        return null;
    }

    private static string? ValidImageUrl(string? value, Uri? baseUri)
    {
        var candidate = value?.Trim();
        if (string.IsNullOrWhiteSpace(candidate)) return null;
        if (candidate.StartsWith("//", StringComparison.Ordinal)) candidate = $"https:{candidate}";
        if (!Uri.TryCreate(candidate, UriKind.Absolute, out var uri) && baseUri is not null)
            Uri.TryCreate(baseUri, candidate, out uri);
        return uri is not null && (uri.Scheme == Uri.UriSchemeHttps || (uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback))
            ? uri.ToString()
            : null;
    }

    private static string? ValidMediaUrl(string? value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp) ? uri.ToString() : null;

    private static Uri? ValidBaseUri(string? value)
    {
        if (!Uri.TryCreate(value?.Trim(), UriKind.Absolute, out var uri)) return null;
        if (uri.Scheme != Uri.UriSchemeHttps && !(uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback)) return null;
        return new Uri(uri.ToString().TrimEnd('/') + "/");
    }
}

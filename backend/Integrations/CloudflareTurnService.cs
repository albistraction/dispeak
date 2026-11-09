using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace Circulo.Api;

public sealed record IceServerCredential(string[] Urls, string? Username = null, string? Credential = null);

public sealed record TurnIceConfiguration(
    bool Configured,
    IReadOnlyList<IceServerCredential> IceServers,
    DateTimeOffset? ExpiresAt);

public sealed class CloudflareTurnService(
    HttpClient httpClient,
    IConfiguration configuration,
    ILogger<CloudflareTurnService> logger)
{
    private const int DefaultTtlSeconds = 3_600;
    private const int MinimumTtlSeconds = 300;
    private const int MaximumTtlSeconds = 172_800;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<TurnIceConfiguration> GetConfigurationAsync(CancellationToken ct)
    {
        var keyId = configuration["CLOUDFLARE_TURN_KEY_ID"]?.Trim();
        var apiToken = configuration["CLOUDFLARE_TURN_API_TOKEN"]?.Trim();
        if (string.IsNullOrWhiteSpace(keyId) || string.IsNullOrWhiteSpace(apiToken))
            return new(false, Array.Empty<IceServerCredential>(), null);

        var ttlSeconds = ReadTtlSeconds();
        try
        {
            using var request = new HttpRequestMessage(
                HttpMethod.Post,
                $"v1/turn/keys/{Uri.EscapeDataString(keyId)}/credentials/generate-ice-servers");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiToken);
            request.Content = JsonContent.Create(new { ttl = ttlSeconds });

            using var response = await httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("A Cloudflare recusou a emissão de credenciais TURN. Status: {StatusCode}", (int)response.StatusCode);
                return new(true, Array.Empty<IceServerCredential>(), null);
            }

            var payload = await response.Content.ReadFromJsonAsync<CloudflareResponse>(JsonOptions, ct);
            var iceServers = (payload?.IceServers ?? Array.Empty<IceServerCredential>())
                .Select(Normalize)
                .Where(server => server is not null)
                .Cast<IceServerCredential>()
                .ToArray();

            if (!iceServers.Any(server => server.Urls.Any(url => url.StartsWith("turn:", StringComparison.OrdinalIgnoreCase) || url.StartsWith("turns:", StringComparison.OrdinalIgnoreCase))))
            {
                logger.LogWarning("A Cloudflare respondeu sem uma rota TURN válida.");
                return new(true, Array.Empty<IceServerCredential>(), null);
            }

            return new(true, iceServers, DateTimeOffset.UtcNow.AddSeconds(ttlSeconds));
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("A emissão de credenciais TURN expirou; a chamada seguirá tentando conexão direta.");
            return new(true, Array.Empty<IceServerCredential>(), null);
        }
        catch (HttpRequestException error)
        {
            logger.LogWarning("Não foi possível alcançar a Cloudflare TURN ({ErrorType}).", error.GetType().Name);
            return new(true, Array.Empty<IceServerCredential>(), null);
        }
        catch (JsonException)
        {
            logger.LogWarning("A Cloudflare TURN devolveu uma resposta inválida.");
            return new(true, Array.Empty<IceServerCredential>(), null);
        }
    }

    private int ReadTtlSeconds()
    {
        if (!int.TryParse(configuration["CLOUDFLARE_TURN_TTL_SECONDS"], out var value)) value = DefaultTtlSeconds;
        return Math.Clamp(value, MinimumTtlSeconds, MaximumTtlSeconds);
    }

    private static IceServerCredential? Normalize(IceServerCredential server)
    {
        var urls = (server.Urls ?? Array.Empty<string>())
            .Select(url => url.Trim())
            .Where(IsCloudflareIceUrl)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
        if (urls.Length == 0) return null;

        var hasTurn = urls.Any(url => url.StartsWith("turn:", StringComparison.OrdinalIgnoreCase) || url.StartsWith("turns:", StringComparison.OrdinalIgnoreCase));
        if (hasTurn && (string.IsNullOrWhiteSpace(server.Username) || string.IsNullOrWhiteSpace(server.Credential))) return null;

        return new(urls, server.Username, server.Credential);
    }

    private static bool IsCloudflareIceUrl(string url) =>
        url.StartsWith("stun:stun.cloudflare.com:", StringComparison.OrdinalIgnoreCase) ||
        url.StartsWith("turn:turn.cloudflare.com:", StringComparison.OrdinalIgnoreCase) ||
        url.StartsWith("turns:turn.cloudflare.com:", StringComparison.OrdinalIgnoreCase);

    private sealed record CloudflareResponse(IceServerCredential[] IceServers);
}

using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Circulo.Api;

public sealed record CloudflareSfuResult(bool Success, int StatusCode, string Body);

/// <summary>
/// Proxy server-to-server mínimo para o Cloudflare Realtime SFU. App Secret
/// nunca atravessa esta classe nem aparece no bundle do frontend.
/// </summary>
public sealed class CloudflareSfuService(
    HttpClient httpClient,
    IConfiguration configuration,
    ILogger<CloudflareSfuService> logger)
{
    private const int MaximumResponseBytes = 512 * 1024;

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(configuration["CLOUDFLARE_SFU_APP_ID"]) &&
        !string.IsNullOrWhiteSpace(configuration["CLOUDFLARE_SFU_APP_SECRET"]);

    public async Task<CloudflareSfuResult> CreateSessionAsync(CancellationToken ct) =>
        await SendAsync(HttpMethod.Post, "sessions/new", null, ct);

    public async Task<CloudflareSfuResult> AddTracksAsync(string sessionId, JsonElement body, CancellationToken ct) =>
        await SendAsync(HttpMethod.Post, $"sessions/{Uri.EscapeDataString(sessionId)}/tracks/new", body, ct);

    public async Task<CloudflareSfuResult> RenegotiateAsync(string sessionId, JsonElement body, CancellationToken ct) =>
        await SendAsync(HttpMethod.Put, $"sessions/{Uri.EscapeDataString(sessionId)}/renegotiate", body, ct);

    public async Task<CloudflareSfuResult> CloseTracksAsync(string sessionId, JsonElement body, CancellationToken ct) =>
        await SendAsync(HttpMethod.Put, $"sessions/{Uri.EscapeDataString(sessionId)}/tracks/close", body, ct);

    public async Task<CloudflareSfuResult> UpdateTracksAsync(string sessionId, JsonElement body, CancellationToken ct) =>
        await SendAsync(HttpMethod.Put, $"sessions/{Uri.EscapeDataString(sessionId)}/tracks/update", body, ct);

    private async Task<CloudflareSfuResult> SendAsync(HttpMethod method, string relativePath, JsonElement? body, CancellationToken ct)
    {
        var appId = configuration["CLOUDFLARE_SFU_APP_ID"]?.Trim();
        var secret = configuration["CLOUDFLARE_SFU_APP_SECRET"]?.Trim();
        if (string.IsNullOrWhiteSpace(appId) || string.IsNullOrWhiteSpace(secret))
            return new(false, StatusCodes.Status503ServiceUnavailable, "{\"message\":\"SFU não configurado.\"}");

        try
        {
            using var request = new HttpRequestMessage(method, $"v1/apps/{Uri.EscapeDataString(appId)}/{relativePath}");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", secret);
            if (body is { } json)
                request.Content = new StringContent(json.GetRawText(), Encoding.UTF8, "application/json");

            using var response = await httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            using var limited = new MemoryStream();
            var buffer = new byte[16 * 1024];
            while (limited.Length <= MaximumResponseBytes)
            {
                var read = await stream.ReadAsync(buffer, ct);
                if (read == 0) break;
                await limited.WriteAsync(buffer.AsMemory(0, read), ct);
            }
            if (limited.Length > MaximumResponseBytes)
                return new(false, StatusCodes.Status502BadGateway, "{\"message\":\"Resposta excessiva do SFU.\"}");

            var responseBody = Encoding.UTF8.GetString(limited.ToArray());
            if (string.IsNullOrWhiteSpace(responseBody)) responseBody = "{}";
            return new(response.IsSuccessStatusCode, (int)response.StatusCode, responseBody);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("A operação Cloudflare SFU expirou ({Operation}).", relativePath);
            return new(false, StatusCodes.Status504GatewayTimeout, "{\"message\":\"O SFU demorou para responder.\"}");
        }
        catch (HttpRequestException error)
        {
            logger.LogWarning("Não foi possível alcançar o Cloudflare SFU ({ErrorType}).", error.GetType().Name);
            return new(false, StatusCodes.Status502BadGateway, "{\"message\":\"Não foi possível alcançar o SFU.\"}");
        }
    }
}

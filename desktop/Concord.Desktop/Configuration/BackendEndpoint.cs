using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;

namespace Concord.Desktop.Configuration;

/// <summary>
/// Endereço do backend resolvido em runtime (ADR 0002): o app não traz a URL da API
/// fixa — pergunta ao frontend que já carrega (<c>GET /__concord/config</c>, a mesma
/// <c>API_URL</c> que a página recebe na meta <c>concord-config</c>). Trocar o domínio
/// do backend passa a ser só mudar a variável no serviço frontend, sem nova versão do app.
/// <c>CONCORD_API_URL</c> continua valendo como atalho de desenvolvimento.
/// Falha (rede, resposta inválida) devolve null sem memorizar: a próxima chamada tenta de novo.
/// </summary>
public sealed class BackendEndpoint
{
    public const string ConfigPath = "/__concord/config";

    private readonly HttpClient _http;
    private readonly Uri _webUrl;
    private readonly string? _override;
    private Uri? _resolved;

    public BackendEndpoint(HttpClient http, Uri webUrl, string? apiUrlOverride)
    {
        _http = http;
        _webUrl = webUrl;
        _override = apiUrlOverride;
    }

    public static BackendEndpoint FromEnvironment(HttpClient http) =>
        new(http, new Uri(DesktopEnvironment.WebUrl), DesktopEnvironment.ApiUrlOverride);

    public async Task<Uri?> GetAsync(CancellationToken ct)
    {
        if (_resolved is not null) return _resolved;
        if (_override is not null) return _resolved = ParseApiUrl(_override);
        try
        {
            var config = await _http.GetFromJsonAsync<RuntimeConfigPayload>(new Uri(_webUrl, ConfigPath), ct).ConfigureAwait(false);
            var apiUrl = ParseApiUrl(config?.ApiUrl);
            if (apiUrl is not null) _resolved = apiUrl;
            return apiUrl;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or NotSupportedException)
        {
            return null;
        }
    }

    /// <summary>Só https (ou http no próprio computador, para desenvolvimento), absoluta e sem credenciais na URL.</summary>
    public static Uri? ParseApiUrl(string? value)
    {
        if (string.IsNullOrWhiteSpace(value) || !Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri)) return null;
        if (!string.IsNullOrEmpty(uri.UserInfo)) return null;
        var secure = uri.Scheme == Uri.UriSchemeHttps;
        var localDev = uri.Scheme == Uri.UriSchemeHttp && (uri.IsLoopback || IPAddress.TryParse(uri.Host, out var ip) && IPAddress.IsLoopback(ip));
        return secure || localDev ? uri : null;
    }

    private sealed record RuntimeConfigPayload(string? ApiUrl);
}

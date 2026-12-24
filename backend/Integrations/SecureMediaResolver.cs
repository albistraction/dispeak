using System.Net;
using System.Net.Http.Headers;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography.X509Certificates;

namespace Circulo.Api;

/// <summary>DNS e certificado do servidor de vídeo, isolados para o teste não depender de rede.</summary>
public class MediaHostProbe
{
    /// <summary>Endereços públicos do host; vazio quando não resolve ou quando algum é privado (SSRF).</summary>
    public virtual async Task<IPAddress[]> PublicAddressesAsync(string host, CancellationToken ct)
    {
        IPAddress[] addresses;
        try { addresses = await Dns.GetHostAddressesAsync(host, ct); }
        catch (Exception exception) when (exception is SocketException or ArgumentException) { return []; }
        return addresses.Any(MediaProxyService.IsPrivate) ? [] : addresses;
    }

    /// <summary>Nomes DNS do certificado que o servidor apresenta na 443. Só lê os nomes: a conexão nunca é usada.</summary>
    public virtual async Task<IReadOnlyList<string>> CertificateNamesAsync(string host, IPAddress address, CancellationToken ct)
    {
        var names = new List<string>();
        try
        {
            using var tcp = new TcpClient(address.AddressFamily);
            await tcp.ConnectAsync(address, 443, ct);
            await using var tls = new SslStream(tcp.GetStream(), false, (_, certificate, _, _) =>
            {
                if (certificate is not null)
                {
                    using var parsed = new X509Certificate2(certificate);
                    foreach (var extension in parsed.Extensions.OfType<X509SubjectAlternativeNameExtension>()) names.AddRange(extension.EnumerateDnsNames());
                }
                return false; // a confiança é decidida depois, pela requisição normal ao nome encontrado
            });
            await tls.AuthenticateAsClientAsync(new SslClientAuthenticationOptions { TargetHost = host }, ct);
        }
        catch (Exception exception) when (exception is SocketException or IOException or System.Security.Authentication.AuthenticationException) { /* esperado: a validação acima sempre recusa */ }
        return names;
    }
}

/// <summary>
/// Descobre o endereço HTTPS final de um vídeo que redireciona. A página do Dispeak é HTTPS e o navegador não toca vídeo
/// http:// nela. Aqui só se leem cabeçalhos: o vídeo continua indo da origem direto para cada pessoa, nunca pelo backend.
/// </summary>
public sealed class SecureMediaResolver(HttpClient client, MediaHostProbe probe)
{
    private const int MaxHops = 5;

    public async Task<string?> ResolveAsync(string rawUrl, CancellationToken ct)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(20));
        try
        {
            if (rawUrl.Length > 2048 || !Uri.TryCreate(rawUrl, UriKind.Absolute, out var uri)) return null;
            for (var hop = 0; hop <= MaxHops; hop++)
            {
                var (next, playable) = await InspectAsync(uri, deadline.Token);
                if (next is not null) { uri = next; continue; }
                if (!playable) return null;
                return uri.Scheme == Uri.UriSchemeHttps ? uri.AbsoluteUri : await SecureVersionAsync(uri, deadline.Token);
            }
            return null;
        }
        catch (HttpRequestException) { return null; }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return null; }
    }

    private async Task<(Uri? Next, bool Playable)> InspectAsync(Uri uri, CancellationToken ct)
    {
        if ((uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp) || uri.UserInfo.Length > 0) return (null, false);
        if ((await probe.PublicAddressesAsync(uri.DnsSafeHost, ct)).Length == 0) return (null, false);
        using var request = new HttpRequestMessage(HttpMethod.Get, uri);
        request.Headers.Range = new RangeHeaderValue(0, 0);
        // Alguns servidores de vídeo respondem 403 a cliente que não se identifica como navegador.
        request.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (compatible; Dispeak)");
        using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        if ((int)response.StatusCode is >= 300 and < 400)
            return (response.Headers.Location is { } location ? new Uri(uri, location) : null, false);
        var type = response.Content.Headers.ContentType?.MediaType ?? "";
        return (null, response.IsSuccessStatusCode && !type.StartsWith("text/", StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>
    /// O mesmo arquivo por HTTPS: no próprio host ou, se o certificado for de outro domínio, no nome que ele cobre —
    /// aceito só se tiver o mesmo primeiro rótulo e apontar para o mesmo servidor. A requisição valida o certificado.
    /// </summary>
    private async Task<string?> SecureVersionAsync(Uri uri, CancellationToken ct)
    {
        if (await SecurePlayableAsync(uri, uri.Host, ct) is { } same) return same;
        var addresses = await probe.PublicAddressesAsync(uri.DnsSafeHost, ct);
        if (addresses.Length == 0) return null;
        var label = uri.Host.Split('.')[0];
        var names = await probe.CertificateNamesAsync(uri.Host, addresses[0], ct);
        foreach (var name in names.Distinct(StringComparer.OrdinalIgnoreCase).Take(20))
        {
            if (name.Equals(uri.Host, StringComparison.OrdinalIgnoreCase) || !name.Split('.')[0].Equals(label, StringComparison.OrdinalIgnoreCase)) continue;
            if (!(await probe.PublicAddressesAsync(name, ct)).Intersect(addresses).Any()) continue;
            if (await SecurePlayableAsync(uri, name, ct) is { } found) return found;
        }
        return null;
    }

    private async Task<string?> SecurePlayableAsync(Uri uri, string host, CancellationToken ct)
    {
        var candidate = new UriBuilder(uri) { Scheme = Uri.UriSchemeHttps, Host = host, Port = -1 }.Uri;
        try { return (await InspectAsync(candidate, ct)).Playable ? candidate.AbsoluteUri : null; }
        catch (HttpRequestException) { return null; } // sem HTTPS neste nome
    }

    /// <summary>Handler do HttpClient: conecta só no IP já conferido, para um DNS que muda entre a checagem e a conexão não alcançar a rede interna.</summary>
    public static SocketsHttpHandler CreateHandler(MediaHostProbe probe) => new()
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        UseProxy = false,
        ConnectTimeout = TimeSpan.FromSeconds(5),
        ConnectCallback = async (context, ct) =>
        {
            var addresses = await probe.PublicAddressesAsync(context.DnsEndPoint.Host, ct);
            if (addresses.Length == 0) throw new HttpRequestException("Endereço de mídia bloqueado.");
            var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try { await socket.ConnectAsync(addresses, context.DnsEndPoint.Port, ct); return new NetworkStream(socket, ownsSocket: true); }
            catch { socket.Dispose(); throw; }
        }
    };
}

using System.Net;

namespace Circulo.Api;

public sealed record ProxiedMedia(byte[] Data, string ContentType);

public sealed class MediaProxyService(HttpClient client)
{
    private const int MaxBytes = 8 * 1024 * 1024;

    public async Task<ProxiedMedia?> DownloadAsync(string rawUrl, CancellationToken ct)
    {
        if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps || uri.UserInfo.Length > 0) return null;
        IPAddress[] addresses;
        try { addresses = await Dns.GetHostAddressesAsync(uri.DnsSafeHost, ct); }
        catch { return null; }
        if (addresses.Length == 0 || addresses.Any(IsPrivate)) return null;

        using var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, ct);
        if (!response.IsSuccessStatusCode || response.Content.Headers.ContentLength > MaxBytes) return null;
        var contentType = response.Content.Headers.ContentType?.MediaType ?? "";
        // audio/mpeg: o soundboard do MyInstants serve clipes .mp3, identificados com esse content-type.
        // text/plain: só o `mensagem.txt` do chat (caminho .txt, até 1 MB), para o visualizador ler quando o CDN não manda CORS.
        var isTextAttachment = contentType.Equals("text/plain", StringComparison.OrdinalIgnoreCase) && ChatAttachmentRules.IsTextAttachmentUrl(rawUrl);
        if (!isTextAttachment && contentType.ToLowerInvariant() is not ("image/png" or "image/jpeg" or "image/gif" or "image/webp" or "image/avif" or "audio/webm" or "audio/ogg" or "audio/mpeg")) return null;
        var limit = isTextAttachment ? ChatAttachmentRules.MaxTextBytes : MaxBytes;
        if (response.Content.Headers.ContentLength > limit) return null;
        await using var source = await response.Content.ReadAsStreamAsync(ct);
        using var target = new MemoryStream();
        var buffer = new byte[32 * 1024];
        while (true)
        {
            var read = await source.ReadAsync(buffer, ct);
            if (read == 0) break;
            if (target.Length + read > limit) return null;
            await target.WriteAsync(buffer.AsMemory(0, read), ct);
        }
        return new(target.ToArray(), isTextAttachment ? ChatAttachmentRules.TextContentType : contentType);
    }

    internal static bool IsPrivate(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        if (IPAddress.IsLoopback(address) || address.IsIPv6LinkLocal || address.IsIPv6SiteLocal) return true;
        var bytes = address.MapToIPv6().GetAddressBytes();
        if (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
        {
            bytes = address.GetAddressBytes();
            return bytes[0] is 0 or 10 or 127 || (bytes[0] == 169 && bytes[1] == 254)
                || (bytes[0] == 172 && bytes[1] is >= 16 and <= 31) || (bytes[0] == 192 && bytes[1] == 168)
                || (bytes[0] == 100 && bytes[1] is >= 64 and <= 127);
        }
        return (bytes[0] & 0xfe) == 0xfc;
    }
}

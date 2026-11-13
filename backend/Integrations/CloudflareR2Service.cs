using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;

namespace Circulo.Api;

public sealed record StoredMedia(string Url, string ContentType, long Size);

public sealed class CloudflareR2Service : IDisposable
{
    public const int MaxBytes = 8 * 1024 * 1024;
    private readonly AmazonS3Client? _client;
    private readonly string? _bucket;
    private readonly string? _publicUrl;

    public CloudflareR2Service(IConfiguration configuration)
    {
        var accountId = configuration["CLOUDFLARE_R2_ACCOUNT_ID"]?.Trim();
        var accessKey = configuration["CLOUDFLARE_R2_ACCESS_KEY_ID"]?.Trim();
        var secretKey = configuration["CLOUDFLARE_R2_SECRET_ACCESS_KEY"]?.Trim();
        _bucket = configuration["CLOUDFLARE_R2_BUCKET"]?.Trim();
        _publicUrl = configuration["CLOUDFLARE_R2_PUBLIC_URL"]?.Trim().TrimEnd('/');
        if (string.IsNullOrWhiteSpace(accountId) || string.IsNullOrWhiteSpace(accessKey) || string.IsNullOrWhiteSpace(secretKey)
            || string.IsNullOrWhiteSpace(_bucket) || !Uri.TryCreate(_publicUrl, UriKind.Absolute, out var publicUri)
            || publicUri.Scheme != Uri.UriSchemeHttps || publicUri.Host.EndsWith(".r2.cloudflarestorage.com", StringComparison.OrdinalIgnoreCase)) return;

        _client = new AmazonS3Client(new BasicAWSCredentials(accessKey, secretKey), new AmazonS3Config
        {
            ServiceURL = $"https://{accountId}.r2.cloudflarestorage.com",
            AuthenticationRegion = "auto",
            ForcePathStyle = true,
        });
    }

    public bool IsConfigured => _client is not null && _bucket is not null && _publicUrl is not null;

    public async Task<StoredMedia?> UploadAsync(Guid userId, IFormFile file, CancellationToken ct)
    {
        if (!IsConfigured || file.Length is <= 0 or > MaxBytes) return null;
        await using var input = file.OpenReadStream();
        using var buffer = new MemoryStream((int)file.Length);
        await input.CopyToAsync(buffer, ct);
        var bytes = buffer.ToArray();
        // Mensagem longa vira mensagem.txt (ChatAttachmentRules): texto não tem assinatura binária; o que não é imagem nem
        // áudio só entra se o próprio conteúdo passar no UTF-8 estrito (nunca pelo tipo declarado pelo navegador).
        var text = Detect(bytes) is null && ChatAttachmentRules.IsAcceptableText(bytes);
        return await UploadBytesAsync(userId, bytes, ct, text);
    }

    public async Task<StoredMedia?> UploadBytesAsync(Guid userId, byte[] bytes, CancellationToken ct, bool allowText = false)
    {
        if (!IsConfigured || bytes.Length is <= 0 or > MaxBytes) return null;
        var detected = Detect(bytes) ?? (allowText ? ("txt", ChatAttachmentRules.TextContentType) : null);
        if (detected is null) return null;

        var key = $"concord/{userId:N}/{DateTimeOffset.UtcNow:yyyy/MM}/{Guid.NewGuid():N}.{detected.Value.Extension}";
        using var buffer = new MemoryStream(bytes, writable: false);
        var request = new PutObjectRequest
        {
            BucketName = _bucket,
            Key = key,
            InputStream = buffer,
            ContentType = detected.Value.ContentType,
            DisablePayloadSigning = true,
            DisableDefaultChecksumValidation = true,
        };
        request.Headers.CacheControl = "public, max-age=31536000, immutable";
        // Texto baixa com o nome que a pessoa viu no chat, nunca é aberto como página.
        if (detected.Value.Extension == "txt") request.Headers.ContentDisposition = "attachment; filename=\"mensagem.txt\"";
        await _client!.PutObjectAsync(request, ct);
        return new($"{_publicUrl}/{key}", detected.Value.ContentType, bytes.LongLength);
    }

    private static (string Extension, string ContentType)? Detect(byte[] bytes)
    {
        if (bytes.Length >= 8 && bytes.AsSpan(0, 8).SequenceEqual(new byte[] { 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a })) return ("png", "image/png");
        if (bytes.Length >= 3 && bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff) return ("jpg", "image/jpeg");
        if (bytes.Length >= 6 && (System.Text.Encoding.ASCII.GetString(bytes, 0, 6) is "GIF87a" or "GIF89a")) return ("gif", "image/gif");
        if (bytes.Length >= 12 && System.Text.Encoding.ASCII.GetString(bytes, 0, 4) == "RIFF" && System.Text.Encoding.ASCII.GetString(bytes, 8, 4) == "WEBP") return ("webp", "image/webp");
        if (bytes.Length >= 12 && System.Text.Encoding.ASCII.GetString(bytes, 4, 4) == "ftyp" && System.Text.Encoding.ASCII.GetString(bytes, 8, 4) is "avif" or "avis") return ("avif", "image/avif");
        if (bytes.Length >= 4 && bytes[0] == 0x1a && bytes[1] == 0x45 && bytes[2] == 0xdf && bytes[3] == 0xa3) return ("webm", "audio/webm");
        if (bytes.Length >= 4 && System.Text.Encoding.ASCII.GetString(bytes, 0, 4) == "OggS") return ("ogg", "audio/ogg");
        return null;
    }

    public void Dispose() => _client?.Dispose();
}

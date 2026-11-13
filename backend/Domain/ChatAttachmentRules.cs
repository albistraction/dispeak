using System.Text;

namespace Circulo.Api;

/// Anexo de texto do chat (2026-11-12): mensagem acima do limite vira um `mensagem.txt` em vez de ser recusada, como
/// no Discord/Fluxer. Regras puras (tests/backend/ChatAttachmentRulesTests.cs): o que conta como texto aceitável no
/// upload e como uma mensagem com anexo de arquivo é validada. O arquivo vai ao R2 como os outros anexos (ADR 0001).
public static class ChatAttachmentRules
{
    /// Limite do corpo de uma mensagem (frontend e backend). Acima disso o cliente manda o texto como `mensagem.txt`.
    public const int MaxMessageChars = 1000;
    /// Teto do `.txt`: bem acima de qualquer colagem razoável e muito abaixo dos 8 MB de imagem.
    public const int MaxTextBytes = 1024 * 1024;
    public const string TextContentType = "text/plain; charset=utf-8";

    static readonly UTF8Encoding StrictUtf8 = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    /// Decide só pelo conteúdo (o tipo declarado pelo navegador nunca é confiável): UTF-8 válido, sem byte nulo e dentro do
    /// teto. Binário cai fora pelo UTF-8 estrito e pelo byte nulo. Gravado sempre como `text/plain` com download
    /// (`attachment`), então nem um HTML colado vira página no domínio do CDN.
    public static bool IsAcceptableText(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length is <= 0 or > MaxTextBytes || bytes.IndexOf((byte)0) >= 0) return false;
        try { StrictUtf8.GetCharCount(bytes); return true; }
        catch (DecoderFallbackException) { return false; /* não é UTF-8: recusa em vez de gravar lixo */ }
    }

    /// Anexo de arquivo numa mensagem: só o `.txt` gravado pelo upload (o caminho termina em `.txt`).
    public static bool IsTextAttachmentUrl(string mediaUrl) =>
        Uri.TryCreate(mediaUrl, UriKind.Absolute, out var uri) && uri.AbsolutePath.EndsWith(".txt", StringComparison.OrdinalIgnoreCase);
}

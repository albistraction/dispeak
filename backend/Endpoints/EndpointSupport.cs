namespace Circulo.Api;

// Utilitários compartilhados pelos módulos de endpoints: usuário da sessão,
// projeções públicas de usuário (BE-02), validações e cookie de sessão.
internal static class EndpointSupport
{
    internal static async Task<AppUser?> CurrentUser(HttpContext context, AppDatabase db, CancellationToken ct) =>
        context.Request.Cookies.TryGetValue("circulo_session", out var token) ? await db.GetSessionUserAsync(token, ct) : null;

    internal static object PublicUser(AppUser user) => new { id = user.Id, displayName = user.DisplayName, username = user.Username, email = user.Email, role = user.Role, status = user.Status, presenceStatus = user.PresenceStatus, createdAt = user.CreatedAt, avatarUrl = user.AvatarUrl, bannerUrl = user.BannerUrl, bio = user.Bio, accentColor = user.AccentColor };
    // Visão de outro usuário (GET /api/profiles/{userId}) — mesmo shape de
    // PublicUser, sem email: PublicUser é só pra "eu mesmo" (login, /api/profile,
    // /api/admin/pending) e vazava o email de QUALQUER usuário pra quem só abrisse
    // o perfil de outra pessoa (achado em auditoria, 2026-10-15).
    internal static object PublicProfile(AppUser user) => new { id = user.Id, displayName = user.DisplayName, username = user.Username, role = user.Role, status = user.Status, presenceStatus = user.PresenceStatus, createdAt = user.CreatedAt, avatarUrl = user.AvatarUrl, bannerUrl = user.BannerUrl, bio = user.Bio, accentColor = user.AccentColor };
    internal static bool ValidUsername(string username) => System.Text.RegularExpressions.Regex.IsMatch(username, "^[a-z0-9][a-z0-9._-]{2,31}$", System.Text.RegularExpressions.RegexOptions.CultureInvariant);
    internal static string CleanMentionQuery(string? query)
    {
        var cleaned = (query ?? "").Trim().TrimStart('@').ToLowerInvariant();
        return cleaned.Length > 32 || !System.Text.RegularExpressions.Regex.IsMatch(cleaned, "^[a-z0-9._-]*$", System.Text.RegularExpressions.RegexOptions.CultureInvariant) ? "__invalid__" : cleaned;
    }
    internal static string[] ExtractMentionUsernames(string body) => System.Text.RegularExpressions.Regex.Matches(body, "(?<![a-z0-9._-])@([a-z0-9][a-z0-9._-]{2,31})", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant)
        .Select(match => match.Groups[1].Value.ToLowerInvariant()).Distinct(StringComparer.OrdinalIgnoreCase).Take(20).ToArray();

    internal static (string Body, string? MediaUrl, string? MediaKind, string? Error) ValidateMessage(PostMessageRequest input)
    {
        var body = input.Body?.Trim() ?? "";
        var mediaUrl = string.IsNullOrWhiteSpace(input.MediaUrl) ? null : input.MediaUrl.Trim();
        var mediaKind = string.IsNullOrWhiteSpace(input.MediaKind) ? null : input.MediaKind.Trim().ToLowerInvariant();
        if (body.Length > ChatAttachmentRules.MaxMessageChars) return (body, mediaUrl, mediaKind, $"A mensagem pode ter no máximo {ChatAttachmentRules.MaxMessageChars} caracteres.");
        if (mediaUrl is not null && (!ValidMediaUrl(mediaUrl) || mediaKind is not ("image" or "gif" or "sticker" or "audio" or "file")))
            return (body, mediaUrl, mediaKind, "Mídia inválida. Use uma URL HTTPS de imagem, GIF, figurinha, áudio ou texto.");
        // "file" = mensagem longa enviada como mensagem.txt (ChatAttachmentRules): só o .txt do upload.
        if (mediaUrl is not null && mediaKind == "file" && !ChatAttachmentRules.IsTextAttachmentUrl(mediaUrl))
            return (body, mediaUrl, mediaKind, "Arquivo inválido. Só dá para anexar texto .txt.");
        if (body.Length == 0 && mediaUrl is null) return (body, mediaUrl, mediaKind, "Digite uma mensagem ou escolha uma mídia.");
        return (body, mediaUrl, mediaKind, null);
    }

    internal static (string Kind, string Value, string? Error) ValidateReaction(ToggleMessageReactionRequest input)
    {
        var kind = input.Kind?.Trim().ToLowerInvariant() ?? "";
        var value = input.Value?.Trim() ?? "";
        if (kind is not ("emoji" or "sticker")) return (kind, value, "Tipo de reação inválido.");
        if (kind == "emoji" && (value.Length is < 1 or > 32)) return (kind, value, "Emoji inválido.");
        if (kind == "sticker" && (value.Length is < 1 or > 2048 || !Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.Scheme is not ("https" or "http")))
            return (kind, value, "Figurinha inválida.");
        return (kind, value, null);
    }

    internal static bool ValidMediaUrl(string? raw) => ServerProfileRules.ValidMediaUrl(raw);

    internal static bool ValidOptionalMediaUrl(string? raw) => raw is null || ValidMediaUrl(raw);
    internal static bool ValidAccent(string? raw) => ServerProfileRules.ValidAccent(raw);
    internal static string? CleanOptional(string? raw) => string.IsNullOrWhiteSpace(raw) ? null : raw.Trim();

    internal static void SetSessionCookie(HttpContext context, string token, DateTimeOffset expires) =>
        context.Response.Cookies.Append("circulo_session", token, CookieOptions(context, expires));

    internal static CookieOptions CookieOptions(HttpContext context, DateTimeOffset? expires = null) => new()
    {
        HttpOnly = true,
        Secure = context.Request.IsHttps,
        SameSite = context.Request.IsHttps ? SameSiteMode.None : SameSiteMode.Lax,
        Expires = expires,
        IsEssential = true,
        Path = "/"
    };
}

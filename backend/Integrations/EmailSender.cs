using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Circulo.Api;

public sealed class EmailSender(HttpClient httpClient, IConfiguration configuration, ILogger<EmailSender> logger)
{
    public bool IsPasswordResetConfigured =>
        !string.IsNullOrWhiteSpace(configuration["RESEND_API_KEY"]) &&
        !string.IsNullOrWhiteSpace(configuration["EMAIL_FROM"]) &&
        configuration["FRONTEND_URL"]?.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault() is not null;

    public bool IsBugReportConfigured =>
        !string.IsNullOrWhiteSpace(configuration["RESEND_API_KEY"]) &&
        !string.IsNullOrWhiteSpace(configuration["EMAIL_FROM"]) &&
        !string.IsNullOrWhiteSpace(configuration["BUG_REPORT_EMAIL"]);

    /// Destino do relatório automático de transmissão ruim (ADR 0006): QUALITY_REPORT_EMAIL, ou o mesmo do report de bug.
    string? QualityReportTo => string.IsNullOrWhiteSpace(configuration["QUALITY_REPORT_EMAIL"]) ? configuration["BUG_REPORT_EMAIL"] : configuration["QUALITY_REPORT_EMAIL"];

    public bool IsQualityReportConfigured =>
        !string.IsNullOrWhiteSpace(configuration["RESEND_API_KEY"]) &&
        !string.IsNullOrWhiteSpace(configuration["EMAIL_FROM"]) &&
        !string.IsNullOrWhiteSpace(QualityReportTo);

    public async Task<bool> SendApprovalAsync(string adminEmail, AppUser user, string token, CancellationToken cancellationToken)
    {
        var apiKey = configuration["RESEND_API_KEY"];
        var from = configuration["EMAIL_FROM"];
        var publicApiUrl = configuration["PUBLIC_API_URL"]?.TrimEnd('/');
        if (string.IsNullOrWhiteSpace(apiKey) || string.IsNullOrWhiteSpace(from) || string.IsNullOrWhiteSpace(publicApiUrl))
        {
            logger.LogWarning("E-mail não enviado: configure RESEND_API_KEY, EMAIL_FROM e PUBLIC_API_URL.");
            return false;
        }

        var approvalUrl = $"{publicApiUrl}/api/admin/approve-token?token={Uri.EscapeDataString(token)}";
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        request.Content = JsonContent.Create(new
        {
            from,
            to = new[] { adminEmail },
            subject = $"Aprovar acesso de {user.DisplayName}",
            html = $"<h2>Novo pedido no Dispeak</h2><p><b>{System.Net.WebUtility.HtmlEncode(user.DisplayName)}</b> ({System.Net.WebUtility.HtmlEncode(user.Email)}) pediu acesso.</p><p><a href=\"{approvalUrl}\">Aprovar esta conta</a></p><p>O link expira em 7 dias.</p>"
        });
        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode) return true;
        await LogProviderFailureAsync("aprovação", response, cancellationToken);
        return false;
    }

    public async Task<bool> SendPasswordResetAsync(PasswordResetDelivery delivery, CancellationToken cancellationToken)
    {
        var apiKey = configuration["RESEND_API_KEY"];
        var from = configuration["EMAIL_FROM"];
        var frontendUrl = configuration["FRONTEND_URL"]?.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault()?.TrimEnd('/');
        if (!IsPasswordResetConfigured || string.IsNullOrWhiteSpace(apiKey) || string.IsNullOrWhiteSpace(from) || string.IsNullOrWhiteSpace(frontendUrl))
        {
            logger.LogWarning("Recuperação de senha não enviada: configure RESEND_API_KEY, EMAIL_FROM e FRONTEND_URL.");
            return false;
        }

        var resetUrl = $"{frontendUrl}/#reset-password={Uri.EscapeDataString(delivery.Token)}";
        var safeName = System.Net.WebUtility.HtmlEncode(delivery.DisplayName);
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        request.Content = JsonContent.Create(new
        {
            from,
            to = new[] { delivery.Email },
            subject = "Redefina sua senha do Dispeak",
            html = $"<h2>Redefinição de senha</h2><p>Olá, <b>{safeName}</b>.</p><p>Recebemos um pedido para trocar sua senha do Dispeak.</p><p><a href=\"{resetUrl}\">Criar uma nova senha</a></p><p>O link expira em 30 minutos e só pode ser usado uma vez. Se você não fez esse pedido, ignore este e-mail.</p>"
        });
        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode) return true;
        await LogProviderFailureAsync("recuperação de senha", response, cancellationToken);
        return false;
    }

    public async Task<bool> SendBugReportAsync(AppUser reporter, string title, string description, string? userAgent, CancellationToken cancellationToken)
    {
        var apiKey = configuration["RESEND_API_KEY"];
        var from = configuration["EMAIL_FROM"];
        var to = configuration["BUG_REPORT_EMAIL"];
        if (!IsBugReportConfigured || string.IsNullOrWhiteSpace(apiKey) || string.IsNullOrWhiteSpace(from) || string.IsNullOrWhiteSpace(to))
        {
            logger.LogWarning("Report de bug não enviado: configure RESEND_API_KEY, EMAIL_FROM e BUG_REPORT_EMAIL.");
            return false;
        }

        var safeTitle = System.Net.WebUtility.HtmlEncode(title);
        var safeDescription = System.Net.WebUtility.HtmlEncode(description).ReplaceLineEndings("<br>");
        var safeName = System.Net.WebUtility.HtmlEncode(reporter.DisplayName);
        var safeEmail = System.Net.WebUtility.HtmlEncode(reporter.Email);
        var safeUserAgent = System.Net.WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(userAgent) ? "desconhecido" : userAgent);
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        request.Content = JsonContent.Create(new
        {
            from,
            to = new[] { to },
            subject = $"Novo report de bug — Dispeak: {title}",
            html = $"<h2>Novo report de bug</h2><p><b>{safeTitle}</b></p><p>{safeDescription}</p><hr><p>Enviado por <b>{safeName}</b> ({safeEmail}), id {reporter.Id}.</p><p>User-Agent: {safeUserAgent}</p>"
        });
        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode) return true;
        await LogProviderFailureAsync("report de bug", response, cancellationToken);
        return false;
    }

    /// Relatório automático de transmissão ruim: corpo pronto (QualityReportRules.ComposeEmail) e os logs como anexos .jsonl
    /// (conteúdo em base64, formato de anexo do Resend).
    public async Task<bool> SendQualityReportAsync(string subject, string html, IReadOnlyList<EmailAttachment> attachments, CancellationToken cancellationToken)
    {
        var apiKey = configuration["RESEND_API_KEY"];
        var from = configuration["EMAIL_FROM"];
        var to = QualityReportTo;
        if (!IsQualityReportConfigured || string.IsNullOrWhiteSpace(apiKey) || string.IsNullOrWhiteSpace(from) || string.IsNullOrWhiteSpace(to))
        {
            logger.LogWarning("Relatório de qualidade não enviado: configure RESEND_API_KEY, EMAIL_FROM e QUALITY_REPORT_EMAIL (ou BUG_REPORT_EMAIL).");
            return false;
        }

        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        request.Content = JsonContent.Create(new
        {
            from,
            to = new[] { to },
            subject,
            html,
            attachments = attachments.Select(item => new { filename = item.FileName, content = item.Content }).ToArray()
        });
        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode) return true;
        await LogProviderFailureAsync("relatório de qualidade", response, cancellationToken);
        return false;
    }

    private async Task LogProviderFailureAsync(string operation, HttpResponseMessage response, CancellationToken cancellationToken)
    {
        var providerCode = "unknown";
        var providerMessage = "Resposta sem detalhes.";
        try
        {
            await using var body = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var payload = await JsonDocument.ParseAsync(body, cancellationToken: cancellationToken);
            if (payload.RootElement.TryGetProperty("name", out var name)) providerCode = name.GetString() ?? providerCode;
            else if (payload.RootElement.TryGetProperty("code", out var code)) providerCode = code.GetString() ?? providerCode;
            if (payload.RootElement.TryGetProperty("message", out var message)) providerMessage = message.GetString() ?? providerMessage;
        }
        catch (Exception error) when (error is JsonException or InvalidOperationException)
        {
            providerMessage = "O Resend devolveu uma resposta de erro sem JSON válido.";
        }

        providerMessage = Regex.Replace(providerMessage, @"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", "[email]", RegexOptions.IgnoreCase)
            .ReplaceLineEndings(" ");
        logger.LogError(
            "Falha no Resend durante {Operation}: HTTP {Status}; código {ProviderCode}; motivo {ProviderMessage}",
            operation,
            (int)response.StatusCode,
            providerCode,
            providerMessage.Length > 600 ? providerMessage[..600] : providerMessage);
    }
}

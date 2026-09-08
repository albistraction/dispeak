using System.Net.Http.Headers;
using System.Net.Http.Json;

namespace Circulo.Api;

public sealed class EmailSender(HttpClient httpClient, IConfiguration configuration, ILogger<EmailSender> logger)
{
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
            html = $"<h2>Novo pedido no Concord</h2><p><b>{System.Net.WebUtility.HtmlEncode(user.DisplayName)}</b> ({System.Net.WebUtility.HtmlEncode(user.Email)}) pediu acesso.</p><p><a href=\"{approvalUrl}\">Aprovar esta conta</a></p><p>O link expira em 7 dias.</p>"
        });
        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode) return true;
        logger.LogError("Falha ao enviar e-mail de aprovação: {Status}", response.StatusCode);
        return false;
    }

    public async Task<bool> SendPasswordResetAsync(PasswordResetDelivery delivery, CancellationToken cancellationToken)
    {
        var apiKey = configuration["RESEND_API_KEY"];
        var from = configuration["EMAIL_FROM"];
        var frontendUrl = configuration["FRONTEND_URL"]?.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault()?.TrimEnd('/');
        if (string.IsNullOrWhiteSpace(apiKey) || string.IsNullOrWhiteSpace(from) || string.IsNullOrWhiteSpace(frontendUrl))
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
            subject = "Redefina sua senha do Concord",
            html = $"<h2>Redefinição de senha</h2><p>Olá, <b>{safeName}</b>.</p><p>Recebemos um pedido para trocar sua senha do Concord.</p><p><a href=\"{resetUrl}\">Criar uma nova senha</a></p><p>O link expira em 30 minutos e só pode ser usado uma vez. Se você não fez esse pedido, ignore este e-mail.</p>"
        });
        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode) return true;
        logger.LogError("Falha ao enviar recuperação de senha: {Status}", response.StatusCode);
        return false;
    }
}

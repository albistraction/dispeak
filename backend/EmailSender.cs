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
            html = $"<h2>Novo pedido no Círculo Party</h2><p><b>{System.Net.WebUtility.HtmlEncode(user.DisplayName)}</b> ({System.Net.WebUtility.HtmlEncode(user.Email)}) pediu acesso.</p><p><a href=\"{approvalUrl}\">Aprovar esta conta</a></p><p>O link expira em 7 dias.</p>"
        });
        using var response = await httpClient.SendAsync(request, cancellationToken);
        if (response.IsSuccessStatusCode) return true;
        logger.LogError("Falha ao enviar e-mail de aprovação: {Status}", response.StatusCode);
        return false;
    }
}

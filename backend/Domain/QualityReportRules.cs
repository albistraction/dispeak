using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace Circulo.Api;

public enum QualityReportAction { Wait, Send, SkipDailyLimit }

/// Relatório automático de transmissão ruim (ADR 0006). Regras puras (testadas em
/// tests/backend/QualityReportRulesTests.cs): validação da parte enviada, junção das
/// partes por transmissão (quem transmite + id do stream), quando mandar o e-mail, o
/// limite diário e o texto do e-mail. O banco só executa o que estas regras decidem.
public static partial class QualityReportRules
{
    /// Teto do log de uma parte (texto UTF-8): ~3 min de linhas JSON cabem com folga.
    public const int MaxLogBytes = 512 * 1024;
    public const int MaxSummaryChars = 1000;
    /// Quem transmite + até três espectadores da mesma transmissão; o resto é descartado.
    public const int MaxPartsPerReport = 4;
    /// No máximo isto de e-mails em DailyWindow, contado no banco (vale entre reinícios e instâncias).
    public const int DailyEmailLimit = 5;
    public static readonly TimeSpan DailyWindow = TimeSpan.FromHours(24);
    /// Só um lado chegou: espera isto (desde a primeira parte) pelo outro antes de mandar assim mesmo.
    public static readonly TimeSpan LonePartWait = TimeSpan.FromMinutes(4);
    /// Falha do Resend: tenta de novo na próxima varredura, até este número de vezes.
    public const int MaxSendAttempts = 3;

    /// Os dois casos do relatório (ADR 0006): transmissão ruim e, desde 2026-11-12, "clicou em Assistir e nunca abriu".
    /// Ausente no corpo (cliente antigo) = transmissão ruim. O primeiro a criar o relatório da transmissão decide o caso.
    public const string KindQuality = "quality";
    public const string KindWatchFailed = "watch_failed";
    /// Desde 2026-12-02 (mesmo ADR): a chamada da própria pessoa ficou presa sem conexão. Uma parte só (`sender`, a própria
    /// pessoa), sai na próxima varredura e tem limite diário PRÓPRIO, para não tirar a vez dos relatórios de transmissão.
    public const string KindConnection = "connection";

    public static string KindOf(QualityReportRequest input) => string.IsNullOrEmpty(input.Kind) ? KindQuality : input.Kind;

    [GeneratedRegex("^[A-Za-z0-9-]{8,64}$")]
    private static partial Regex ReportIdPattern();

    /// Mensagem de erro em pt-BR, ou null quando a parte é válida. `authorId` = usuário autenticado.
    public static string? Validate(QualityReportRequest input, Guid authorId)
    {
        if (input.ReportId is null || !ReportIdPattern().IsMatch(input.ReportId)) return "Identificador do relatório inválido.";
        if (input.Role is not ("viewer" or "sender")) return "Papel inválido: use viewer ou sender.";
        if (KindOf(input) is not (KindQuality or KindWatchFailed or KindConnection)) return "Tipo de relatório inválido: use quality, watch_failed ou connection.";
        if (KindOf(input) == KindConnection && (input.Role != "sender" || input.BroadcasterUserId != authorId)) return "O relatório de conexão é só da própria pessoa.";
        if (input.BroadcasterUserId == Guid.Empty) return "Informe quem transmitia.";
        if (input.Role == "sender" && input.BroadcasterUserId != authorId) return "Só quem transmite envia a parte de quem transmite.";
        if (input.Role == "viewer" && input.BroadcasterUserId == authorId) return "Quem assiste não pode ser quem transmite.";
        if (string.IsNullOrWhiteSpace(input.StreamId) || input.StreamId.Length > 128 || input.StreamId.Any(char.IsControl)) return "Identificador da transmissão inválido.";
        if ((input.Summary?.Length ?? 0) > MaxSummaryChars) return $"O resumo passa de {MaxSummaryChars} caracteres.";
        if (string.IsNullOrWhiteSpace(input.Log)) return "O log da transmissão está vazio.";
        if (Encoding.UTF8.GetByteCount(input.Log) > MaxLogBytes) return "O log da transmissão passa de 512 KB.";
        return null;
    }

    /// A parte entra no relatório desta transmissão? Relatório já enviado (ou descartado pelo limite), parte repetida da
    /// mesma pessoa no mesmo papel, ou relatório cheio = descarta (nunca vira segundo e-mail da mesma transmissão).
    public static bool AcceptPart(QualityReportState report, Guid authorId, string role) =>
        report.EmailedAt is null && report.SkippedReason is null
        && !report.Parts.Contains(new QualityReportPartKey(authorId, role))
        && report.Parts.Count < MaxPartsPerReport;

    /// Decide cada relatório pendente: pronto = os dois lados chegaram, ou só um e já passou LonePartWait. Pronto e dentro
    /// do limite diário = manda; pronto e acima = descarta (só aviso no log). Os mais antigos primeiro.
    /// `emailedInWindow` conta só os de transmissão (quality + watch_failed); `emailedConnectionInWindow`, os de conexão —
    /// cada família tem os seus DailyEmailLimit. O de conexão tem uma parte só e está pronto assim que chega.
    public static IReadOnlyList<(Guid Id, QualityReportAction Action)> Plan(IEnumerable<PendingQualityReport> pending, int emailedInWindow, DateTimeOffset now, int emailedConnectionInWindow = 0)
    {
        var sent = emailedInWindow;
        var sentConnection = emailedConnectionInWindow;
        var plan = new List<(Guid, QualityReportAction)>();
        foreach (var report in pending.OrderBy(item => item.CreatedAt))
        {
            var connection = report.Kind == KindConnection;
            var ready = connection ? report.HasSender : (report.HasViewer && report.HasSender) || now - report.CreatedAt >= LonePartWait;
            if (!ready) { plan.Add((report.Id, QualityReportAction.Wait)); continue; }
            if ((connection ? sentConnection : sent) >= DailyEmailLimit) { plan.Add((report.Id, QualityReportAction.SkipDailyLimit)); continue; }
            if (connection) sentConnection++; else sent++;
            plan.Add((report.Id, QualityReportAction.Send));
        }
        return plan;
    }

    /// E-mail do relatório de conexão presa: a linha do tempo da reconexão de uma pessoa, anexada como .jsonl.
    static (string Subject, string Html, IReadOnlyList<EmailAttachment> Attachments) ComposeConnectionEmail(QualityReportEmail report)
    {
        var subject = $"Chamada presa reconectando — {report.BroadcasterName} ({report.CreatedAt:dd/MM HH:mm} UTC)";
        var html = new StringBuilder();
        html.Append("<h2>Relatório automático: chamada presa sem conexão</h2><p>A chamada desta pessoa ficou sem se conectar de novo por tempo demais (ou o app precisou refazer a conexão do zero).</p>");
        html.Append($"<p><b>Quem:</b> {WebUtility.HtmlEncode(report.BroadcasterName)} (id {report.BroadcasterId})<br><b>Quando:</b> {report.CreatedAt:yyyy-MM-dd HH:mm:ss} UTC<br><b>Chamada:</b> {report.RoomId}<br><b>Episódio:</b> {WebUtility.HtmlEncode(report.StreamId)}</p>");
        foreach (var part in report.Parts.OrderBy(item => item.CreatedAt))
            html.Append($"<p>{WebUtility.HtmlEncode(part.Summary)}</p><p style=\"color:#666\">Relatório {WebUtility.HtmlEncode(part.ClientReportId)} · recebido {part.CreatedAt:HH:mm:ss} UTC · {part.Log.Count(ch => ch == '\n')} linhas</p>");
        html.Append("<hr><p style=\"color:#666\">Só estados e números da conexão (ADR 0006, extensão de 2026-12-02): fases da reconexão, códigos de fechamento, status HTTP do pedido de entrada, tentativas, estado dos pares (só contagem e estado), visibilidade da página e se o navegador dizia estar on-line. Nada de imagem, som, IP, candidato ICE, SDP ou token.</p>");
        var attachments = report.Parts.OrderBy(item => item.CreatedAt).Select((part, index) => new EmailAttachment(
            $"{index + 1:00}-conexao-{FileSafe(part.AuthorName)}.jsonl",
            Convert.ToBase64String(Encoding.UTF8.GetBytes(part.Log)))).ToList();
        return (subject, html.ToString(), attachments);
    }

    static string RoleLabel(string role) => role == "sender" ? "quem transmite" : "quem assiste";

    static string FileSafe(string value)
    {
        var clean = new string(value.Normalize(NormalizationForm.FormD).Where(ch => char.IsAsciiLetterOrDigit(ch) || ch is '-' or '_').ToArray());
        return clean.Length == 0 ? "pessoa" : clean.Length > 32 ? clean[..32] : clean;
    }

    /// Assunto, corpo HTML e anexos .jsonl (um por parte) do e-mail ao dono. Só nomes, ids, horários e o log de estatísticas.
    public static (string Subject, string Html, IReadOnlyList<EmailAttachment> Attachments) ComposeEmail(QualityReportEmail report)
    {
        var viewers = report.Parts.Where(part => part.Role == "viewer").Select(part => part.AuthorName).Distinct().ToList();
        if (report.Kind == KindConnection) return ComposeConnectionEmail(report);
        var watchFailed = report.Kind == KindWatchFailed;
        var subject = $"{(watchFailed ? "Não conseguiu assistir" : "Transmissão ruim")} — {report.BroadcasterName} ({report.CreatedAt:dd/MM HH:mm} UTC)";
        var html = new StringBuilder();
        html.Append(watchFailed ? "<h2>Relatório automático: não conseguiu assistir à transmissão</h2><p>Alguém clicou em Assistir e a tela nunca abriu (o erro não foi \"a transmissão acabou\").</p>" : "<h2>Relatório automático de transmissão ruim</h2>");
        html.Append($"<p><b>Quem transmitia:</b> {WebUtility.HtmlEncode(report.BroadcasterName)} (id {report.BroadcasterId})<br>");
        html.Append($"<b>Quem assistia:</b> {(viewers.Count == 0 ? "nenhuma parte de quem assiste chegou" : WebUtility.HtmlEncode(string.Join(", ", viewers)))}<br>");
        html.Append($"<b>Quando:</b> {report.CreatedAt:yyyy-MM-dd HH:mm:ss} UTC<br><b>Chamada:</b> {report.RoomId}<br><b>Transmissão:</b> {WebUtility.HtmlEncode(report.StreamId)}</p>");
        if (!report.Parts.Any(part => part.Role == "sender")) html.Append(watchFailed ? "<p><i>A parte de quem transmite não chegou (desligou o relatório, saiu, o navegador fechou ou o canal P2P com quem assistia não estava aberto).</i></p>" : "<p><i>A parte de quem transmite não chegou (desligou o relatório, saiu ou o navegador fechou).</i></p>");
        foreach (var part in report.Parts.OrderBy(item => item.CreatedAt))
            html.Append($"<h3>{WebUtility.HtmlEncode(part.AuthorName)} — {RoleLabel(part.Role)}</h3><p>{WebUtility.HtmlEncode(part.Summary)}</p><p style=\"color:#666\">Relatório {WebUtility.HtmlEncode(part.ClientReportId)} · recebido {part.CreatedAt:HH:mm:ss} UTC · {part.Log.Count(ch => ch == '\n')} linhas</p>");
        html.Append(watchFailed
            ? "<hr><p style=\"color:#666\">Só estados e números técnicos da conexão (ADR 0006, extensão de 2026-11-12): nada de imagem, som, IP, candidato ICE (só o tipo do par), SDP ou token. Logs anexados em .jsonl: o de quem assiste tem uma linha \"watch\" por segundo do \"Conectando…\"; o de quem transmite, o log de envio da tela (se havia) e uma linha \"sender-state\".</p>"
            : "<hr><p style=\"color:#666\">Só estatísticas técnicas da transmissão de tela (ADR 0006): nada de imagem, som, IP ou candidato ICE. Logs anexados em .jsonl (uma linha JSON por segundo, o mesmo formato do \"Copiar log\" do painel de depuração).</p>");
        var attachments = report.Parts.OrderBy(item => item.CreatedAt).Select((part, index) => new EmailAttachment(
            $"{index + 1:00}-{(part.Role == "sender" ? "transmissor" : "espectador")}-{FileSafe(part.AuthorName)}.jsonl",
            Convert.ToBase64String(Encoding.UTF8.GetBytes(part.Log)))).ToList();
        return (subject, html.ToString(), attachments);
    }
}

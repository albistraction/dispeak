using System.Text;
using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

/// Relatório automático de transmissão ruim (ADR 0006): validação da parte, um e-mail por transmissão, junção das partes
/// de quem assiste e de quem transmite, espera pelo outro lado e limite de 5 e-mails em 24 h.
public class QualityReportRulesTests
{
    static readonly Guid Viewer = Guid.NewGuid();
    static readonly Guid Sender = Guid.NewGuid();
    static readonly DateTimeOffset Now = new(2026, 11, 11, 20, 30, 0, TimeSpan.Zero);

    static QualityReportRequest Part(string role = "viewer", Guid? broadcaster = null, string? log = "{\"log\":\"dispeak-transmissao\"}\n{\"dir\":\"in\"}") =>
        new("0f8e7d6c-1234-4abc-9def-001122334455", role, broadcaster ?? Sender, "stream-abc", "Quem assiste detectou 22 de 30 s com problema.", log);

    [Fact]
    public void Parte_valida_de_quem_assiste_e_de_quem_transmite_passa()
    {
        Assert.Null(QualityReportRules.Validate(Part(), Viewer));
        Assert.Null(QualityReportRules.Validate(Part("sender"), Sender));
    }

    [Fact]
    public void Rejeita_log_acima_de_512_KB()
    {
        var big = new string('x', QualityReportRules.MaxLogBytes + 1);
        Assert.Equal("O log da transmissão passa de 512 KB.", QualityReportRules.Validate(Part(log: big), Viewer));
        // acentos contam em bytes UTF-8, não em caracteres
        var accented = new string('ç', QualityReportRules.MaxLogBytes / 2 + 1);
        Assert.NotNull(QualityReportRules.Validate(Part(log: accented), Viewer));
        Assert.Null(QualityReportRules.Validate(Part(log: new string('x', QualityReportRules.MaxLogBytes)), Viewer));
    }

    [Fact]
    public void Rejeita_papel_trocado_identificador_estranho_e_log_vazio()
    {
        Assert.NotNull(QualityReportRules.Validate(Part("sender"), Viewer)); // só quem transmite manda a parte "sender"
        Assert.NotNull(QualityReportRules.Validate(Part("viewer", Viewer), Viewer)); // quem assiste não é quem transmite
        Assert.NotNull(QualityReportRules.Validate(Part() with { Role = "admin" }, Viewer));
        Assert.NotNull(QualityReportRules.Validate(Part() with { ReportId = "<script>" }, Viewer));
        Assert.NotNull(QualityReportRules.Validate(Part() with { StreamId = "a\nb" }, Viewer));
        Assert.NotNull(QualityReportRules.Validate(Part(log: "  "), Viewer));
        Assert.NotNull(QualityReportRules.Validate(Part() with { Summary = new string('s', 1001) }, Viewer));
    }

    [Fact]
    public void Uma_transmissao_vira_um_relatorio_so_partes_depois_do_envio_sao_descartadas()
    {
        var empty = new QualityReportState(null, null, []);
        Assert.True(QualityReportRules.AcceptPart(empty, Viewer, "viewer"));
        var withViewer = empty with { Parts = [new QualityReportPartKey(Viewer, "viewer")] };
        Assert.False(QualityReportRules.AcceptPart(withViewer, Viewer, "viewer")); // mesma pessoa, mesmo papel
        Assert.True(QualityReportRules.AcceptPart(withViewer, Sender, "sender")); // o outro lado junta no mesmo relatório
        Assert.True(QualityReportRules.AcceptPart(withViewer, Guid.NewGuid(), "viewer")); // outro espectador da mesma transmissão
        Assert.False(QualityReportRules.AcceptPart(withViewer with { EmailedAt = Now }, Sender, "sender")); // já foi: nada de 2º e-mail
        Assert.False(QualityReportRules.AcceptPart(withViewer with { SkippedReason = "limite diário" }, Sender, "sender"));
        var full = new QualityReportState(null, null, Enumerable.Range(0, QualityReportRules.MaxPartsPerReport).Select(_ => new QualityReportPartKey(Guid.NewGuid(), "viewer")).ToList());
        Assert.False(QualityReportRules.AcceptPart(full, Sender, "sender"));
    }

    [Fact]
    public void Manda_quando_os_dois_lados_chegam_ou_depois_de_4_min_so_com_um()
    {
        var both = new PendingQualityReport(Guid.NewGuid(), Now.AddMinutes(-1), HasViewer: true, HasSender: true);
        var loneFresh = new PendingQualityReport(Guid.NewGuid(), Now.AddMinutes(-2), HasViewer: true, HasSender: false);
        var loneOld = new PendingQualityReport(Guid.NewGuid(), Now - QualityReportRules.LonePartWait, HasViewer: false, HasSender: true);
        var plan = QualityReportRules.Plan([both, loneFresh, loneOld], emailedInWindow: 0, Now).ToDictionary(item => item.Id, item => item.Action);
        Assert.Equal(QualityReportAction.Send, plan[both.Id]);
        Assert.Equal(QualityReportAction.Wait, plan[loneFresh.Id]);
        Assert.Equal(QualityReportAction.Send, plan[loneOld.Id]);
    }

    [Fact]
    public void No_maximo_5_emails_em_24_h_o_resto_e_descartado()
    {
        var pending = Enumerable.Range(0, 4).Select(index => new PendingQualityReport(Guid.NewGuid(), Now.AddMinutes(-10 - index), true, true)).ToList();
        var plan = QualityReportRules.Plan(pending, emailedInWindow: 3, Now);
        Assert.Equal(2, plan.Count(item => item.Action == QualityReportAction.Send));
        Assert.Equal(2, plan.Count(item => item.Action == QualityReportAction.SkipDailyLimit));
        // os mais antigos saem primeiro
        Assert.Equal(QualityReportAction.Send, plan.Single(item => item.Id == pending[3].Id).Action);
        Assert.All(QualityReportRules.Plan(pending, QualityReportRules.DailyEmailLimit, Now), item => Assert.Equal(QualityReportAction.SkipDailyLimit, item.Action));
    }

    [Fact]
    public void Relatorio_de_conexao_sai_na_hora_com_limite_proprio_e_so_da_propria_pessoa()
    {
        var connection = new PendingQualityReport(Guid.NewGuid(), Now, HasViewer: false, HasSender: true, QualityReportRules.KindConnection);
        var quality = new PendingQualityReport(Guid.NewGuid(), Now.AddMinutes(-1), HasViewer: true, HasSender: true);
        // limite de transmissão esgotado não segura o de conexão (e vice-versa)
        var plan = QualityReportRules.Plan([connection, quality], QualityReportRules.DailyEmailLimit, Now, emailedConnectionInWindow: 0).ToDictionary(item => item.Id, item => item.Action);
        Assert.Equal(QualityReportAction.Send, plan[connection.Id]);
        Assert.Equal(QualityReportAction.SkipDailyLimit, plan[quality.Id]);
        Assert.Equal(QualityReportAction.SkipDailyLimit, QualityReportRules.Plan([connection], 0, Now, QualityReportRules.DailyEmailLimit).Single().Action);

        var own = new QualityReportRequest("conexao-12345678", "sender", Sender, "conexao-abcdef", "presa 95 s", "{\"at\":1}\n", QualityReportRules.KindConnection);
        Assert.Null(QualityReportRules.Validate(own, Sender));
        Assert.NotNull(QualityReportRules.Validate(own, Guid.NewGuid())); // não relata a conexão de outra pessoa
        Assert.NotNull(QualityReportRules.Validate(own with { Role = "viewer", BroadcasterUserId = Guid.NewGuid() }, Sender));

        var (subject, html, attachments) = QualityReportRules.ComposeEmail(new QualityReportEmail(Guid.NewGuid(), Guid.NewGuid(), Sender, "Ana", "conexao-abcdef", Now,
            [new QualityReportPartView(Sender, "Ana", "sender", "conexao-12345678", "presa 95 s", "{\"at\":1}\n", Now)], QualityReportRules.KindConnection));
        Assert.StartsWith("Chamada presa reconectando — Ana", subject);
        Assert.Contains("presa 95 s", html);
        Assert.EndsWith(".jsonl", Assert.Single(attachments).FileName);
    }

    [Fact]
    public void Email_junta_as_partes_com_resumo_em_portugues_e_logs_anexados()
    {
        var report = new QualityReportEmail(Guid.NewGuid(), Guid.NewGuid(), Sender, "Ana <b>", "stream-abc", Now, [
            new QualityReportPartView(Viewer, "Bruno", "viewer", "rid-1", "Quem assiste detectou 22 de 30 s com problema: perda de pacotes acima de 2 % (22 s).", "{\"a\":1}\n{\"b\":2}\n", Now.AddMinutes(3)),
            new QualityReportPartView(Sender, "Ana <b>", "sender", "rid-1", "Parte de quem transmite, enviada a pedido do outro lado.", "{\"c\":3}\n", Now.AddMinutes(3).AddSeconds(5)),
        ]);
        var (subject, html, attachments) = QualityReportRules.ComposeEmail(report);
        Assert.StartsWith("Transmissão ruim — Ana <b>", subject);
        Assert.Contains("Quem transmitia:</b> Ana &lt;b&gt;", html); // nome escapado no HTML
        Assert.Contains("Quem assistia:</b> Bruno", html);
        Assert.Contains("perda de pacotes acima de 2 %", html);
        Assert.DoesNotContain("A parte de quem transmite não chegou", html);
        Assert.Equal(2, attachments.Count);
        Assert.Equal("01-espectador-Bruno.jsonl", attachments[0].FileName);
        Assert.Equal("02-transmissor-Anab.jsonl", attachments[1].FileName);
        Assert.Equal("{\"a\":1}\n{\"b\":2}\n", Encoding.UTF8.GetString(Convert.FromBase64String(attachments[0].Content)));
    }

    [Fact]
    public void Tipo_do_relatorio_ausente_e_transmissao_ruim_e_so_aceita_os_tres_tipos()
    {
        Assert.Equal(QualityReportRules.KindQuality, QualityReportRules.KindOf(Part()));
        Assert.Equal(QualityReportRules.KindQuality, QualityReportRules.KindOf(Part() with { Kind = "" }));
        Assert.Equal(QualityReportRules.KindWatchFailed, QualityReportRules.KindOf(Part() with { Kind = "watch_failed" }));
        Assert.Null(QualityReportRules.Validate(Part() with { Kind = "quality" }, Viewer));
        Assert.Null(QualityReportRules.Validate(Part() with { Kind = "watch_failed" }, Viewer));
        Assert.Null(QualityReportRules.Validate(Part("sender") with { Kind = "watch_failed" }, Sender));
        Assert.Equal("Tipo de relatório inválido: use quality, watch_failed ou connection.", QualityReportRules.Validate(Part() with { Kind = "analytics" }, Viewer));
        Assert.NotNull(QualityReportRules.Validate(Part() with { Kind = "WATCH_FAILED" }, Viewer));
        // a chave estável de quem assiste sem anúncio (sem-anuncio-<página>) é um streamId válido
        Assert.Null(QualityReportRules.Validate(Part() with { Kind = "watch_failed", StreamId = "sem-anuncio-0f8e7d6c" }, Viewer));
    }

    [Fact]
    public void Email_de_quem_nao_conseguiu_assistir_tem_assunto_e_titulo_proprios()
    {
        var report = new QualityReportEmail(Guid.NewGuid(), Guid.NewGuid(), Sender, "Ana", "stream-abc", Now, [
            new QualityReportPartView(Viewer, "Bruno", "viewer", "rid-2", "Quem assiste clicou em Assistir e a transmissão não abriu.", "{\"dir\":\"watch\"}\n", Now),
        ], QualityReportRules.KindWatchFailed);
        var (subject, html, attachments) = QualityReportRules.ComposeEmail(report);
        Assert.StartsWith("Não conseguiu assistir — Ana", subject);
        Assert.DoesNotContain("Transmissão ruim", subject);
        Assert.Contains("não conseguiu assistir à transmissão", html);
        Assert.Contains("o canal P2P com quem assistia não estava aberto", html);
        Assert.Single(attachments);
        // relatório sem tipo continua sendo o de transmissão ruim
        Assert.StartsWith("Transmissão ruim — Ana", QualityReportRules.ComposeEmail(report with { Kind = QualityReportRules.KindQuality }).Subject);
    }

    [Fact]
    public void Nao_conseguiu_assistir_divide_o_limite_diario_e_nunca_gera_segundo_email_da_mesma_transmissao()
    {
        // o limite é contado sobre a mesma tabela: 5 e-mails de qualquer tipo em 24 h esgotam também os de "não conseguiu assistir"
        var pending = new[] { new PendingQualityReport(Guid.NewGuid(), Now.AddMinutes(-5), true, true) };
        Assert.Equal(QualityReportAction.SkipDailyLimit, QualityReportRules.Plan(pending, QualityReportRules.DailyEmailLimit, Now).Single().Action);
        var emailed = new QualityReportState(Now, null, [new QualityReportPartKey(Viewer, "viewer")]);
        Assert.False(QualityReportRules.AcceptPart(emailed, Sender, "sender"));
    }

    [Fact]
    public void Email_so_com_quem_assiste_avisa_que_a_parte_de_quem_transmite_nao_chegou()
    {
        var report = new QualityReportEmail(Guid.NewGuid(), Guid.NewGuid(), Sender, "Ana", "s", Now, [new QualityReportPartView(Viewer, "Bruno", "viewer", "rid-1", "resumo", "{}\n", Now)]);
        Assert.Contains("A parte de quem transmite não chegou", QualityReportRules.ComposeEmail(report).Html);
    }
}

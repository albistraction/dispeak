using System.Text.Json;
using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

// O manifesto do desktop sai inteiro do releases.win.json do Velopack — só
// DESKTOP_FEED_URL é configurado. Fixture no formato real gerado pelo `vpk pack`.
public class DesktopFeedServiceTests
{
    private const string Feed = "https://github.com/dono/repo/releases/latest/download/";

    private static DesktopUpdateManifest? Parse(string json, bool mandatory = false) =>
        DesktopFeedService.FromFeed(JsonDocument.Parse(json).RootElement, Feed, mandatory);

    [Fact]
    public void Escolhe_o_pacote_completo_de_maior_versao_e_ignora_deltas()
    {
        var manifest = Parse("""
            {"Assets":[
              {"PackageId":"ConcordDesktop","Version":"0.7.9","Type":"Full","SHA256":"AAA"},
              {"PackageId":"ConcordDesktop","Version":"0.7.41","Type":"Delta","SHA256":"DELTA"},
              {"PackageId":"ConcordDesktop","Version":"0.7.41","Type":"Full","SHA256":"BBB"},
              {"PackageId":"ConcordDesktop","Version":"0.7.40","Type":"Full","SHA256":"CCC"}
            ]}
            """);

        Assert.NotNull(manifest);
        Assert.Equal("0.7.41", manifest!.Version); // 0.7.41 > 0.7.9: comparação numérica, não de texto
        Assert.Equal("0.7.41", manifest.MinimumVersion);
        Assert.Equal("BBB", manifest.Sha256);
        Assert.Equal(Feed + "ConcordDesktop-win-Setup.exe", manifest.DownloadUrl);
        Assert.Equal(Feed, manifest.FeedUrl);
        Assert.Equal(Feed + "Dispeak-linux-x86_64.tar.gz", manifest.LinuxDownloadUrl);
        Assert.False(manifest.Mandatory);
    }

    [Fact]
    public void Feed_vazio_ou_sem_pacote_completo_nao_gera_manifesto()
    {
        Assert.Null(Parse("""{"Assets":[]}"""));
        Assert.Null(Parse("""{"Assets":[{"Version":"1.0.0","Type":"Delta","SHA256":"X"}]}"""));
        Assert.Null(Parse("""{"Outro":1}"""));
    }

    [Fact]
    public void Mandatory_vem_da_configuracao()
    {
        var manifest = Parse("""{"Assets":[{"Version":"1.0.0","Type":"Full","SHA256":"X"}]}""", mandatory: true);
        Assert.True(manifest!.Mandatory);
    }
}

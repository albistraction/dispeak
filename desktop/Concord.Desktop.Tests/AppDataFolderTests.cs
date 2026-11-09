using System.IO;
using Concord.Desktop.Configuration;
using Xunit;

namespace Concord.Desktop.Tests;

public sealed class AppDataFolderTests : IDisposable
{
    private readonly string _localAppData = Directory.CreateTempSubdirectory("dispeak-appdata-").FullName;
    private string Legacy => Path.Combine(_localAppData, "Concord");
    private string Current => Path.Combine(_localAppData, "Dispeak");

    public void Dispose() => Directory.Delete(_localAppData, recursive: true);

    [Fact]
    public void Pasta_antiga_inteira_vira_a_nova_com_o_perfil_do_WebView2()
    {
        Directory.CreateDirectory(Path.Combine(Legacy, "WebView2", "EBWebView"));
        File.WriteAllText(Path.Combine(Legacy, "WebView2", "EBWebView", "Cookies"), "sessao");
        File.WriteAllText(Path.Combine(Legacy, "theme"), "dark");

        Assert.True(AppDataFolder.MigrateLegacy(_localAppData));

        Assert.False(Directory.Exists(Legacy));
        Assert.Equal("sessao", File.ReadAllText(Path.Combine(Current, "WebView2", "EBWebView", "Cookies")));
        Assert.Equal("dark", File.ReadAllText(Path.Combine(Current, "theme")));
        Assert.Equal(Current, AppDataFolder.Resolve(_localAppData));
    }

    [Fact]
    public void Pasta_nova_existente_nunca_e_sobrescrita()
    {
        Directory.CreateDirectory(Legacy);
        Directory.CreateDirectory(Current);
        File.WriteAllText(Path.Combine(Current, "theme"), "light");

        Assert.False(AppDataFolder.MigrateLegacy(_localAppData));

        Assert.Equal("light", File.ReadAllText(Path.Combine(Current, "theme")));
        Assert.Equal(Current, AppDataFolder.Resolve(_localAppData));
    }

    [Fact]
    public void Primeira_instalacao_usa_a_pasta_nova()
    {
        Assert.False(AppDataFolder.MigrateLegacy(_localAppData));
        Assert.Equal(Current, AppDataFolder.Resolve(_localAppData));
    }

    [Fact]
    public void Arquivo_preso_mantem_a_pasta_antiga_nesta_abertura()
    {
        Directory.CreateDirectory(Legacy);
        using (File.Open(Path.Combine(Legacy, "capture-trace.log"), FileMode.Create, FileAccess.ReadWrite, FileShare.None))
        {
            Assert.False(AppDataFolder.MigrateLegacy(_localAppData));
            Assert.Equal(Legacy, AppDataFolder.Resolve(_localAppData));
        }
        Assert.True(AppDataFolder.MigrateLegacy(_localAppData)); // próxima abertura
    }
}

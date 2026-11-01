using System.IO;
using Microsoft.Win32;

namespace Concord.Desktop.Shell;

/// <summary>
/// Tema da tela de início. Ela abre antes da página web (que guarda a escolha do
/// usuário no <c>localStorage</c> do WebView2, chave <c>concord-theme</c>), então o
/// app nativo lembra o último tema que a página usou num arquivo pequeno; na
/// primeira abertura, segue o tema de apps do Windows.
/// </summary>
public static class SplashTheme
{
    private static string FilePath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Concord", "theme");

    /// <summary>"dark" ou "light".</summary>
    public static string Load()
    {
        try
        {
            if (File.Exists(FilePath) && Normalize(File.ReadAllText(FilePath)) is { } saved) return saved;
        }
        catch (IOException) { /* arquivo preso ou corrompido: cai no tema do Windows */ }
        catch (UnauthorizedAccessException) { /* idem */ }
        return WindowsPrefersLight() ? "light" : "dark";
    }

    /// <summary>Grava o tema que a página está usando (o resultado JSON de
    /// <c>localStorage.getItem('concord-theme')</c>). Valor desconhecido é ignorado.</summary>
    public static void Save(string? scriptResult)
    {
        if (Normalize(scriptResult) is not { } theme) return;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
            File.WriteAllText(FilePath, theme);
        }
        catch (IOException) { /* melhor esforço: na próxima abertura vale o tema do Windows */ }
        catch (UnauthorizedAccessException) { /* idem */ }
    }

    /// <summary>Aceita <c>dark</c>/<c>light</c>, com ou sem as aspas do resultado JSON do WebView2.</summary>
    public static string? Normalize(string? value) => value?.Trim().Trim('"').ToLowerInvariant() switch
    {
        "dark" => "dark",
        "light" => "light",
        _ => null,
    };

    private static bool WindowsPrefersLight()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return key?.GetValue("AppsUseLightTheme") is int value && value == 1;
        }
        catch (System.Security.SecurityException) { return false; }
    }
}

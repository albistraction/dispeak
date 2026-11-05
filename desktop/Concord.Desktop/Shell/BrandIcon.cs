using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace Concord.Desktop.Shell;

/// <summary>
/// O logo do Concord em cada superfície nativa, igual ao da web (<c>public/concord-mark-dark.png</c>):
/// a perninha de baixo é tinta quase preta e some em fundo escuro, então no escuro entra
/// <c>Assets/concord-dark.ico</c>, a mesma escala de verde-oliva subida de tom.
/// Janelas próprias (tela de início, menu da bandeja) seguem o tema da página; o que o
/// Windows desenha (bandeja, barra de tarefas) segue o tema da barra de tarefas.
/// O ícone do .exe e do atalho é fixo (o Windows não troca por tema): <c>Assets/concord-app.ico</c>,
/// numa escala intermediária visível nos dois.
/// </summary>
public static class BrandIcon
{
    public static Uri IcoUri(bool dark) => new($"pack://application:,,,/Assets/{(dark ? "concord-dark.ico" : "concord.ico")}");

    /// <summary>O menor quadro com pelo menos <paramref name="minSize"/> px (nítido em 150–200%); sem ele, o maior.</summary>
    public static BitmapSource? LoadFrame(bool dark, int minSize)
    {
        try
        {
            var decoder = BitmapDecoder.Create(IcoUri(dark), BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
            return decoder.Frames.Where(frame => frame.PixelWidth >= minSize).OrderBy(frame => frame.PixelWidth).FirstOrDefault()
                ?? decoder.Frames.OrderByDescending(frame => frame.PixelWidth).FirstOrDefault();
        }
        catch (Exception ex) when (ex is NotSupportedException or System.IO.IOException) { return null; /* sem logo, o resto da janela funciona */ }
    }

    /// <summary>Ícone da janela (botão da barra de tarefas e Alt+Tab), no tema da barra de tarefas.</summary>
    public static BitmapFrame? WindowIcon()
    {
        try { return BitmapFrame.Create(IcoUri(!TaskbarIsLight())); }
        catch (Exception ex) when (ex is NotSupportedException or System.IO.IOException) { return null; }
    }

    /// <summary>Barra de tarefas/bandeja clara (<c>SystemUsesLightTheme</c>). Sem a chave, escura — o padrão do Windows 11.</summary>
    public static bool TaskbarIsLight()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return key?.GetValue("SystemUsesLightTheme") is int value && value == 1;
        }
        catch (System.Security.SecurityException) { return false; }
    }
}

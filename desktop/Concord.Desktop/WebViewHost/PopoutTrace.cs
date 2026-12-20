using System.IO;
using Concord.Desktop.Configuration;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.WebViewHost;

/// <summary>
/// Registro curto de por que a janela de transmissão não abriu: motivo e versão do runtime do WebView2, nada de
/// mídia, URL ou dado da pessoa. Fica em <see cref="DesktopEnvironment.PopoutTraceFile"/> para quem tiver o
/// problema mandar o arquivo; passa de 64 KB, recomeça.
/// </summary>
internal static class PopoutTrace
{
    private const long MaxBytes = 64 * 1024;
    private static readonly object Gate = new();

    public static void Write(string reason, CoreWebView2Environment? environment)
    {
        string runtime;
        try { runtime = environment?.BrowserVersionString ?? "?"; }
        catch (Exception) { runtime = "?"; }
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} webview2={runtime} {reason}{Environment.NewLine}";
        lock (Gate)
        {
            try
            {
                var path = DesktopEnvironment.PopoutTraceFile;
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                if (File.Exists(path) && new FileInfo(path).Length > MaxBytes) File.Delete(path);
                File.AppendAllText(path, line);
            }
            catch (IOException) { /* diagnóstico de melhor esforço: não derruba a janela principal */ }
            catch (UnauthorizedAccessException) { }
        }
    }
}

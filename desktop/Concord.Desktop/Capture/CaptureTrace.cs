using System.IO;
using Concord.Desktop.Configuration;

namespace Concord.Desktop.Capture;

/// <summary>Arquivo de diagnóstico da captura nativa, só com
/// <c>CONCORD_CAPTURE_TRACE=1</c>. Fica na máquina do usuário (nada sai dela)
/// e é escrito no máximo uma vez por segundo pela thread de captura, mais os
/// eventos de início/fim — nunca por quadro.</summary>
internal static class CaptureTrace
{
    private static readonly object Gate = new();
    public static readonly bool Enabled = DesktopEnvironment.CaptureTraceEnabled;

    public static void Write(string message)
    {
        if (!Enabled) return;
        try
        {
            lock (Gate)
            {
                var path = DesktopEnvironment.CaptureTraceFile;
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                File.AppendAllText(path, $"{DateTime.Now:HH:mm:ss.fff} {message}{Environment.NewLine}");
            }
        }
        catch (IOException) { /* diagnóstico nunca derruba a captura */ }
        catch (UnauthorizedAccessException) { }
    }
}

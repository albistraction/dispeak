using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Concord.Desktop.Capture;

/// <summary>
/// Lista telas inteiras e janelas de topo, visíveis, pertencentes à mesma
/// sessão do Windows do usuário atual — nunca processos de outra sessão
/// (RDP/fast user switching) nem janelas invisíveis/ferramenta. É a única
/// fonte de "processId"/"windowHandle" que o frontend recebe;
/// <see cref="NativeCaptureCoordinator"/> não confia em nenhum valor que não
/// tenha vindo daqui.
/// </summary>
public sealed class ProcessEnumerator
{
    private const int ThumbnailWidth = 240;
    private const int ThumbnailHeight = 135;

    /// <summary>Última exceção capturada dentro de um callback de enumeração
    /// (EnumDisplayMonitors/EnumWindows), só para diagnóstico — nunca deveria
    /// acontecer, já que cada callback já se protege sozinho, mas se algo
    /// escapar por uma via inesperada isto dá visibilidade em vez de silêncio.</summary>
    public string? LastEnumerationDiagnostic { get; private set; }

    /// <summary>Telas primeiro (como o seletor do Discord), depois janelas.</summary>
    public IReadOnlyList<CaptureTarget> ListCaptureTargets()
    {
        var results = new List<CaptureTarget>();
        string screenNote, windowNote;
        try { var screens = ListScreenTargets(); results.AddRange(screens.Targets); screenNote = screens.Note; }
        catch (Exception ex) { screenNote = $"lançou {ex.GetType().Name} — {ex.Message}"; }
        try { var windows = ListWindowTargets(); results.AddRange(windows.Targets); windowNote = windows.Note; }
        catch (Exception ex) { windowNote = $"lançou {ex.GetType().Name} — {ex.Message}"; }
        // Sempre preenchido (não só em falha): é a única forma de saber, sem
        // debugger anexado, o que a enumeração realmente viu nesta máquina.
        LastEnumerationDiagnostic = $"telas: {screenNote} · janelas: {windowNote}";
        return results;
    }

    private static (IReadOnlyList<CaptureTarget> Targets, string Note) ListScreenTargets()
    {
        var results = new List<CaptureTarget>();
        var index = 0;
        Exception? callbackException = null;
        var enumOk = NativeMethods.EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr monitor, IntPtr _, ref NativeMethods.Rect rect, IntPtr _) =>
        {
            try
            {
                index++;
                var width = rect.Right - rect.Left;
                var height = rect.Bottom - rect.Top;
                var thumbnail = TryCaptureScreenThumbnail(rect);
                results.Add(new CaptureTarget(
                    CaptureTargetKind.Screen, ProcessId: 0, WindowHandle: monitor.ToInt64(),
                    ProcessName: $"Tela {index}", WindowTitle: $"{width}×{height}",
                    IconPng: null, ThumbnailPng: thumbnail));
            }
            catch (Exception ex)
            {
                callbackException = ex; // não relança: nunca deixa uma tela ruim derrubar EnumDisplayMonitors inteiro.
            }
            return true;
        }, IntPtr.Zero);
        var note = !enumOk ? $"EnumDisplayMonitors retornou false (Win32 error {Marshal.GetLastWin32Error()})"
            : callbackException is not null ? $"callback lançou {callbackException.GetType().Name} — {callbackException.Message}"
            : $"{results.Count} encontrada(s) (callback chamado {index}x)";
        return (results, note);
    }

    private static (IReadOnlyList<CaptureTarget> Targets, string Note) ListWindowTargets()
    {
        var currentSessionId = Process.GetCurrentProcess().SessionId;
        var ownProcessId = Environment.ProcessId;
        var results = new List<CaptureTarget>();
        var visited = 0;

        var enumOk = NativeMethods.EnumWindows((handle, _) =>
        {
            visited++;
            if (!NativeMethods.IsWindowVisible(handle)) return true;
            if ((NativeMethods.GetWindowLongPtr(handle, NativeMethods.GWL_EXSTYLE).ToInt64() & NativeMethods.WS_EX_TOOLWINDOW) != 0) return true;
            if (NativeMethods.GetWindow(handle, NativeMethods.GW_OWNER) != IntPtr.Zero) return true;

            var titleLength = NativeMethods.GetWindowTextLength(handle);
            var titleBuffer = new StringBuilder(titleLength + 1);
            if (titleLength > 0) NativeMethods.GetWindowText(handle, titleBuffer, titleBuffer.Capacity);
            var title = titleBuffer.ToString();

            NativeMethods.GetWindowThreadProcessId(handle, out var processId);
            if (processId == 0 || processId == ownProcessId) return true;
            if (!NativeMethods.ProcessIdToSessionId(processId, out var sessionId) || (int)sessionId != currentSessionId) return true;

            string processName;
            byte[]? icon;
            try
            {
                using var process = Process.GetProcessById((int)processId);
                processName = process.ProcessName;
                icon = TryExtractIconPng(process.MainModule?.FileName);
            }
            catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
            {
                return true; // processo já saiu, ou sem acesso (elevado) — não é um alvo válido.
            }

            // Algumas janelas (apps empacotados, utilitários) não têm título de
            // barra — sem isso o app some da lista mesmo sendo uma captura
            // válida (ex.: Calculadora em certas versões do Windows). Usa o
            // nome do processo como rótulo em vez de descartar o alvo.
            if (string.IsNullOrWhiteSpace(title)) title = processName;

            var thumbnail = TryCaptureWindowThumbnail(handle);
            results.Add(new CaptureTarget(CaptureTargetKind.Window, (int)processId, handle.ToInt64(), processName, title, icon, thumbnail));
            return true;
        }, IntPtr.Zero);

        var note = !enumOk ? $"EnumWindows retornou false (Win32 error {Marshal.GetLastWin32Error()})" : $"{results.Count} encontrada(s) de {visited} janela(s) visitada(s)";
        return (results, note);
    }

    private static byte[]? TryExtractIconPng(string? exePath)
    {
        if (string.IsNullOrEmpty(exePath)) return null;
        try
        {
            using var icon = Icon.ExtractAssociatedIcon(exePath);
            if (icon is null) return null;
            using var bitmap = icon.ToBitmap();
            using var stream = new MemoryStream();
            bitmap.Save(stream, ImageFormat.Png);
            return stream.ToArray();
        }
        catch
        {
            return null; // ícone é cosmético — nunca deve derrubar a listagem.
        }
    }

    /// <summary>Miniatura via PrintWindow — funciona mesmo com a janela coberta por outra
    /// (diferente de um simples BitBlt da tela, que só captura o que está visível de verdade).</summary>
    private static byte[]? TryCaptureWindowThumbnail(IntPtr hwnd)
    {
        try
        {
            if (!NativeMethods.GetWindowRect(hwnd, out var rect)) return null;
            var width = rect.Right - rect.Left;
            var height = rect.Bottom - rect.Top;
            if (width <= 0 || height <= 0) return null;

            using var fullBitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            using (var graphics = Graphics.FromImage(fullBitmap))
            {
                var hdc = graphics.GetHdc();
                try
                {
                    // PW_RENDERFULLCONTENT (2): funciona também para janelas
                    // renderizadas via GPU (DirectX/Chromium), que PrintWindow
                    // sem essa flag devolveria em branco.
                    if (!NativeMethods.PrintWindow(hwnd, hdc, 2)) return null;
                }
                finally
                {
                    graphics.ReleaseHdc(hdc);
                }
            }
            return ResizeAndEncode(fullBitmap);
        }
        catch
        {
            return null; // miniatura é cosmética — nunca derruba a listagem.
        }
    }

    private static byte[]? TryCaptureScreenThumbnail(NativeMethods.Rect rect)
    {
        try
        {
            var width = rect.Right - rect.Left;
            var height = rect.Bottom - rect.Top;
            if (width <= 0 || height <= 0) return null;

            using var fullBitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            using (var graphics = Graphics.FromImage(fullBitmap))
            {
                graphics.CopyFromScreen(rect.Left, rect.Top, 0, 0, new Size(width, height));
            }
            return ResizeAndEncode(fullBitmap);
        }
        catch
        {
            return null;
        }
    }

    private static byte[] ResizeAndEncode(Bitmap source)
    {
        using var resized = new Bitmap(ThumbnailWidth, ThumbnailHeight, PixelFormat.Format32bppArgb);
        using (var graphics = Graphics.FromImage(resized))
        {
            graphics.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
            graphics.DrawImage(source, 0, 0, ThumbnailWidth, ThumbnailHeight);
        }
        using var stream = new MemoryStream();
        resized.Save(stream, ImageFormat.Jpeg);
        return stream.ToArray();
    }

    private static class NativeMethods
    {
        public const int GWL_EXSTYLE = -20;
        public const long WS_EX_TOOLWINDOW = 0x00000080;
        public const uint GW_OWNER = 4;

        [StructLayout(LayoutKind.Sequential)]
        public struct Rect { public int Left, Top, Right, Bottom; }

        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        public delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, ref Rect lprcMonitor, IntPtr dwData);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprcClip, MonitorEnumProc lpfnEnum, IntPtr dwData);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out Rect lpRect);

        [DllImport("user32.dll")]
        public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);

        [DllImport("user32.dll")]
        public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        public static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool ProcessIdToSessionId(uint dwProcessId, out uint pSessionId);
    }
}

using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Concord.Desktop.Capture;

/// <summary>
/// Lista só janelas de topo, visíveis, com título, pertencentes à mesma sessão
/// do Windows do usuário atual — nunca processos de outra sessão (RDP/fast
/// user switching) nem janelas invisíveis/ferramenta. É a única fonte de
/// "processId"/"windowHandle" que o frontend recebe; <see cref="NativeCaptureCoordinator"/>
/// não confia em nenhum PID que não tenha vindo daqui.
/// </summary>
public sealed class ProcessEnumerator
{
    public IReadOnlyList<CaptureTarget> ListCaptureTargets()
    {
        var currentSessionId = Process.GetCurrentProcess().SessionId;
        var ownProcessId = Environment.ProcessId;
        var results = new List<CaptureTarget>();

        NativeMethods.EnumWindows((handle, _) =>
        {
            if (!NativeMethods.IsWindowVisible(handle)) return true;
            if ((NativeMethods.GetWindowLongPtr(handle, NativeMethods.GWL_EXSTYLE).ToInt64() & NativeMethods.WS_EX_TOOLWINDOW) != 0) return true;
            if (NativeMethods.GetWindow(handle, NativeMethods.GW_OWNER) != IntPtr.Zero) return true;

            var titleLength = NativeMethods.GetWindowTextLength(handle);
            if (titleLength == 0) return true;
            var titleBuffer = new StringBuilder(titleLength + 1);
            NativeMethods.GetWindowText(handle, titleBuffer, titleBuffer.Capacity);
            var title = titleBuffer.ToString();
            if (string.IsNullOrWhiteSpace(title)) return true;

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

            results.Add(new CaptureTarget((int)processId, handle.ToInt64(), processName, title, icon));
            return true;
        }, IntPtr.Zero);

        return results;
    }

    private static byte[]? TryExtractIconPng(string? exePath)
    {
        if (string.IsNullOrEmpty(exePath)) return null;
        try
        {
            using var icon = System.Drawing.Icon.ExtractAssociatedIcon(exePath);
            if (icon is null) return null;
            using var bitmap = icon.ToBitmap();
            using var stream = new MemoryStream();
            bitmap.Save(stream, System.Drawing.Imaging.ImageFormat.Png);
            return stream.ToArray();
        }
        catch
        {
            return null; // ícone é cosmético — nunca deve derrubar a listagem.
        }
    }

    private static class NativeMethods
    {
        public const int GWL_EXSTYLE = -20;
        public const long WS_EX_TOOLWINDOW = 0x00000080;
        public const uint GW_OWNER = 4;

        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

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

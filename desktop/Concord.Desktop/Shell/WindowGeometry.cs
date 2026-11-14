using System.Runtime.InteropServices;
using System.Windows;

namespace Concord.Desktop.Shell;

/// <summary>Retângulo em pixels físicos (coordenadas de tela do Win32).</summary>
public readonly record struct PixelRect(int Left, int Top, int Right, int Bottom)
{
    public int Width => Right - Left;
    public int Height => Bottom - Top;
}

/// <summary>
/// Geometria de janela que o WPF não resolve sozinho para uma janela
/// <c>WindowStyle="None"</c> + <c>WindowChrome</c>:
/// <list type="bullet">
/// <item>maximizada, o Windows a estende além da área de trabalho pela espessura
/// da borda de redimensionamento (≈8 px por lado em 100%), e o que fica nessa
/// faixa — a barra de controles da chamada, colada no rodapé — sai cortado;</item>
/// <item>"tela cheia" via <c>WindowState.Maximized</c> só cobre a área de trabalho,
/// não o monitor: a barra de tarefas continua por cima e soma ao corte.</item>
/// </list>
/// </summary>
public static class WindowGeometry
{
    /// <summary>Quanto a janela transborda a área visível, por lado, em pixels
    /// (nunca negativo). É a margem interna que devolve o conteúdo à área visível.</summary>
    public static Thickness Overhang(PixelRect window, PixelRect visible) => new(
        Math.Max(0, visible.Left - window.Left),
        Math.Max(0, visible.Top - window.Top),
        Math.Max(0, window.Right - visible.Right),
        Math.Max(0, window.Bottom - visible.Bottom));

    /// <summary>Converte pixels físicos para DIPs do WPF na escala do monitor.</summary>
    public static Thickness ToDips(Thickness pixels, double dpiScaleX, double dpiScaleY) => new(
        pixels.Left / dpiScaleX, pixels.Top / dpiScaleY, pixels.Right / dpiScaleX, pixels.Bottom / dpiScaleY);

    public static PixelRect? WindowRect(IntPtr hwnd) =>
        hwnd != IntPtr.Zero && GetWindowRect(hwnd, out var r) ? new PixelRect(r.Left, r.Top, r.Right, r.Bottom) : null;

    /// <summary>Monitor inteiro e área de trabalho (sem a barra de tarefas) do monitor onde a janela está.</summary>
    public static (PixelRect Monitor, PixelRect WorkArea)? MonitorOf(IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero) return null;
        var monitor = MonitorFromWindow(hwnd, MonitorDefaultToNearest);
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (monitor == IntPtr.Zero || !GetMonitorInfo(monitor, ref info)) return null;
        return (new PixelRect(info.Monitor.Left, info.Monitor.Top, info.Monitor.Right, info.Monitor.Bottom),
                new PixelRect(info.Work.Left, info.Work.Top, info.Work.Right, info.Work.Bottom));
    }

    /// <summary>Posiciona a janela exatamente sobre <paramref name="rect"/>, em pixels físicos.</summary>
    public static void MoveTo(IntPtr hwnd, PixelRect rect) =>
        SetWindowPos(hwnd, IntPtr.Zero, rect.Left, rect.Top, rect.Width, rect.Height, SwpNoZOrder | SwpNoOwnerZOrder | SwpFrameChanged);

    /// <summary>
    /// Janela "camuflada" pelo DWM: para o Windows e para o WebView2 ela está
    /// mostrada (a página carrega), mas não é desenhada na tela. É assim que a
    /// janela principal carrega atrás da tela de início — escondida de verdade
    /// (<c>Hide</c>/sem <c>Show</c>), o WebView2 não navega.
    /// </summary>
    public static bool SetCloaked(IntPtr hwnd, bool cloaked)
    {
        if (hwnd == IntPtr.Zero) return false;
        var value = cloaked ? 1 : 0;
        return DwmSetWindowAttribute(hwnd, DwmwaCloak, ref value, sizeof(int)) == 0;
    }

    /// <summary>
    /// Cantos arredondados do Windows 11 para a janela sem moldura (com <c>WindowStyle="None"</c> o DWM a deixa
    /// quadrada). O próprio Windows tira o arredondamento da janela maximizada; em tela cheia quem tira é o chamador
    /// (<paramref name="rounded"/> false). No Windows 10 o atributo não existe: devolve false e nada muda.
    /// </summary>
    public static bool SetRoundedCorners(IntPtr hwnd, bool rounded)
    {
        if (hwnd == IntPtr.Zero) return false;
        var value = rounded ? DwmwcpRound : DwmwcpDoNotRound;
        return DwmSetWindowAttribute(hwnd, DwmwaWindowCornerPreference, ref value, sizeof(int)) == 0;
    }

    private const int DwmwaCloak = 13;
    private const int DwmwaWindowCornerPreference = 33;
    private const int DwmwcpDoNotRound = 1;
    private const int DwmwcpRound = 2;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    private const uint MonitorDefaultToNearest = 2;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoOwnerZOrder = 0x0200;
    private const uint SwpFrameChanged = 0x0020;

    [StructLayout(LayoutKind.Sequential)]
    private struct Win32Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public int Size;
        public Win32Rect Monitor;
        public Win32Rect Work;
        public uint Flags;
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetWindowRect(IntPtr hwnd, out Win32Rect rect);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hwnd, IntPtr insertAfter, int x, int y, int cx, int cy, uint flags);
}

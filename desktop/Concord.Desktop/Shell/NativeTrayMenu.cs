using System.Runtime.InteropServices;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace Concord.Desktop.Shell;

/// <summary>
/// Menu da bandeja como menu nativo do Windows (<c>TrackPopupMenuEx</c>, o mesmo do Discord).
/// A janela WPF própria não segurava o painel de ícones ocultos do Windows 11: ele fechava ao
/// ver o mouse sair e deixava o menu flutuando sozinho. O menu nativo entra no laço modal do
/// sistema, e o painel fica aberto até o clique fora.
/// Identidade do Concord no cabeçalho: logo (na variante do tema dos apps), nome e versão.
/// Claro/escuro seguem o tema de apps do Windows (modo escuro de menus do uxtheme, como
/// Explorer, Electron e o Discord usam).
/// </summary>
internal sealed class NativeTrayMenu : IDisposable
{
    private readonly HwndSource _owner;
    private static bool _darkModeAllowed;

    public NativeTrayMenu()
    {
        // Dona do menu: janela oculta da própria thread de UI (precisa ir para o primeiro
        // plano antes do TrackPopupMenuEx, senão o menu não fecha ao clicar fora).
        _owner = new HwndSource(new HwndSourceParameters("Concord: menu da bandeja")
        {
            Width = 0,
            Height = 0,
            WindowStyle = unchecked((int)WsPopup),
            ExtendedWindowStyle = WsExToolWindow,
        });
    }

    /// <summary>Mostra o menu no ponto (pixels físicos) e devolve o comando escolhido.
    /// Bloqueia no laço modal do menu até ele fechar, como todo menu nativo.</summary>
    public TrayMenuCommand Show(IReadOnlyList<TrayMenuEntry> entries, System.Drawing.Point at)
    {
        AllowDarkMenus();
        var menu = CreatePopupMenu();
        var logo = IntPtr.Zero;
        try
        {
            var position = 0u;
            foreach (var entry in entries)
            {
                var item = new MenuItemInfo { Size = (uint)Marshal.SizeOf<MenuItemInfo>() };
                if (entry.Separator)
                {
                    item.Mask = MiimFType;
                    item.Type = MftSeparator;
                }
                else
                {
                    item.Mask = MiimString | MiimId | MiimState;
                    item.Id = (uint)entry.Command;
                    item.TypeData = entry.Text;
                    item.State = (entry.Enabled ? 0 : MfsDisabled) | (entry.Checked ? MfsChecked : 0) | (entry.Default ? MfsDefault : 0);
                    if (entry.Header)
                    {
                        logo = logo == IntPtr.Zero ? CreateLogoBitmap() : logo;
                        if (logo != IntPtr.Zero)
                        {
                            item.Mask |= MiimBitmap;
                            item.Bitmap = logo;
                        }
                    }
                }
                InsertMenuItem(menu, position++, true, ref item);
            }

            var hwnd = _owner.Handle;
            SetForegroundWindow(hwnd);
            var flags = TpmReturnCmd | TpmRightButton | TpmNoNotify
                | (GetSystemMetrics(SmMenuDropAlignment) != 0 ? TpmRightAlign : TpmLeftAlign) | TpmBottomAlign;
            var chosen = TrackPopupMenuEx(menu, flags, at.X, at.Y, hwnd, IntPtr.Zero);
            // Documentado para menus de ícone de bandeja: sem isto o segundo clique às vezes não abre.
            PostMessage(hwnd, WmNull, IntPtr.Zero, IntPtr.Zero);
            return chosen <= (uint)TrayMenuCommand.Exit ? (TrayMenuCommand)(int)chosen : TrayMenuCommand.None;
        }
        finally
        {
            DestroyMenu(menu);
            if (logo != IntPtr.Zero) DeleteObject(logo);
        }
    }

    /// <summary>Tema de apps claro (<c>AppsUseLightTheme</c>), o mesmo que os menus nativos seguem.</summary>
    internal static bool AppsUseLightTheme()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return key?.GetValue("AppsUseLightTheme") is not int value || value != 0;
        }
        catch (System.Security.SecurityException) { return true; }
    }

    /// <summary>Menus nativos escuros quando os apps do Windows estão no escuro. API do uxtheme
    /// sem nome exportado (ordinais 135/136, Windows 10 1903+); se faltar, o menu fica claro.</summary>
    private static void AllowDarkMenus()
    {
        try
        {
            if (!_darkModeAllowed)
            {
                SetPreferredAppMode(PreferredAppModeAllowDark);
                _darkModeAllowed = true;
            }
            FlushMenuThemes(); // aplica a troca de tema feita com o app aberto
        }
        catch (Exception ex) when (ex is EntryPointNotFoundException or DllNotFoundException) { }
    }

    /// <summary>Logo do tamanho de ícone pequeno do sistema, em DIB 32 bits com alfa
    /// pré-multiplicado — o formato que menus nativos desenham com transparência.</summary>
    private static IntPtr CreateLogoBitmap()
    {
        var size = GetSystemMetrics(SmCxSmIcon);
        if (size <= 0) size = 16;
        var frame = BrandIcon.LoadFrame(dark: !AppsUseLightTheme(), size);
        if (frame is null) return IntPtr.Zero;

        var visual = new DrawingVisual();
        using (var context = visual.RenderOpen())
        {
            RenderOptions.SetBitmapScalingMode(visual, BitmapScalingMode.HighQuality);
            context.DrawImage(frame, new System.Windows.Rect(0, 0, size, size));
        }
        var target = new RenderTargetBitmap(size, size, 96, 96, PixelFormats.Pbgra32);
        target.Render(visual);
        var stride = size * 4;
        var pixels = new byte[stride * size];
        target.CopyPixels(pixels, stride, 0);

        var header = new BitmapInfoHeader
        {
            Size = (uint)Marshal.SizeOf<BitmapInfoHeader>(),
            Width = size,
            Height = -size, // de cima para baixo, igual ao CopyPixels
            Planes = 1,
            BitCount = 32,
        };
        var bitmap = CreateDIBSection(IntPtr.Zero, ref header, 0, out var bits, IntPtr.Zero, 0);
        if (bitmap == IntPtr.Zero || bits == IntPtr.Zero) return IntPtr.Zero;
        Marshal.Copy(pixels, 0, bits, pixels.Length);
        return bitmap;
    }

    public void Dispose() => _owner.Dispose();

    private const uint WsPopup = 0x80000000;
    private const int WsExToolWindow = 0x00000080;
    private const uint MiimState = 0x0001;
    private const uint MiimId = 0x0002;
    private const uint MiimString = 0x0040;
    private const uint MiimBitmap = 0x0080;
    private const uint MiimFType = 0x0100;
    private const uint MftSeparator = 0x0800;
    private const uint MfsDisabled = 0x0003;
    private const uint MfsChecked = 0x0008;
    private const uint MfsDefault = 0x1000;
    private const uint TpmLeftAlign = 0x0000;
    private const uint TpmRightButton = 0x0002;
    private const uint TpmRightAlign = 0x0008;
    private const uint TpmBottomAlign = 0x0020;
    private const uint TpmNoNotify = 0x0080;
    private const uint TpmReturnCmd = 0x0100;
    private const int SmCxSmIcon = 49;
    private const int SmMenuDropAlignment = 40;
    private const uint WmNull = 0x0000;
    private const int PreferredAppModeAllowDark = 1;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct MenuItemInfo
    {
        public uint Size;
        public uint Mask;
        public uint Type;
        public uint State;
        public uint Id;
        public IntPtr SubMenu;
        public IntPtr CheckedBitmap;
        public IntPtr UncheckedBitmap;
        public IntPtr ItemData;
        public string? TypeData;
        public uint Cch;
        public IntPtr Bitmap;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapInfoHeader
    {
        public uint Size;
        public int Width;
        public int Height;
        public ushort Planes;
        public ushort BitCount;
        public uint Compression;
        public uint SizeImage;
        public int XPelsPerMeter;
        public int YPelsPerMeter;
        public uint ClrUsed;
        public uint ClrImportant;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr CreatePopupMenu();

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool InsertMenuItem(IntPtr menu, uint item, [MarshalAs(UnmanagedType.Bool)] bool byPosition, ref MenuItemInfo info);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint TrackPopupMenuEx(IntPtr menu, uint flags, int x, int y, IntPtr hwnd, IntPtr tpmParams);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DestroyMenu(IntPtr menu);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetForegroundWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int index);

    [DllImport("gdi32.dll", SetLastError = true)]
    private static extern IntPtr CreateDIBSection(IntPtr dc, ref BitmapInfoHeader header, uint usage, out IntPtr bits, IntPtr section, uint offset);

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DeleteObject(IntPtr handle);

    [DllImport("uxtheme.dll", EntryPoint = "#135")]
    private static extern int SetPreferredAppMode(int mode);

    [DllImport("uxtheme.dll", EntryPoint = "#136")]
    private static extern void FlushMenuThemes();
}

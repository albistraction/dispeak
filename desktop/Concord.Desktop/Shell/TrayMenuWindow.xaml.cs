using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace Concord.Desktop.Shell;

/// <summary>
/// Menu do clique direito no ícone da bandeja. Janela WPF própria em vez do
/// <c>ContextMenuStrip</c> do WinForms: cantos arredondados, sombra, ícones,
/// cabeçalho com logo/estado/versão e tema claro/escuro igual ao da página.
/// Fica aberto como um menu de verdade: fecha com clique fora, Esc, um item que fecha ou
/// indo para outro app — nunca só por tirar o mouse de cima (ver <see cref="TrayMenuDismissal"/>).
/// </summary>
public partial class TrayMenuWindow : Window
{
    private readonly bool _animate = SystemParameters.ClientAreaAnimation;
    private readonly System.Drawing.Point _cursor;
    private bool _closing;
    private IntPtr _mouseHook;
    private LowLevelMouseProc? _mouseHookProc; // referência viva enquanto o gancho existir
    private int _shadowPxX;
    private int _shadowPxY;

    public event EventHandler? OpenRequested;
    public event EventHandler? ExitRequested;
    public event EventHandler<Bridge.TrayAudioAction>? AudioActionRequested;

    public TrayMenuWindow(string theme, bool capturing, string version, System.Drawing.Point cursor, Bridge.ShellAudioStateRequest? audio)
    {
        InitializeComponent();
        _cursor = cursor;
        ToolTipService.SetShowOnDisabled(MicToggle, true);
        SetAudioState(audio);
        ApplyTheme(theme);
        Logo.Source = BrandIcon.LoadFrame(dark: theme != "light", 48);
        VersionText.Text = $"v{version}";
        StatusText.Text = capturing ? "Transmitindo agora" : "Em execução";
        if (capturing) Loaded += (_, _) => StartLivePulse();

        Loaded += (_, _) => { PlaceNearCursor(); Appear(); OpenButton.Focus(); HoldMouse(); };
        // Botão aperta e solta captura própria (e outro app pode tomá-la): o menu pega de volta.
        LostMouseCapture += (_, _) => Dispatcher.BeginInvoke(HoldMouse, System.Windows.Threading.DispatcherPriority.Input);
        DpiChanged += (_, _) => Dispatcher.BeginInvoke(PlaceNearCursor, System.Windows.Threading.DispatcherPriority.Loaded);
        Loaded += (_, _) => InstallOutsideClickHook();
        Closed += (_, _) => RemoveOutsideClickHook();
        // A checagem espera o Windows terminar de trocar o primeiro plano.
        Deactivated += (_, _) => Dispatcher.BeginInvoke(DismissIfUserLeft, System.Windows.Threading.DispatcherPriority.Background);
        PreviewKeyDown += OnPreviewKeyDown;
    }

    /// <summary>Fecha uma vez só (Deactivated chega também depois de um clique num item).</summary>
    public void Dismiss()
    {
        if (_closing) return;
        _closing = true;
        Close();
    }

    /// <summary>Segura o mouse enquanto aberto, como um menu nativo (TrackPopupMenu, o do
    /// Discord): o painel de ícones ocultos do Windows 11 fechava ao ver o mouse sair dele e
    /// deixava o menu flutuando sozinho; com a captura no menu, ele não recebe a saída e fica
    /// aberto até o clique fora. SubTree: os itens do menu continuam com hover e clique.</summary>
    private void HoldMouse()
    {
        if (_closing || !IsVisible || Mouse.Captured is not null) return;
        Mouse.Capture(this, CaptureMode.SubTree);
    }

    private void DismissIfUserLeft()
    {
        if (_closing || IsActive) return;
        var foreground = GetForegroundWindow();
        string? foregroundClass = null;
        var ownProcess = false;
        if (foreground != IntPtr.Zero)
        {
            GetWindowThreadProcessId(foreground, out var processId);
            ownProcess = processId == (uint)Environment.ProcessId;
            var name = new System.Text.StringBuilder(256);
            if (GetClassName(foreground, name, name.Capacity) > 0) foregroundClass = name.ToString();
        }
        if (TrayMenuDismissal.ShouldDismissOnDeactivate(ownProcess, foregroundClass)) Dismiss();
    }

    private void InstallOutsideClickHook()
    {
        if (_mouseHook != IntPtr.Zero || _closing) return;
        _mouseHookProc = OnLowLevelMouse;
        _mouseHook = SetWindowsHookEx(WhMouseLl, _mouseHookProc, GetModuleHandle(null), 0);
    }

    private void RemoveOutsideClickHook()
    {
        if (_mouseHook == IntPtr.Zero) return;
        UnhookWindowsHookEx(_mouseHook);
        _mouseHook = IntPtr.Zero;
        _mouseHookProc = null;
    }

    /// <summary>Roda na thread da UI (que instalou o gancho) a cada evento de mouse do sistema:
    /// só compara e agenda o fechamento, nunca bloqueia.</summary>
    private IntPtr OnLowLevelMouse(int code, IntPtr message, IntPtr data)
    {
        if (code >= 0 && !_closing)
        {
            var info = Marshal.PtrToStructure<MouseLowLevelInfo>(data);
            var hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd != IntPtr.Zero && GetWindowRect(hwnd, out var rect))
            {
                // A margem transparente da sombra não é menu: clicar nela é clicar fora.
                var menu = new TrayMenuDismissal.Rect(rect.Left + _shadowPxX, rect.Top + _shadowPxY, rect.Right - _shadowPxX, rect.Bottom - _shadowPxY);
                if (TrayMenuDismissal.IsOutsideClick((int)message, info.X, info.Y, menu))
                    Dispatcher.BeginInvoke(Dismiss);
            }
        }
        return CallNextHookEx(_mouseHook, code, message, data);
    }

    private void OnOpenClick(object sender, RoutedEventArgs e)
    {
        Dismiss();
        OpenRequested?.Invoke(this, EventArgs.Empty);
    }

    private void OnExitClick(object sender, RoutedEventArgs e)
    {
        Dismiss();
        ExitRequested?.Invoke(this, EventArgs.Empty);
    }

    // Os interruptores deixam o menu aberto: dá para mutar e desativar o áudio em
    // sequência, e o estado novo aparece assim que a página confirma.
    private void OnMicClick(object sender, RoutedEventArgs e) => AudioActionRequested?.Invoke(this, Bridge.TrayAudioAction.ToggleMic);

    private void OnOutputClick(object sender, RoutedEventArgs e) => AudioActionRequested?.Invoke(this, Bridge.TrayAudioAction.ToggleOutput);

    /// <summary>Mostra o estado que a página informou; nulo (página ainda não informou) esconde a seção.</summary>
    public void SetAudioState(Bridge.ShellAudioStateRequest? audio)
    {
        AudioSection.Visibility = audio is null ? Visibility.Collapsed : Visibility.Visible;
        if (audio is null) return;
        MicToggle.IsChecked = audio.MicMuted;
        OutputToggle.IsChecked = audio.OutputMuted;
        // Igual à barra do app: com o áudio desativado o microfone fica mudo e travado.
        MicToggle.IsEnabled = !audio.OutputMuted;
        MicToggle.ToolTip = audio.OutputMuted ? "Ative o áudio antes de ativar o microfone" : null;
        if (IsLoaded) Dispatcher.BeginInvoke(PlaceNearCursor, System.Windows.Threading.DispatcherPriority.Loaded);
    }

    private void OnPreviewKeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        switch (e.Key)
        {
            case Key.Escape:
                Dismiss();
                e.Handled = true;
                break;
            case Key.Down:
            case Key.Up:
                MoveFocus(e.Key == Key.Down ? 1 : -1);
                e.Handled = true;
                break;
        }
    }

    private void MoveFocus(int step)
    {
        UIElement[] all = [OpenButton, MicToggle, OutputToggle, ExitButton];
        var items = all.Where(item => item.IsVisible && item.IsEnabled).ToList();
        if (items.Count == 0) return;
        var current = items.IndexOf(Keyboard.FocusedElement as UIElement ?? OpenButton);
        items[((current < 0 ? 0 : current + step) % items.Count + items.Count) % items.Count].Focus();
    }

    /// <summary>Posiciona em pixels físicos (SetWindowPos), já que cursor e área de
    /// trabalho vêm do Windows nessa unidade; o tamanho em DIPs é convertido pelo DPI
    /// do monitor onde a janela está.</summary>
    private void PlaceNearCursor()
    {
        if (_closing) return;
        var dpi = VisualTreeHelper.GetDpi(this);
        var width = (int)Math.Ceiling(ActualWidth * dpi.DpiScaleX);
        var height = (int)Math.Ceiling(ActualHeight * dpi.DpiScaleY);
        // A margem transparente da sombra não conta para encostar no cursor.
        var shadowX = (int)Math.Round(14 * dpi.DpiScaleX);
        var shadowY = (int)Math.Round(14 * dpi.DpiScaleY);
        _shadowPxX = shadowX;
        _shadowPxY = shadowY;
        var area = System.Windows.Forms.Screen.FromPoint(_cursor).WorkingArea;
        var (left, top) = TrayMenuPlacement.Compute(
            _cursor.X, _cursor.Y, width - 2 * shadowX, height - 2 * shadowY,
            new TrayMenuPlacement.Box(area.Left, area.Top, area.Width, area.Height));
        var hwnd = new WindowInteropHelper(this).Handle;
        SetWindowPos(hwnd, IntPtr.Zero, left - shadowX, top - shadowY, 0, 0, SwpNoSize | SwpNoZOrder | SwpNoActivate);
    }

    private void Appear()
    {
        if (!_animate) { Opacity = 1; return; }
        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(120)) { EasingFunction = ease });
        Slide.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(6, 0, TimeSpan.FromMilliseconds(160)) { EasingFunction = ease });
    }

    /// <summary>Durante uma transmissão o ponto de estado "irradia" devagar — o mesmo
    /// sinal de "ao vivo" do app, sem cor nova.</summary>
    private void StartLivePulse()
    {
        if (!_animate) return;
        var scale = new ScaleTransform(1, 1, 4, 4);
        StatusHalo.RenderTransform = scale;
        var duration = TimeSpan.FromMilliseconds(1600);
        var grow = new DoubleAnimation(1, 2.4, duration) { RepeatBehavior = RepeatBehavior.Forever };
        scale.BeginAnimation(ScaleTransform.ScaleXProperty, grow);
        scale.BeginAnimation(ScaleTransform.ScaleYProperty, grow);
        StatusHalo.BeginAnimation(OpacityProperty, new DoubleAnimation(0.45, 0, duration) { RepeatBehavior = RepeatBehavior.Forever });
    }

    private void ApplyTheme(string theme)
    {
        var light = theme == "light";
        Resources["MenuBackground"] = Brush(light ? "#FBFCFA" : "#1C1D1A");
        Resources["MenuBorder"] = Brush(light ? "#DCE3D8" : "#2E302B");
        Resources["MenuHover"] = Brush(light ? "#EDF2EA" : "#2A2C27");
        Resources["MenuPressed"] = Brush(light ? "#E3EBE0" : "#33362F");
        Resources["MenuText"] = Brush(light ? "#263127" : "#E5E1D8");
        Resources["MenuMuted"] = Brush(light ? "#5E6B5C" : "#9A9B93");
        Resources["MenuAccent"] = Brush(light ? "#52694F" : "#87A97D");
        Resources["MenuLogoTile"] = Brush(light ? "#E3EBE0" : "#262823");
        Resources["MenuDanger"] = Brush(light ? "#B4493E" : "#E08A7E");
        Resources["MenuOnDanger"] = Brush(light ? "#FFFFFF" : "#1C1D1A");
        Resources["MenuTrack"] = Brush(light ? "#DCE3D8" : "#3A3D36");
        Resources["MenuKnob"] = Brush(light ? "#FFFFFF" : "#C9C6BD");
        Shadow.Opacity = light ? 0.16 : 0.42;
    }

    private static SolidColorBrush Brush(string hex)
    {
        var brush = new SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString(hex));
        brush.Freeze();
        return brush;
    }

    private const uint SwpNoSize = 0x0001;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoActivate = 0x0010;

    private const int WhMouseLl = 14;

    private delegate IntPtr LowLevelMouseProc(int code, IntPtr message, IntPtr data);

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseLowLevelInfo
    {
        public int X;
        public int Y;
        public uint MouseData;
        public uint Flags;
        public uint Time;
        public IntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int hookId, LowLevelMouseProc proc, IntPtr module, uint threadId);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool UnhookWindowsHookEx(IntPtr hook);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetModuleHandle(string? moduleName);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetWindowRect(IntPtr hWnd, out NativeRect rect);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder name, int capacity);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);
}

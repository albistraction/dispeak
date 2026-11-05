using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;

namespace Concord.Desktop.Shell;

/// <summary>
/// Menu do clique direito no ícone da bandeja. Janela WPF própria em vez do
/// <c>ContextMenuStrip</c> do WinForms: cantos arredondados, sombra, ícones,
/// cabeçalho com logo/estado/versão e tema claro/escuro igual ao da página.
/// Fecha ao perder o foco, com Esc ou ao escolher um item.
/// </summary>
public partial class TrayMenuWindow : Window
{
    private readonly bool _animate = SystemParameters.ClientAreaAnimation;
    private readonly System.Drawing.Point _cursor;
    private bool _closing;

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
        Logo.Source = LoadIconFrame(48);
        VersionText.Text = $"v{version}";
        StatusText.Text = capturing ? "Transmitindo agora" : "Em execução";
        if (capturing) Loaded += (_, _) => StartLivePulse();

        Loaded += (_, _) => { PlaceNearCursor(); Appear(); OpenButton.Focus(); };
        DpiChanged += (_, _) => Dispatcher.BeginInvoke(PlaceNearCursor, System.Windows.Threading.DispatcherPriority.Loaded);
        Deactivated += (_, _) => Dismiss();
        PreviewKeyDown += OnPreviewKeyDown;
    }

    /// <summary>Fecha uma vez só (Deactivated chega também depois de um clique num item).</summary>
    public void Dismiss()
    {
        if (_closing) return;
        _closing = true;
        Close();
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

    /// <summary>O menor quadro do .ico com pelo menos <paramref name="minSize"/> px (nítido em 150–200%).</summary>
    private static BitmapSource? LoadIconFrame(int minSize)
    {
        try
        {
            var decoder = BitmapDecoder.Create(new Uri("pack://application:,,,/Assets/concord.ico"), BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
            return decoder.Frames.Where(frame => frame.PixelWidth >= minSize).OrderBy(frame => frame.PixelWidth).FirstOrDefault()
                ?? decoder.Frames.OrderByDescending(frame => frame.PixelWidth).FirstOrDefault();
        }
        catch (Exception ex) when (ex is NotSupportedException or System.IO.IOException) { return null; }
    }

    private const uint SwpNoSize = 0x0001;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoActivate = 0x0010;

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);
}

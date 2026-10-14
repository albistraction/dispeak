using System.ComponentModel;
using System.Net.Http;
using System.Reflection;
using System.Windows;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Concord.Desktop.Bridge;
using Concord.Desktop.Capture;
using Concord.Desktop.Configuration;
using Concord.Desktop.Security;
using Concord.Desktop.Shell;
using Concord.Desktop.Updates;
using Concord.Desktop.WebViewHost;

namespace Concord.Desktop;

public partial class MainWindow : Window
{
    private const string MaximizeGlyph = "";
    private const string RestoreGlyph = "";

    private WebViewMessageBridge? _messageBridge;
    private NativeAudioBridge? _audioBridge;
    private NativeVideoBridge? _videoBridge;
    private NativeCaptureCoordinator? _coordinator;
    private DesktopUpdateService? _updateService;
    private INativeUpdater? _nativeUpdater;
    private TrayIconService? _trayIcon;
    private bool _allowClose;
    private WindowState _preFullscreenWindowState = WindowState.Normal;
    private DispatcherTimer? _updateBannerTimer;

    public MainWindow()
    {
        InitializeComponent();
        _ = InitializeAsync();

        _trayIcon = new TrayIconService(this);
        _trayIcon.ExitRequested += (_, _) => { _allowClose = true; Close(); };

        StateChanged += (_, _) => UpdateMaximizeButtonGlyph();
        Closing += OnClosingAttempt;
        Closed += OnClosed;
    }

    private async Task InitializeAsync()
    {
        var originPolicy = TrustedOriginPolicy.FromEnvironment();
        var hostService = new WebViewHostService(originPolicy);
        await hostService.InitializeAsync(Browser);

        var core = Browser.CoreWebView2;
        var appVersion = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
        var windowsSessionId = System.Diagnostics.Process.GetCurrentProcess().SessionId;

        _coordinator = new NativeCaptureCoordinator(
            () => new WasapiProcessLoopbackEngine(),
            () => new WgcWindowVideoCaptureEngine(),
            windowsSessionId);

        _audioBridge = new NativeAudioBridge(core);
        _videoBridge = new NativeVideoBridge(core);
        _coordinator.StateChanged += (_, snapshot) =>
        {
            // ResetForNewSession no início de CADA captura (não só a primeira
            // do processo) — os dois bridges são singletons reusados por toda
            // a vida do app; sem isto, só a primeira transmissão de cada
            // sessão do Concord Desktop chegava no lado web.
            if (snapshot.State == CaptureLifecycleState.Starting) { _audioBridge.ResetForNewSession(); _videoBridge.ResetForNewSession(); }
            if (snapshot.State == CaptureLifecycleState.Capturing) _audioBridge.EnsureReady();
        };
        _coordinator.SamplesCaptured += (_, samples) => _audioBridge.PublishSamples(samples.Span);
        _coordinator.FrameCaptured += (_, frame) => _videoBridge.PublishFrame(frame.Width, frame.Height, frame.Bgra.Span, frame.TimestampMicros);

        var httpClient = new HttpClient { BaseAddress = new Uri(DesktopEnvironment.ApiBaseUrl) };
        _nativeUpdater = DesktopEnvironment.DesktopReleasesRepoUrl is { Length: > 0 } repoUrl
            ? new VelopackNativeUpdater(repoUrl)
            : new NullNativeUpdater();
        _updateService = new DesktopUpdateService(
            new UpdateHttpClient(httpClient), appVersion, () => _coordinator.IsCapturing, _nativeUpdater);

        _messageBridge = new WebViewMessageBridge(
            core, originPolicy, _coordinator, new ProcessEnumerator(), _updateService, windowsSessionId, appVersion);
        _messageBridge.ServerContextChanged += OnServerContextChanged;
        // Aviso curto e não bloqueante — a troca de arquivos em si só ocorre
        // no próximo fechamento orgânico do app (ver DesktopUpdateService),
        // isto só avisa que já está pronta.
        _updateService.NativeUpdateReady += (_, _) => ShowUpdateReadyBanner();

        core.HistoryChanged += (_, _) =>
        {
            BackButton.IsEnabled = core.CanGoBack;
            ForwardButton.IsEnabled = core.CanGoForward;
        };

        // Sem isto, o fullscreen pedido pela página (ex.: player de vídeo) só
        // cobria a área do WebView2 (altura da janela menos os 36px da
        // titlebar customizada em WindowChrome), nunca a tela cheia real —
        // a Fullscreen API do navegador não tem como saber que existe uma
        // barra nativa WPF irmã do WebView2. Maximiza a janela e esconde a
        // titlebar enquanto durar, e restaura os dois ao sair.
        core.ContainsFullScreenElementChanged += OnContainsFullScreenElementChanged;

        _updateService.Start();
    }

    private void OnBackClick(object sender, RoutedEventArgs e)
    {
        if (Browser.CoreWebView2?.CanGoBack == true) Browser.CoreWebView2.GoBack();
    }

    private void OnForwardClick(object sender, RoutedEventArgs e)
    {
        if (Browser.CoreWebView2?.CanGoForward == true) Browser.CoreWebView2.GoForward();
    }

    private void OnServerContextChanged(object? sender, ShellServerContextRequest context)
    {
        ServerNameText.Text = context.Name;
        if (context.AvatarUrl is null)
        {
            ServerAvatarBorder.Visibility = Visibility.Collapsed;
            return;
        }

        try
        {
            ServerAvatarBrush.ImageSource = new BitmapImage(new Uri(context.AvatarUrl, UriKind.Absolute));
            ServerAvatarBorder.Visibility = Visibility.Visible;
        }
        catch (UriFormatException)
        {
            ServerAvatarBorder.Visibility = Visibility.Collapsed;
        }
    }

    private void ShowUpdateReadyBanner()
    {
        UpdateReadyBanner.Visibility = Visibility.Visible;
        _updateBannerTimer?.Stop();
        _updateBannerTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(6) };
        _updateBannerTimer.Tick += (_, _) => { UpdateReadyBanner.Visibility = Visibility.Collapsed; _updateBannerTimer!.Stop(); };
        _updateBannerTimer.Start();
    }

    private void OnContainsFullScreenElementChanged(object? sender, object e)
    {
        if (Browser.CoreWebView2 is null) return;
        if (Browser.CoreWebView2.ContainsFullScreenElement)
        {
            _preFullscreenWindowState = WindowState;
            TitleBarGrid.Visibility = Visibility.Collapsed;
            TitleBarRow.Height = new GridLength(0);
            if (WindowState != WindowState.Maximized) WindowState = WindowState.Maximized;
        }
        else
        {
            TitleBarGrid.Visibility = Visibility.Visible;
            TitleBarRow.Height = new GridLength(36);
            WindowState = _preFullscreenWindowState;
        }
    }

    private void OnMinimizeClick(object sender, RoutedEventArgs e) => WindowState = WindowState.Minimized;

    private void OnMaximizeClick(object sender, RoutedEventArgs e) =>
        WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;

    private void OnCloseClick(object sender, RoutedEventArgs e) => Close();

    private void UpdateMaximizeButtonGlyph() =>
        MaximizeButton.Content = WindowState == WindowState.Maximized ? RestoreGlyph : MaximizeGlyph;

    /// <summary>Fechar pelo X minimiza para a bandeja, igual ao Discord — só "Sair" no
    /// menu da bandeja (<see cref="TrayIconService.ExitRequested"/>) encerra o processo de verdade.</summary>
    private void OnClosingAttempt(object? sender, CancelEventArgs e)
    {
        if (_allowClose) return;
        e.Cancel = true;
        Hide();
    }

    private void OnClosed(object? sender, EventArgs args)
    {
        _updateBannerTimer?.Stop();
        _trayIcon?.Dispose();
        _ = _coordinator?.DisposeAsync();
        _ = _updateService?.DisposeAsync();
        _nativeUpdater?.ApplyOnExitIfReady();
        _messageBridge?.Dispose();
        _audioBridge?.Dispose();
        _videoBridge?.Dispose();
    }
}

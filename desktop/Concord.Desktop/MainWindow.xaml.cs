using System.ComponentModel;
using System.Net.Http;
using System.Reflection;
using System.Windows;
using System.Windows.Media.Imaging;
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

        core.HistoryChanged += (_, _) =>
        {
            BackButton.IsEnabled = core.CanGoBack;
            ForwardButton.IsEnabled = core.CanGoForward;
        };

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
        _trayIcon?.Dispose();
        _ = _coordinator?.DisposeAsync();
        _ = _updateService?.DisposeAsync();
        _nativeUpdater?.ApplyOnExitIfReady();
        _messageBridge?.Dispose();
        _audioBridge?.Dispose();
        _videoBridge?.Dispose();
    }
}

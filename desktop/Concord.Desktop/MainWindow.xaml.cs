using System.ComponentModel;
using System.Net.Http;
using System.Reflection;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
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
    private VelopackNativeUpdater? _nativeUpdater;
    /// <summary>Nulo até a página informar (página antiga não informa): sem saber, nunca reinicia sozinho.</summary>
    private bool? _inVoiceCall;
    private TrayIconService? _trayIcon;
    private bool _allowClose;
    private WindowState _preFullscreenWindowState = WindowState.Normal;
    private ResizeMode _preFullscreenResizeMode = ResizeMode.CanResize;
    private Rect? _preFullscreenBounds;
    private bool _isFullscreen;
    private bool? _capturePriorityActive;
    private WindowState _lastVisibleWindowState = WindowState.Normal;
    private DispatcherTimer? _updateBannerTimer;

    public MainWindow()
    {
        InitializeComponent();
        ApplyWindowIcon();
        Microsoft.Win32.SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;
        _trayIcon = new TrayIconService(this);
        _trayIcon.ExitRequested += (_, _) => { _allowClose = true; Close(); };
        _ = InitializeAsync();

        StateChanged += (_, _) =>
        {
            if (WindowState != WindowState.Minimized && !_isFullscreen) _lastVisibleWindowState = WindowState;
            UpdateMaximizeButtonGlyph();
            FitMaximizedContent();
        };
        // Maximizada e arrastada para outro monitor (ou com a escala trocada), o transbordo muda.
        SizeChanged += (_, _) => FitMaximizedContent();
        DpiChanged += (_, _) => FitMaximizedContent();
        SourceInitialized += (_, _) => WindowGeometry.SetRoundedCorners(new WindowInteropHelper(this).Handle, rounded: true);
        Closing += OnClosingAttempt;
        Closed += OnClosed;
    }

    private async Task InitializeAsync()
    {
        var originPolicy = TrustedOriginPolicy.FromEnvironment();
        var hostService = new WebViewHostService(originPolicy);
        await hostService.InitializeAsync(Browser);

        var core = Browser.CoreWebView2;
        core.NavigationCompleted += OnNavigationCompleted;
        var appVersion = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
        var windowsSessionId = System.Diagnostics.Process.GetCurrentProcess().SessionId;

        // As vozes da chamada tocam na árvore do navegador do WebView2: só ela sai do áudio da tela inteira, não o que
        // o Dispeak.exe abriu (ver NativeCaptureCoordinator.ScreenAudioExclusionProcessId). Lido aqui, na thread da UI.
        _coordinator = new NativeCaptureCoordinator(
            () => new WasapiProcessLoopbackEngine(),
            () => new WgcWindowVideoCaptureEngine(),
            windowsSessionId,
            callAudioProcessId: (int)core.BrowserProcessId);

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
            // O evento pode vir da thread da captura; as APIs do WebView2 exigem a da UI.
            var capturing = snapshot.State is CaptureLifecycleState.Starting or CaptureLifecycleState.Capturing;
            if (_capturePriorityActive != capturing)
            {
                _capturePriorityActive = capturing;
                Dispatcher.BeginInvoke(() =>
                {
                    ApplyWebViewPriority();
                    _trayIcon?.SetCaptureState(capturing);
                });
            }
        };
        // Processo novo do WebView2 (renderer após recarregar, utilitário de rede
        // reiniciado) nasce na prioridade normal: reaplica a proteção em curso.
        core.Environment.ProcessInfosChanged += (_, _) => ApplyWebViewPriority();
        _coordinator.SamplesCaptured += (_, samples) => _audioBridge.PublishSamples(samples.Span);
        _coordinator.AudioGlitched += (_, _) => _audioBridge.RegisterWindowsGlitch();
        _coordinator.FrameCaptured += (_, frame) => _videoBridge.PublishFrame(frame.Width, frame.Height, frame.Pixels.Span, frame.TimestampMicros, frame.Format);

        var httpClient = new HttpClient();
        // O endereço do feed vem do manifesto do backend (feedUrl), nunca do app.
        _nativeUpdater = new VelopackNativeUpdater();
        _updateService = new DesktopUpdateService(
            new UpdateHttpClient(httpClient, BackendEndpoint.FromEnvironment(httpClient)), appVersion, () => _coordinator.IsCapturing, _nativeUpdater);

        _messageBridge = new WebViewMessageBridge(
            core, originPolicy, _coordinator, new ProcessEnumerator(), _updateService, windowsSessionId, appVersion);
        _messageBridge.ServerContextChanged += OnServerContextChanged;
        _messageBridge.CallStateChanged += (_, state) =>
        {
            var changed = _inVoiceCall != state.InCall;
            _inVoiceCall = state.InCall;
            _trayIcon?.SetCallState(state.InCall);
            if (changed) ApplyWebViewPriority();
        };
        // Menu da bandeja: a página informa o mudo do microfone/áudio e recebe os pedidos de troca.
        _messageBridge.AudioStateChanged += (_, state) => _trayIcon?.SetAudioState(state);
        if (_trayIcon is not null) _trayIcon.AudioActionRequested += (_, action) => _messageBridge?.SendAudioCommand(action);
        // Página recarregando: até ela informar de novo, o menu não mostra um estado velho.
        core.NavigationStarting += (_, _) => _trayIcon?.SetAudioState(null);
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

    /// <summary>Protege os processos do WebView2 enquanto houver chamada ou captura
    /// (ver <see cref="WebViewProcessPriority"/>). As APIs do WebView2 exigem a thread da UI.</summary>
    private void ApplyWebViewPriority()
    {
        if (!Dispatcher.CheckAccess()) { Dispatcher.BeginInvoke(ApplyWebViewPriority); return; }
        if (Browser.CoreWebView2?.Environment is not { } environment) return;
        WebViewProcessPriority.Apply(environment, inCall: _inVoiceCall == true, capturing: _capturePriorityActive == true);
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
        if (Browser.CoreWebView2.ContainsFullScreenElement) EnterFullscreen();
        else ExitFullscreen();
    }

    /// <summary>
    /// Tela cheia de verdade: cobre o MONITOR inteiro, por cima da barra de tarefas.
    /// Antes isto só maximizava — a janela ficava na área de trabalho, com a barra de
    /// tarefas por cima e o transbordo da janela sem borda, e a barra de controles da
    /// chamada (colada no rodapé) saía cortada.
    /// </summary>
    private void EnterFullscreen()
    {
        if (_isFullscreen) return;
        _isFullscreen = true;
        _preFullscreenWindowState = WindowState;
        _preFullscreenResizeMode = ResizeMode;
        // Sai do Maximized primeiro: maximizada, o Windows reaplica a área de
        // trabalho por cima de qualquer posição que a gente defina.
        if (WindowState != WindowState.Normal) WindowState = WindowState.Normal;
        _preFullscreenBounds = new Rect(Left, Top, Width, Height);

        TitleBarGrid.Visibility = Visibility.Collapsed;
        TitleBarRow.Height = new GridLength(0);
        ResizeMode = ResizeMode.NoResize; // sem faixa de redimensionar nas bordas do monitor
        RootGrid.Margin = new Thickness(0);

        var hwnd = new WindowInteropHelper(this).Handle;
        WindowGeometry.SetRoundedCorners(hwnd, rounded: false); // tela cheia cobre o monitor: canto arredondado deixaria a área de trabalho aparecer
        if (WindowGeometry.MonitorOf(hwnd) is { } screen) WindowGeometry.MoveTo(hwnd, screen.Monitor);
        else WindowState = WindowState.Maximized; // sem informação do monitor: melhor que nada
    }

    private void ExitFullscreen()
    {
        if (!_isFullscreen) return;
        _isFullscreen = false;
        WindowGeometry.SetRoundedCorners(new WindowInteropHelper(this).Handle, rounded: true);
        TitleBarGrid.Visibility = Visibility.Visible;
        TitleBarRow.Height = new GridLength(36);
        ResizeMode = _preFullscreenResizeMode;
        WindowState = WindowState.Normal;
        if (_preFullscreenBounds is { } bounds) { Left = bounds.Left; Top = bounds.Top; Width = bounds.Width; Height = bounds.Height; }
        WindowState = _preFullscreenWindowState == WindowState.Minimized ? WindowState.Normal : _preFullscreenWindowState;
        FitMaximizedContent();
    }

    /// <summary>
    /// Maximizada, a janela sem borda transborda a área de trabalho pela espessura da
    /// borda de redimensionamento; a margem devolve o conteúdo (inclusive o rodapé)
    /// à área visível. Calculada do retângulo real, então vale em qualquer DPI.
    /// </summary>
    private void FitMaximizedContent()
    {
        if (_isFullscreen) return;
        if (WindowState != WindowState.Maximized) { RootGrid.Margin = new Thickness(0); return; }
        var hwnd = new WindowInteropHelper(this).Handle;
        if (WindowGeometry.WindowRect(hwnd) is not { } window || WindowGeometry.MonitorOf(hwnd) is not { } screen) return;
        var dpi = VisualTreeHelper.GetDpi(this);
        RootGrid.Margin = WindowGeometry.ToDips(WindowGeometry.Overhang(window, screen.WorkArea), dpi.DpiScaleX, dpi.DpiScaleY);
    }

    /// <summary>
    /// Abrir o app (pela bandeja ou rodando o Concord de novo) com uma
    /// atualização já baixada mostra "Instalando atualização…" e reabre atualizado, em vez
    /// de esperar o app ser fechado de verdade — quem só fecha no X nunca atualizaria.
    /// Só com certeza de que não há chamada (a página informou) nem captura em andamento.
    /// </summary>
    private bool TryInstallReadyUpdate()
    {
        if (_nativeUpdater is not { IsUpdateReady: true } updater || _inVoiceCall != false || _coordinator?.IsCapturing == true) return false;
        var splash = new SplashWindow(SplashTheme.Load());
        splash.Show();
        splash.ShowStatus(new StartupStatus(StartupStage.Installing));
        // Deixa a tela de início desenhar antes de o processo sair.
        Dispatcher.BeginInvoke(DispatcherPriority.ApplicationIdle, () => updater.InstallNow(() => { _allowClose = true; Close(); }));
        return true;
    }

    /// <summary>Mostra a janela escondida na bandeja. Na partida ela é mostrada camuflada com
    /// <c>ShowActivated = false</c> (ver App.xaml.cs); se ficasse assim, <c>Show()</c> numa janela
    /// maximizada lança InvalidOperationException (o WPF não mostra maximizada sem ativar).</summary>
    internal static void ShowFromTray(Window window)
    {
        window.ShowActivated = true;
        window.Show();
    }

    /// <summary>Chamado quando uma segunda execução do Concord pede para esta aparecer
    /// (ver <see cref="SingleInstance"/>): volta da bandeja/minimizado e vem para a frente.</summary>
    public void BringToFront()
    {
        var wasAway = !IsVisible || WindowState == WindowState.Minimized;
        if (wasAway && TryInstallReadyUpdate()) return;
        if (!IsVisible) ShowFromTray(this);
        if (WindowState == WindowState.Minimized) WindowState = _isFullscreen ? WindowState.Normal : _lastVisibleWindowState;
        Activate();
        // Activate sozinho às vezes só pisca na barra de tarefas; alternar Topmost
        // traz a janela para cima sem deixá-la "sempre no topo".
        Topmost = true;
        Topmost = false;
        Focus();
    }

    private void OnMinimizeClick(object sender, RoutedEventArgs e) => WindowState = WindowState.Minimized;

    private void OnMaximizeClick(object sender, RoutedEventArgs e) =>
        WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;

    private void OnCloseClick(object sender, RoutedEventArgs e) => Close();

    private void UpdateMaximizeButtonGlyph() =>
        MaximizeButton.Content = WindowState == WindowState.Maximized ? RestoreGlyph : MaximizeGlyph;

    /// <summary>Fechar pelo X minimiza para a bandeja — só "Sair" no
    /// menu da bandeja (<see cref="TrayIconService.ExitRequested"/>) encerra o processo de verdade.</summary>
    private void OnClosingAttempt(object? sender, CancelEventArgs e)
    {
        RememberTheme();
        if (_allowClose) return;
        e.Cancel = true;
        Hide();
    }

    /// <summary>A página terminou de carregar pela primeira vez: o App troca a tela de início por esta janela.</summary>
    public event EventHandler? FirstPageLoaded;
    private bool _firstPageLoaded;

    private void OnNavigationCompleted(object? sender, Microsoft.Web.WebView2.Core.CoreWebView2NavigationCompletedEventArgs e)
    {
        if (ConnectivityPolicy.IsConnectivityFailure(e.IsSuccess, e.WebErrorStatus, e.HttpStatusCode))
        {
            _navigationFailures++;
            System.Diagnostics.Debug.WriteLine($"Navegação falhou: {e.WebErrorStatus} (HTTP {e.HttpStatusCode}), {_navigationFailures}ª seguida");
            ShowConnectivityOverlay();
        }
        else
        {
            if (e.IsSuccess) { _navigationFailures = 0; HideConnectivityOverlay(); }
            RememberTheme(); // na página de erro do Chromium não há tema para ler
        }
        if (_firstPageLoaded) return;
        _firstPageLoaded = true;
        FirstPageLoaded?.Invoke(this, EventArgs.Empty);
    }

    private int _navigationFailures;
    private CancellationTokenSource? _connectivityWait;
    private ConnectivityGate? _connectivityGate;
    private ConnectivityCountdown? _overlayCountdown;
    private readonly HttpClient _probeHttp = new();

    /// <summary>
    /// Navegação falhou por conexão: esconde o WebView2 (a página de erro do Chromium nunca fica à
    /// vista), mostra a tela nativa no tema da tela de início e espera a origem responder para
    /// recarregar. Só falha de navegação chega aqui — queda de rede com a página já carregada é da
    /// reconexão da própria página, e nada é recarregado por isso.
    /// </summary>
    private async void ShowConnectivityOverlay()
    {
        if (_connectivityWait is not null) return; // já esperando
        var theme = SplashTheme.Load();
        SplashWindow.ApplyPalette(Resources, theme);
        OverlayLogo.Source = BrandIcon.LoadFrame(dark: theme != "light", int.MaxValue);
        _overlayCountdown ??= new ConnectivityCountdown(OverlayCountdown, Dispatcher);
        OverlayTitle.Text = ConnectivityCopy.Checking;
        OverlayHint.Text = "";
        OverlayCountdown.Text = "";
        OverlayRetryButton.IsEnabled = false;
        Browser.Visibility = Visibility.Hidden;
        ConnectivityOverlay.Visibility = Visibility.Visible;

        var (holdFirstOnline, initialFailures) = ConnectivityPolicy.NavigationRetryStart(_navigationFailures);
        var probe = ConnectivityProbe.FromEnvironment(_probeHttp);
        var gate = _connectivityGate = new ConnectivityGate(async ct =>
        {
            var state = await probe.CheckAsync(ct);
            if (state != ConnectivityState.Online || !holdFirstOnline) return state;
            holdFirstOnline = false;
            return ConnectivityState.ServerDown;
        });
        gate.Checking += () =>
        {
            _overlayCountdown.Stop();
            OverlayCountdown.Text = ConnectivityCopy.Checking;
            OverlayRetryButton.IsEnabled = false;
        };
        gate.Failed += (state, delay) =>
        {
            (OverlayTitle.Text, OverlayHint.Text) = ConnectivityCopy.For(state);
            OverlayRetryButton.IsEnabled = true;
            _overlayCountdown.Start(delay);
        };
        var wait = _connectivityWait = new CancellationTokenSource();
        using var watch = ConnectivityProbe.WatchNetworkChanges(() => Dispatcher.BeginInvoke(() => gate.RetryNow(networkChanged: true)));
        try
        {
            await gate.WaitForOnlineAsync(wait.Token, initialFailures);
        }
        catch (OperationCanceledException) { return; } // página carregou por outro caminho ou janela fechando
        finally
        {
            if (_connectivityWait == wait) { _connectivityWait = null; _connectivityGate = null; }
            wait.Dispose();
        }
        // Recarrega com o WebView2 ainda escondido: se falhar de novo, a tela nativa continua
        // sem piscar a página de erro; se carregar, HideConnectivityOverlay devolve a página.
        OverlayCountdown.Text = ConnectivityCopy.Checking;
        OverlayRetryButton.IsEnabled = false;
        if (Browser.CoreWebView2 is not { } core) return;
        var target = TrustedOriginPolicy.FromEnvironment().IsTrusted(core.Source) ? core.Source : DesktopEnvironment.WebUrl;
        core.Navigate(target);
    }

    private void HideConnectivityOverlay()
    {
        _connectivityWait?.Cancel();
        _overlayCountdown?.Stop();
        if (ConnectivityOverlay.Visibility != Visibility.Visible) return;
        ConnectivityOverlay.Visibility = Visibility.Collapsed;
        Browser.Visibility = Visibility.Visible;
    }

    private void OnOverlayRetryClick(object sender, RoutedEventArgs e) => _connectivityGate?.RetryNow();

    /// <summary>Guarda o tema que a página usa para a tela de início da próxima abertura (ver <see cref="SplashTheme"/>).</summary>
    private async void RememberTheme()
    {
        try
        {
            if (Browser.CoreWebView2 is not { } core) return;
            SplashTheme.Save(await core.ExecuteScriptAsync(SplashTheme.ThemeScript));
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.Runtime.InteropServices.COMException)
        {
            // WebView2 ainda não pronto ou já fechado: fica o tema salvo antes.
        }
    }

    /// <summary>Botão da barra de tarefas e Alt+Tab com o logo no tema da barra (ver <see cref="BrandIcon"/>).</summary>
    private void ApplyWindowIcon()
    {
        if (BrandIcon.WindowIcon() is { } icon) Icon = icon;
    }

    private void OnUserPreferenceChanged(object? sender, Microsoft.Win32.UserPreferenceChangedEventArgs e)
    {
        if (e.Category == Microsoft.Win32.UserPreferenceCategory.General) Dispatcher.BeginInvoke(ApplyWindowIcon);
    }

    private void OnClosed(object? sender, EventArgs args)
    {
        Microsoft.Win32.SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;
        _updateBannerTimer?.Stop();
        _connectivityWait?.Cancel();
        _overlayCountdown?.Stop();
        _probeHttp.Dispose();
        _trayIcon?.Dispose();
        _ = _coordinator?.DisposeAsync();
        _ = _updateService?.DisposeAsync();
        _nativeUpdater?.ApplyOnExitIfReady();
        _messageBridge?.Dispose();
        _audioBridge?.Dispose();
        _videoBridge?.Dispose();
    }
}

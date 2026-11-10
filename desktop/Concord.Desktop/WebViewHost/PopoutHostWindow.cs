using System.Windows;
using System.Windows.Interop;
using Color = System.Windows.Media.Color;
using SolidColorBrush = System.Windows.Media.SolidColorBrush;
using Concord.Desktop.Configuration;
using Concord.Desktop.Security;
using Concord.Desktop.Shell;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Concord.Desktop.WebViewHost;

/// <summary>
/// Janela do app para "Abrir em outra janela" de uma transmissão: uma janela comum do Windows (arrasta para outro
/// monitor, maximiza, tela cheia própria) com um WebView2 no MESMO ambiente da janela principal, entregue à página
/// como a janela do <c>window.open</c> — assim o opener continua valendo e a página desenha o player nela por portal,
/// com o mesmo MediaStream. Nada de ponte nativa, host object ou permissão aqui: a janela fica presa em
/// <c>about:blank</c>, nega toda permissão e manda qualquer link para o navegador padrão.
/// </summary>
public sealed class PopoutHostWindow : Window
{
    private static readonly Color VideoSurface = Color.FromRgb(0x0c, 0x0a, 0x09); // stone-950, a superfície de vídeo
    private readonly WebView2 _browser = new();
    private bool _isFullscreen;
    private WindowState _preFullscreenState;
    private WindowStyle _preFullscreenStyle;
    private ResizeMode _preFullscreenResizeMode;
    private Rect? _preFullscreenBounds;

    public PopoutHostWindow(double width, double height, double? left, double? top)
    {
        Title = "Dispeak";
        Width = width;
        Height = height;
        MinWidth = PopoutWindowPolicy.MinWidth;
        MinHeight = PopoutWindowPolicy.MinHeight;
        Background = new SolidColorBrush(VideoSurface);
        Icon = System.Windows.Application.Current?.MainWindow?.Icon;
        if (left is { } x && top is { } y) { WindowStartupLocation = WindowStartupLocation.Manual; Left = x; Top = y; }
        else WindowStartupLocation = WindowStartupLocation.CenterScreen;
        _browser.DefaultBackgroundColor = System.Drawing.Color.FromArgb(VideoSurface.R, VideoSurface.G, VideoSurface.B);
        Content = _browser;
        Closed += (_, _) => _browser.Dispose();
    }

    /// <summary>Cria o WebView2 no ambiente compartilhado e o tranca antes de a página recebê-lo como janela aberta.</summary>
    public async Task<CoreWebView2> InitializeAsync(CoreWebView2Environment environment, TrustedOriginPolicy originPolicy)
    {
        await _browser.EnsureCoreWebView2Async(environment);
        var core = _browser.CoreWebView2;
        core.Settings.AreDevToolsEnabled = DesktopEnvironment.DevToolsEnabled;
        core.Settings.AreDefaultContextMenusEnabled = DesktopEnvironment.DevToolsEnabled;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = DesktopEnvironment.DevToolsEnabled;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = false; // a ponte nativa é só da janela principal

        core.NavigationStarting += (_, e) =>
        {
            if (PopoutWindowPolicy.AllowsPopoutNavigation(e.Uri)) return;
            e.Cancel = true;
            if (e.IsUserInitiated) WebViewHostService.TryOpenExternally(e.Uri);
        };
        core.NewWindowRequested += (_, e) =>
        {
            // daqui não nasce outra janela do app: link vai para o navegador padrão, o resto não abre
            e.Handled = true;
            if (PopoutWindowPolicy.Decide(originPolicy, e.Uri, null, null, e.IsUserInitiated) == NewWindowDecision.External) WebViewHostService.TryOpenExternally(e.Uri);
        };
        core.PermissionRequested += (_, e) => { e.State = CoreWebView2PermissionState.Deny; e.Handled = true; };
        core.WindowCloseRequested += (_, _) => Close();
        core.DocumentTitleChanged += (_, _) => Title = string.IsNullOrWhiteSpace(core.DocumentTitle) ? "Dispeak" : core.DocumentTitle;
        // a tela cheia da página (o player da janela) vira a tela cheia desta janela, no monitor onde ela está
        core.ContainsFullScreenElementChanged += (_, _) => { if (core.ContainsFullScreenElement) EnterFullscreen(); else ExitFullscreen(); };
        return core;
    }

    private void EnterFullscreen()
    {
        if (_isFullscreen) return;
        _isFullscreen = true;
        _preFullscreenState = WindowState;
        _preFullscreenStyle = WindowStyle;
        _preFullscreenResizeMode = ResizeMode;
        if (WindowState != WindowState.Normal) WindowState = WindowState.Normal;
        _preFullscreenBounds = new Rect(Left, Top, Width, Height);
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        var hwnd = new WindowInteropHelper(this).Handle;
        if (WindowGeometry.MonitorOf(hwnd) is { } screen) WindowGeometry.MoveTo(hwnd, screen.Monitor);
        else WindowState = WindowState.Maximized;
    }

    private void ExitFullscreen()
    {
        if (!_isFullscreen) return;
        _isFullscreen = false;
        WindowStyle = _preFullscreenStyle;
        ResizeMode = _preFullscreenResizeMode;
        WindowState = WindowState.Normal;
        if (_preFullscreenBounds is { } bounds) { Left = bounds.Left; Top = bounds.Top; Width = bounds.Width; Height = bounds.Height; }
        WindowState = _preFullscreenState == WindowState.Minimized ? WindowState.Normal : _preFullscreenState;
    }
}

using System.IO;
using Concord.Desktop.Configuration;
using Concord.Desktop.Security;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.WebViewHost;

/// <summary>
/// Prepara o CoreWebView2 antes de qualquer navegação: pasta de perfil estável
/// (cookies/sessão sobrevivem a reinício e a atualização do app), DevTools
/// desligado em produção, permissões de mídia auto-concedidas só para a
/// origem confiável, navegação externa sempre reaberta no navegador padrão.
/// Ameaça: uma página comprometida rodando dentro do WebView2 tentando abrir
/// `window.chrome.webview.hostObjects`, navegar o frame principal para fora,
/// ou pedir câmera/mic silenciosamente para uma origem errada — todos os três
/// caminhos são fechados aqui, antes que qualquer JS do frontend rode.
/// </summary>
public sealed class WebViewHostService
{
    private readonly TrustedOriginPolicy _originPolicy;
    private CoreWebView2Environment? _environment;

    public WebViewHostService(TrustedOriginPolicy originPolicy) => _originPolicy = originPolicy;

    public async Task InitializeAsync(Microsoft.Web.WebView2.Wpf.WebView2 webView)
    {
        Directory.CreateDirectory(DesktopEnvironment.UserDataFolder);
        var options = new CoreWebView2EnvironmentOptions
        {
            AdditionalBrowserArguments = WebViewProcessPriority.BrowserArguments,
        };
        _environment = await CoreWebView2Environment.CreateAsync(null, DesktopEnvironment.UserDataFolder, options);
        await webView.EnsureCoreWebView2Async(_environment);

        var core = webView.CoreWebView2;
        core.Settings.AreDevToolsEnabled = DesktopEnvironment.DevToolsEnabled;
        core.Settings.AreDefaultContextMenusEnabled = DesktopEnvironment.DevToolsEnabled;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = DesktopEnvironment.DevToolsEnabled;
        // Sem acesso genérico a arquivo/terminal/processo: nenhum host object é
        // registrado aqui. Toda comunicação nativa passa só pela ponte de
        // mensagens JSON (WebViewMessageBridge) validada por tipo e origem.

        core.NavigationStarting += OnNavigationStarting;
        core.NewWindowRequested += OnNewWindowRequested;
        core.PermissionRequested += OnPermissionRequested;

        core.Navigate(DesktopEnvironment.WebUrl);
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        // Só o frame principal é restrito à origem confiável; a origem trocar
        // dentro da mesma navegação de topo (ex.: um link malicioso injetado)
        // é exatamente o caso que isto bloqueia.
        if (e.IsUserInitiated && !_originPolicy.AllowsMainFrameNavigation(e.Uri))
        {
            e.Cancel = true;
            TryOpenExternally(e.Uri);
        }
        else if (!_originPolicy.AllowsMainFrameNavigation(e.Uri))
        {
            e.Cancel = true;
        }
    }

    private void OnNewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        // `target="_blank"` e `window.open` sempre vão para o navegador padrão do
        // usuário — o app nunca cria uma segunda janela de WebView2.
        e.Handled = true;
        TryOpenExternally(e.Uri);
    }

    private void OnPermissionRequested(object? sender, CoreWebView2PermissionRequestedEventArgs e)
    {
        var isTrusted = _originPolicy.IsTrusted(e.Uri);
        var isMedia = e.PermissionKind is CoreWebView2PermissionKind.Microphone
            or CoreWebView2PermissionKind.Camera
            or CoreWebView2PermissionKind.Autoplay;
        e.State = isTrusted && isMedia ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
        e.Handled = true;
    }

    private static void TryOpenExternally(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return;
        if (uri.Scheme is not ("http" or "https")) return; // nunca deixa o SO interpretar um esquema arbitrário
        try
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
        }
        catch (System.ComponentModel.Win32Exception) { }
    }
}

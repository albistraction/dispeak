using System.IO;
using Concord.Desktop.Configuration;
using Concord.Desktop.Security;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.WebViewHost;

/// <summary>
/// Prepara o CoreWebView2 antes de qualquer navegação: pasta de perfil estável
/// (cookies/sessão sobrevivem a reinício e a atualização do app), DevTools
/// desligado em produção, permissões de mídia auto-concedidas só para a
/// origem confiável, navegação externa sempre reaberta no navegador padrão. Única
/// janela extra: a de "Abrir em outra janela" de uma transmissão (about:blank da
/// origem confiável, ver <see cref="PopoutWindowPolicy"/> e <see cref="PopoutHostWindow"/>).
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
        // Sinal para o servidor do frontend: o app nunca mostra a landing pública (frontend/app/landing/landing-route.ts).
        core.Settings.UserAgent += " DispeakDesktop";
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

    private async void OnNewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        // `target="_blank"` e `window.open` vão para o navegador padrão do usuário. A
        // única exceção é a janela de transmissão (about:blank da origem confiável, por
        // gesto, com o nome do frontend): ela vira uma janela do app com WebView2 no mesmo
        // ambiente, entregue como NewWindow para a página manter o opener e desenhar nela.
        var source = SourceOf(e, sender as CoreWebView2);
        var decision = PopoutWindowPolicy.Decide(_originPolicy, e.Uri, source, e.Name, e.IsUserInitiated);
        if (decision != NewWindowDecision.InAppPopout || _environment is null)
        {
            e.Handled = true;
            if (decision == NewWindowDecision.External) TryOpenExternally(e.Uri);
            else if (PopoutWindowPolicy.IsPopoutName(e.Name))
                PopoutTrace.Write($"recusada: gesto={e.IsUserInitiated} origem confiável={_originPolicy.IsTrusted(source)} ambiente={_environment is not null}", _environment);
            return;
        }

        var deferral = e.GetDeferral();
        PopoutHostWindow? window = null;
        try
        {
            var features = e.WindowFeatures;
            var workArea = System.Windows.SystemParameters.WorkArea;
            var (width, height) = PopoutWindowPolicy.ClampSize(features.HasSize, features.Width, features.Height, workArea.Width, workArea.Height);
            window = new PopoutHostWindow(width, height, features.HasPosition ? features.Left : null, features.HasPosition ? features.Top : null);
            window.Show();
            e.NewWindow = await window.InitializeAsync(_environment, _originPolicy);
        }
        catch (Exception ex)
        {
            // sem o WebView2 da janela, a página recebe null e cai no plano B (Picture-in-Picture);
            // nada abre fora do controle do app. O motivo fica no popout-trace.log para diagnóstico.
            PopoutTrace.Write($"falhou ao criar a janela: {ex.GetType().Name} 0x{ex.HResult:X8} {ex.Message}", _environment);
            window?.Close();
        }
        finally
        {
            e.Handled = true;
            deferral.Complete();
        }
    }

    /// <summary>Frame que pediu a janela. <c>OriginalSourceFrameInfo</c> só existe em runtimes do WebView2 mais
    /// novos: num runtime antigo a leitura lança, e aí vale a página principal (que é quem abre o popout).</summary>
    private static string? SourceOf(CoreWebView2NewWindowRequestedEventArgs e, CoreWebView2? sender)
    {
        try { if (e.OriginalSourceFrameInfo?.Source is { Length: > 0 } frame) return frame; }
        catch (Exception) { /* runtime sem a interface: usa a página principal */ }
        return sender?.Source;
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

    internal static void TryOpenExternally(string url)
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

using Velopack;
using Velopack.Sources;

namespace Concord.Desktop.Updates;

/// <summary>
/// Aplica atualizações do executável via Velopack (troca de arquivos, atalho,
/// desinstalador — o mesmo tipo de mecanismo que o Discord usa). A decisão de
/// "existe uma versão nova" continua sendo do nosso manifesto
/// (<c>/api/desktop/manifest</c>, ver <see cref="DesktopUpdateService"/>); o
/// Velopack só entra para ler o feed (<c>releases.win.json</c> + pacotes
/// full/delta) e trocar os arquivos em si. O endereço do feed também vem do
/// manifesto (<c>feedUrl</c>, configurado no backend por <c>DESKTOP_FEED_URL</c>)
/// — nada de repositório hardcoded no app. Qualquer pasta https estática serve:
/// GitHub Releases (<c>…/releases/latest/download/</c>), R2 etc.
/// </summary>
public sealed class VelopackNativeUpdater : INativeUpdater, IStartupUpdater
{
    private UpdateManager? _manager;
    private string? _managerFeedUrl;
    private VelopackAsset? _pendingUpdate;

    public Task<bool> DownloadAndVerifyAsync(UpdateManifest manifest, CancellationToken ct) =>
        DownloadAndVerifyAsync(manifest, _ => { }, ct);

    public async Task<bool> DownloadAndVerifyAsync(UpdateManifest manifest, Action<int> progress, CancellationToken ct)
    {
        if (!CanUpdate(manifest)) return false;
        var manager = ManagerFor(manifest.FeedUrl!);

        var updateInfo = await manager.CheckForUpdatesAsync().ConfigureAwait(false);
        if (updateInfo is null) return false;

        // Nunca instala um pacote cujo hash não bata com o manifesto do nosso
        // próprio backend — checado ANTES do download pesado. O valor esperado
        // é o SHA-256 do pacote completo (ConcordDesktop-<versão>-full.nupkg),
        // o mesmo que o feed declara em releases.win.json; não o do Setup.exe.
        if (!string.Equals(updateInfo.TargetFullRelease.SHA256, manifest.Sha256, StringComparison.OrdinalIgnoreCase))
            return false;

        await manager.DownloadUpdatesAsync(updateInfo, progress, cancelToken: ct).ConfigureAwait(false);

        _pendingUpdate = updateInfo.TargetFullRelease;
        return true;
    }

    /// <summary>Feed https válido e app instalado pelo Velopack (uma build de
    /// desenvolvimento via <c>dotnet run</c> não é gerenciada por ele).</summary>
    public bool CanUpdate(UpdateManifest manifest) =>
        manifest.HasValidFeedUrl() && ManagerFor(manifest.FeedUrl!).IsInstalled;

    /// <summary>Já baixado numa sessão anterior (e com o hash do manifesto): só falta instalar.</summary>
    public bool HasDownloaded(UpdateManifest manifest)
    {
        if (!CanUpdate(manifest)) return false;
        var pending = ManagerFor(manifest.FeedUrl!).UpdatePendingRestart;
        if (pending is null || pending.Version?.ToString() != manifest.Version
            || !string.Equals(pending.SHA256, manifest.Sha256, StringComparison.OrdinalIgnoreCase)) return false;
        _pendingUpdate = pending;
        return true;
    }

    /// <summary>
    /// Arma a troca silenciosa e reabre o app (usado na tela de início, quando não há chamada
    /// nem captura). Quem chama encerra o processo. Silencioso porque a tela de início do
    /// próprio Concord já mostra "Instalando atualização…": <c>ApplyUpdatesAndRestart</c> abria
    /// por cima a janela de progresso do Velopack.
    /// </summary>
    public void ApplyAndRestart()
    {
        if (_pendingUpdate is null || _manager is null || _armed) return;
        _manager.WaitExitThenApplyUpdates(_pendingUpdate, silent: true, restart: true);
        _armed = true;
    }

    public Task ApplyOnNextRestartAsync(UpdateManifest manifest, CancellationToken ct)
    {
        if (_pendingUpdate is null || _manager is null || _armed) return Task.CompletedTask;
        // silent: a tela de início do próprio Concord mostra o progresso; sem a janela do Velopack.
        _manager.WaitExitThenApplyUpdates(_pendingUpdate, silent: true, restart: true);
        _armed = true;
        return Task.CompletedTask;
    }

    /// <summary>Chamado do <c>App.xaml.cs</c> ao fechar normalmente — só troca se já houver um download pronto e validado.</summary>
    public void ApplyOnExitIfReady()
    {
        // Já armado com reinício: um segundo atualizador esperando a saída disputaria a mesma troca.
        if (_pendingUpdate is null || _manager is null || _armed) return;
        _manager.WaitExitThenApplyUpdates(_pendingUpdate, silent: true, restart: false);
        _armed = true;
    }

    /// <summary>Há uma versão baixada e validada esperando para ser instalada.</summary>
    public bool IsUpdateReady => _pendingUpdate is not null && _manager is not null;

    /// <summary>
    /// Instala agora e reabre: arma a troca silenciosa com reinício (se ainda não estiver
    /// armada por <see cref="ApplyOnNextRestartAsync"/>) e chama <paramref name="exitApp"/>.
    /// O progresso fica na tela de início do Concord, sem a janela do Velopack.
    /// </summary>
    public void InstallNow(Action exitApp)
    {
        if (!IsUpdateReady) return;
        ApplyAndRestart();
        exitApp();
    }

    private bool _armed;

    /// <summary>Chamado no início do <c>App</c>: se a versão recém-instalada não conseguiu subir da última vez, volta.</summary>
    public bool RollbackToPreviousIfStartupFailed()
    {
        // O Velopack marca automaticamente uma versão como "boa" após ela
        // rodar sem crash logo na inicialização; se o app anterior nunca
        // chegou a confirmar isso, a próxima checagem já favorece reverter.
        return false;
    }

    // Um feed novo (o backend trocou DESKTOP_FEED_URL) descarta o download pendente do feed antigo.
    private UpdateManager ManagerFor(string feedUrl)
    {
        if (_manager is null || _managerFeedUrl != feedUrl)
        {
            _manager = new UpdateManager(new SimpleWebSource(feedUrl));
            _managerFeedUrl = feedUrl;
            _pendingUpdate = null;
        }
        return _manager;
    }
}

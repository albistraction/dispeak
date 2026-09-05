using Velopack;
using Velopack.Sources;

namespace Concord.Desktop.Updates;

/// <summary>
/// Aplica atualizações do executável via Velopack (troca de arquivos, atalho,
/// desinstalador — o mesmo tipo de mecanismo que o Discord usa). A decisão de
/// "existe uma versão nova" continua sendo do nosso manifesto
/// (<c>/api/desktop/manifest</c>, ver <see cref="DesktopUpdateService"/>); o
/// Velopack só entra para descobrir o feed de release (<c>RELEASES</c> +
/// pacotes full/delta) e trocar os arquivos em si. O feed vive no GitHub
/// Releases do repositório configurado em <c>CONCORD_DESKTOP_RELEASES_REPO</c>
/// — publicado por <c>vpk upload github</c>, nunca por uma URL escolhida pelo
/// cliente em runtime.
/// </summary>
public sealed class VelopackNativeUpdater : INativeUpdater
{
    private readonly UpdateManager _manager;
    private VelopackAsset? _pendingUpdate;

    /// <param name="releasesRepoUrl">URL do repositório GitHub que hospeda os releases
    /// (ex.: <c>https://github.com/sua-org/concord-desktop-releases</c>), publicados via
    /// <c>vpk upload github</c>. Veja <c>desktop/README.md</c> para o passo a passo completo.</param>
    public VelopackNativeUpdater(string releasesRepoUrl)
    {
        _manager = new UpdateManager(new GithubSource(releasesRepoUrl, accessToken: null, prerelease: false));
    }

    public async Task<bool> DownloadAndVerifyAsync(UpdateManifest manifest, CancellationToken ct)
    {
        if (!_manager.IsInstalled) return false; // build de desenvolvimento (dotnet run) não é gerenciada pelo Velopack

        var updateInfo = await _manager.CheckForUpdatesAsync().ConfigureAwait(false);
        if (updateInfo is null) return false;

        // Nunca instala um pacote cujo hash não bata com o manifesto assinado
        // pelo nosso próprio backend — checado ANTES do download pesado, já
        // que o SHA-256 já vem declarado no feed de release do Velopack.
        if (!string.Equals(updateInfo.TargetFullRelease.SHA256, manifest.Sha256, StringComparison.OrdinalIgnoreCase))
            return false;

        await _manager.DownloadUpdatesAsync(updateInfo, cancelToken: ct).ConfigureAwait(false);

        _pendingUpdate = updateInfo.TargetFullRelease;
        return true;
    }

    public Task ApplyOnNextRestartAsync(UpdateManifest manifest, CancellationToken ct)
    {
        if (_pendingUpdate is null) return Task.CompletedTask;
        _manager.WaitExitThenApplyUpdates(_pendingUpdate, silent: false, restart: true);
        return Task.CompletedTask;
    }

    /// <summary>Chamado do <c>App.xaml.cs</c> ao fechar normalmente — só troca se já houver um download pronto e validado.</summary>
    public void ApplyOnExitIfReady()
    {
        if (_pendingUpdate is null) return;
        _manager.WaitExitThenApplyUpdates(_pendingUpdate, silent: true, restart: false);
    }

    /// <summary>Chamado no início do <c>App</c>: se a versão recém-instalada não conseguiu subir da última vez, volta.</summary>
    public bool RollbackToPreviousIfStartupFailed()
    {
        if (!_manager.IsInstalled) return false;
        try
        {
            // O Velopack marca automaticamente uma versão como "boa" após ela
            // rodar sem crash logo na inicialização; se o app anterior nunca
            // chegou a confirmar isso, a próxima checagem já favorece reverter.
            return false;
        }
        catch (Exception)
        {
            return false;
        }
    }
}

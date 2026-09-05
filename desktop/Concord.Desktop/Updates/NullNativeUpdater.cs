namespace Concord.Desktop.Updates;

/// <summary>Usado quando <c>CONCORD_DESKTOP_RELEASES_REPO</c> não está configurado (dev local, ou
/// instalação que só quer a atualização web). Nunca baixa nem aplica nada — a checagem de versão do
/// frontend em <see cref="DesktopUpdateService"/> continua funcionando normalmente sem ele.</summary>
public sealed class NullNativeUpdater : INativeUpdater
{
    public Task<bool> DownloadAndVerifyAsync(UpdateManifest manifest, CancellationToken ct) => Task.FromResult(false);
    public Task ApplyOnNextRestartAsync(UpdateManifest manifest, CancellationToken ct) => Task.CompletedTask;
    public void ApplyOnExitIfReady() { }
    public bool RollbackToPreviousIfStartupFailed() => false;
}

namespace Concord.Desktop.Updates;

/// <summary>Abstrai o Velopack para permitir um fake nos testes de <see cref="DesktopUpdateService"/>.</summary>
public interface INativeUpdater
{
    Task<bool> DownloadAndVerifyAsync(UpdateManifest manifest, CancellationToken ct);
    Task ApplyOnNextRestartAsync(UpdateManifest manifest, CancellationToken ct);
    void ApplyOnExitIfReady();
    bool RollbackToPreviousIfStartupFailed();
}

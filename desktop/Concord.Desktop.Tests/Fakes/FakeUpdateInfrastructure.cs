using Concord.Desktop.Updates;

namespace Concord.Desktop.Tests.Fakes;

public sealed class FakeUpdateHttpClient : IUpdateHttpClient
{
    public FrontendVersionInfo? FrontendVersion { get; set; }
    public UpdateManifest? NativeManifest { get; set; }

    public Task<FrontendVersionInfo?> GetFrontendVersionAsync(CancellationToken ct) => Task.FromResult(FrontendVersion);
    public Task<UpdateManifest?> GetNativeManifestAsync(CancellationToken ct) => Task.FromResult(NativeManifest);
}

public sealed class FakeNativeUpdater : INativeUpdater
{
    public bool DownloadResult { get; set; } = true;
    public UpdateManifest? Applied { get; private set; }
    public bool ApplyOnExitCalled { get; private set; }

    public Task<bool> DownloadAndVerifyAsync(UpdateManifest manifest, CancellationToken ct) => Task.FromResult(DownloadResult);
    public Task ApplyOnNextRestartAsync(UpdateManifest manifest, CancellationToken ct) { Applied = manifest; return Task.CompletedTask; }
    public void ApplyOnExitIfReady() => ApplyOnExitCalled = true;
    public bool RollbackToPreviousIfStartupFailed() => false;
}

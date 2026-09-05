using Concord.Desktop.Tests.Fakes;
using Concord.Desktop.Updates;
using Xunit;

namespace Concord.Desktop.Tests;

public class DesktopUpdateServiceTests
{
    private static UpdateManifest Manifest(string version, bool mandatory = false) =>
        new(version, "1.0.0", "https://example.test/pkg", new string('a', 64), mandatory, DateTimeOffset.UtcNow);

    [Fact]
    public async Task CheckFrontendOnceAsync_RaisesEventOnlyWhenVersionChanges()
    {
        var http = new FakeUpdateHttpClient { FrontendVersion = new FrontendVersionInfo("1.0.0", null, null) };
        var raisedCount = 0;
        var service = new DesktopUpdateService(http, "1.0.0", () => false, new FakeNativeUpdater());
        service.FrontendUpdateAvailable += (_, _) => raisedCount++;

        await service.CheckFrontendOnceAsync(CancellationToken.None);
        await service.CheckFrontendOnceAsync(CancellationToken.None); // mesma versão de novo

        Assert.Equal(1, raisedCount);

        http.FrontendVersion = new FrontendVersionInfo("1.0.1", null, null);
        await service.CheckFrontendOnceAsync(CancellationToken.None);
        Assert.Equal(2, raisedCount);
    }

    [Fact]
    public async Task CheckNativeOnceAsync_DownloadsAndReportsReadyWhenNewerAndValid()
    {
        var http = new FakeUpdateHttpClient { NativeManifest = Manifest("2.0.0") };
        var updater = new FakeNativeUpdater();
        var service = new DesktopUpdateService(http, "1.0.0", () => false, updater);
        var readyRaised = false;
        service.NativeUpdateReady += (_, _) => readyRaised = true;

        await service.CheckNativeOnceAsync(CancellationToken.None);

        Assert.True(readyRaised);
    }

    [Fact]
    public async Task CheckNativeOnceAsync_IgnoresManifestNotNewerThanInstalled()
    {
        var http = new FakeUpdateHttpClient { NativeManifest = Manifest("1.0.0") };
        var updater = new FakeNativeUpdater();
        var service = new DesktopUpdateService(http, "1.0.0", () => false, updater);

        await service.CheckNativeOnceAsync(CancellationToken.None);

        Assert.Null(updater.Applied);
    }

    [Fact]
    public async Task CheckNativeOnceAsync_MandatoryUpdate_DoesNotApplyWhileCaptureIsBusy()
    {
        var http = new FakeUpdateHttpClient { NativeManifest = Manifest("2.0.0", mandatory: true) };
        var updater = new FakeNativeUpdater();
        var service = new DesktopUpdateService(http, "1.0.0", () => true /* capturando */, updater);

        await service.CheckNativeOnceAsync(CancellationToken.None);

        Assert.Null(updater.Applied); // nunca reinicia com uma captura em andamento
    }

    [Fact]
    public async Task CheckNativeOnceAsync_MandatoryUpdate_AppliesWhenIdle()
    {
        var http = new FakeUpdateHttpClient { NativeManifest = Manifest("2.0.0", mandatory: true) };
        var updater = new FakeNativeUpdater();
        var service = new DesktopUpdateService(http, "1.0.0", () => false, updater);

        await service.CheckNativeOnceAsync(CancellationToken.None);

        Assert.NotNull(updater.Applied);
    }
}

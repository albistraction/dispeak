using Concord.Desktop.Shell;
using Concord.Desktop.Tests.Fakes;
using Concord.Desktop.Updates;
using Xunit;

namespace Concord.Desktop.Tests;

public class StartupUpdateFlowTests
{
    private const string Sha = "D19ADB2633159C6A3449CDD79251C8B05F1984F8CA422FA6803B1F251966CAF5";

    private static UpdateManifest Manifest(string version = "1.0.3") =>
        new(version, "1.0.0", "https://feed.example/ConcordDesktop-win-Setup.exe", Sha, false, DateTimeOffset.UnixEpoch, "https://feed.example/");

    private sealed class FakeStartupUpdater : IStartupUpdater
    {
        public bool CanUpdateResult { get; set; } = true;
        public bool AlreadyDownloaded { get; set; }
        public Func<Action<int>, CancellationToken, Task<bool>> Download { get; set; } = (progress, _) => { progress(50); progress(100); return Task.FromResult(true); };
        public bool Applied { get; private set; }
        public bool DownloadCalled { get; private set; }

        public bool CanUpdate(UpdateManifest manifest) => CanUpdateResult;
        public bool HasDownloaded(UpdateManifest manifest) => AlreadyDownloaded;
        public Task<bool> DownloadAndVerifyAsync(UpdateManifest manifest, Action<int> progress, CancellationToken ct) { DownloadCalled = true; return Download(progress, ct); }
        public void ApplyAndRestart() => Applied = true;
    }

    /// <summary>IProgress síncrono: <see cref="Progress{T}"/> posta no contexto e chegaria fora de ordem no teste.</summary>
    private sealed class Recorder : IProgress<StartupStatus>
    {
        public List<StartupStatus> Seen { get; } = [];
        public void Report(StartupStatus value) => Seen.Add(value);
        public List<StartupStage> Stages => Seen.Select(s => s.Stage).Distinct().ToList();
    }

    private static Task<bool> Run(IUpdateHttpClient http, IStartupUpdater updater, Recorder report, string installed = "1.0.2") =>
        StartupUpdateFlow.RunAsync(http, updater, installed, report, TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(5));

    [Fact]
    public async Task NewVersion_DownloadsWithProgress_InstallsAndRestarts()
    {
        var updater = new FakeStartupUpdater();
        var report = new Recorder();

        var restarting = await Run(new FakeUpdateHttpClient { NativeManifest = Manifest() }, updater, report);

        Assert.True(restarting);
        Assert.True(updater.Applied);
        Assert.Equal([StartupStage.Checking, StartupStage.Downloading, StartupStage.Installing], report.Stages);
        Assert.Contains(report.Seen, s => s.Stage == StartupStage.Downloading && s.Percent == 50 && s.Version == "1.0.3");
    }

    [Fact]
    public async Task AlreadyDownloadedInAnEarlierSession_InstallsWithoutDownloadingAgain()
    {
        var updater = new FakeStartupUpdater { AlreadyDownloaded = true };
        var report = new Recorder();

        Assert.True(await Run(new FakeUpdateHttpClient { NativeManifest = Manifest() }, updater, report));
        Assert.False(updater.DownloadCalled);
        Assert.True(updater.Applied);
    }

    [Fact]
    public async Task SameVersion_OpensWithoutUpdating()
    {
        var updater = new FakeStartupUpdater();
        var report = new Recorder();

        Assert.False(await Run(new FakeUpdateHttpClient { NativeManifest = Manifest("1.0.2") }, updater, report));
        Assert.False(updater.DownloadCalled);
        Assert.Equal(StartupStage.Starting, report.Seen[^1].Stage);
    }

    [Fact]
    public async Task BackendOffline_OpensWithoutUpdating()
    {
        var report = new Recorder();

        Assert.False(await Run(new FakeUpdateHttpClient { NativeManifest = null }, new FakeStartupUpdater(), report));
        Assert.Equal([StartupStage.Checking, StartupStage.Starting], report.Stages);
    }

    [Fact]
    public async Task SlowBackend_GivesUpAtTheTimeoutAndOpens()
    {
        var http = new HangingHttpClient();
        var report = new Recorder();

        var restarting = await StartupUpdateFlow.RunAsync(http, new FakeStartupUpdater(), "1.0.2", report, TimeSpan.FromMilliseconds(50), TimeSpan.FromSeconds(5));

        Assert.False(restarting);
        Assert.Equal(StartupStage.Starting, report.Seen[^1].Stage);
    }

    [Fact]
    public async Task DevelopmentBuild_NeverDownloads()
    {
        var updater = new FakeStartupUpdater { CanUpdateResult = false };

        Assert.False(await Run(new FakeUpdateHttpClient { NativeManifest = Manifest() }, updater, new Recorder()));
        Assert.False(updater.DownloadCalled);
    }

    [Fact]
    public async Task DownloadFails_ShowsFailureThenOpensTheCurrentVersion()
    {
        var updater = new FakeStartupUpdater { Download = (_, _) => throw new HttpRequestException("rede caiu") };
        var report = new Recorder();

        Assert.False(await Run(new FakeUpdateHttpClient { NativeManifest = Manifest() }, updater, report));
        Assert.False(updater.Applied);
        Assert.Equal([StartupStage.Checking, StartupStage.Downloading, StartupStage.Failed, StartupStage.Starting], report.Stages);
    }

    [Fact]
    public async Task HashMismatch_IsTreatedAsFailure_NeverInstalls()
    {
        var updater = new FakeStartupUpdater { Download = (_, _) => Task.FromResult(false) };

        Assert.False(await Run(new FakeUpdateHttpClient { NativeManifest = Manifest() }, updater, new Recorder()));
        Assert.False(updater.Applied);
    }

    private sealed class HangingHttpClient : IUpdateHttpClient
    {
        public Task<FrontendVersionInfo?> GetFrontendVersionAsync(CancellationToken ct) => Task.FromResult<FrontendVersionInfo?>(null);
        public async Task<UpdateManifest?> GetNativeManifestAsync(CancellationToken ct) { await Task.Delay(Timeout.Infinite, ct); return null; }
    }
}

public class SplashCopyAndThemeTests
{
    [Theory]
    [InlineData("\"dark\"", "dark")]
    [InlineData("\"light\"", "light")]
    [InlineData("light", "light")]
    [InlineData("null", null)]
    [InlineData("\"sepia\"", null)]
    [InlineData(null, null)]
    public void Normalize_AcceptsOnlyKnownThemes_FromTheWebViewScriptResult(string? raw, string? expected)
    {
        Assert.Equal(expected, SplashTheme.Normalize(raw));
    }

    [Fact]
    public void DownloadText_ShowsVersionAndPercent()
    {
        var (title, detail) = SplashCopy.For(new StartupStatus(StartupStage.Downloading, 42, "1.0.3"));

        Assert.Equal("Baixando atualização…", title);
        Assert.Equal("Versão 1.0.3 · 42%", detail);
    }

    [Fact]
    public void AfterUpdateRestart_SplashSaysWhichVersionWasInstalled()
    {
        Assert.Equal("Atualizado para a versão 1.0.14", SplashCopy.For(new StartupStatus(StartupStage.Checking), "1.0.14").Detail);
        Assert.Equal("Atualizado para a versão 1.0.14", SplashCopy.For(new StartupStatus(StartupStage.Starting), "1.0.14").Detail);
        Assert.Equal("", SplashCopy.For(new StartupStatus(StartupStage.Starting)).Detail);
    }

    [Fact]
    public void EveryStage_HasPortugueseText()
    {
        foreach (var stage in Enum.GetValues<StartupStage>())
            Assert.False(string.IsNullOrWhiteSpace(SplashCopy.For(new StartupStatus(stage, 0, "1.0.3")).Title));
    }
}

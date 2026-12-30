using Concord.Desktop.Capture;
using Concord.Desktop.Tests.Fakes;
using Xunit;

namespace Concord.Desktop.Tests;

public class NativeCaptureCoordinatorTests
{
    private const int SessionId = 1;

    private static CaptureTarget MakeTarget(int pid = 1234, long handle = 5678, CaptureTargetKind kind = CaptureTargetKind.Window) =>
        new(kind, pid, handle, "jogo.exe", "Meu Jogo", null, null);

    // Regressão (2026-11-10): o loop do WASAPI morria calado (dispositivo de som trocado) e a transmissão seguia muda.
    [Fact]
    public async Task AudioFailedMidCapture_RestartsWithAFreshEngineAndSameActivation()
    {
        NativeCaptureCoordinator.AudioRestartDelay = TimeSpan.Zero;
        var first = new FakeProcessLoopbackAudioEngine();
        var second = new FakeProcessLoopbackAudioEngine();
        var engines = new Queue<FakeProcessLoopbackAudioEngine>(new[] { first, second });
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => engines.Dequeue(), () => video, SessionId);
        var forwarded = 0;
        coordinator.SamplesCaptured += (_, _) => forwarded++;
        await coordinator.StartAsync(MakeTarget(pid: 4242), SessionId, CancellationToken.None);

        first.SimulateCaptureFailed("GetNextPacketSize hr=0x88890004");
        await WaitUntil(() => second.IsCapturing);

        Assert.True(first.Disposed);
        Assert.Equal(first.StartedWith, second.StartedWith);
        second.SimulateSamples(new float[] { 0.5f, 0.5f });
        Assert.Equal(1, forwarded);
        Assert.True(coordinator.IsCapturing);
    }

    [Fact]
    public async Task AudioFailedMidCapture_RestartsExhausted_WarnsAndKeepsVideo()
    {
        NativeCaptureCoordinator.AudioRestartDelay = TimeSpan.Zero;
        var first = new FakeProcessLoopbackAudioEngine();
        var created = 0;
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => created++ == 0 ? first : new FakeProcessLoopbackAudioEngine { StartThrows = true }, () => video, SessionId);
        CaptureStateSnapshot? last = null;
        coordinator.StateChanged += (_, state) => last = state;
        await coordinator.StartAsync(MakeTarget(), SessionId, CancellationToken.None);

        first.SimulateCaptureFailed("GetBuffer hr=0x88890004");
        await WaitUntil(() => last is { AudioAvailable: false } && last.Reason is not null);

        Assert.Equal(1 + NativeCaptureCoordinator.MaxAudioRestarts, created);
        Assert.Contains("áudio", last!.Reason);
        Assert.True(coordinator.IsCapturing);
    }

    [Fact]
    public async Task AudioGlitched_IsForwardedOnlyWhileTheCaptureIsActive()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => new FakeWindowVideoCaptureEngine(), SessionId);
        var glitches = 0;
        coordinator.AudioGlitched += (_, _) => glitches++;
        await coordinator.StartAsync(MakeTarget(), SessionId, CancellationToken.None);

        audio.SimulateGlitch();
        await coordinator.StopAsync();
        audio.SimulateGlitch();

        Assert.Equal(1, glitches);
    }

    private static async Task WaitUntil(Func<bool> condition)
    {
        for (var i = 0; i < 200 && !condition(); i++) await Task.Delay(10);
        Assert.True(condition());
    }

    [Fact]
    public async Task StartAsync_HappyPath_UsesOnlyTheRequestedProcessId()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);

        var result = await coordinator.StartAsync(MakeTarget(pid: 4242), SessionId, CancellationToken.None);

        Assert.True(result.Success);
        Assert.True(coordinator.IsCapturing);
        Assert.Equal(4242, audio.StartedForProcessId);
    }

    // Regressão (2026-11-11): a tela excluía a árvore inteira do Dispeak.exe, e tudo o que o app abriu ia junto — o
    // navegador padrão aberto por um link do chat (quando ainda não estava rodando) nasce filho do Dispeak.exe e a
    // transmissão saía sem o som dele. Só a árvore do navegador do WebView2 (as vozes da chamada) pode ficar de fora.
    [Fact]
    public async Task StartAsync_ForScreenTarget_ExcludesOnlyTheWebViewBrowserTree()
    {
        const int webViewBrowserPid = 7777;
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId, callAudioProcessId: webViewBrowserPid);

        var result = await coordinator.StartAsync(MakeTarget(kind: CaptureTargetKind.Screen), SessionId, CancellationToken.None);

        Assert.True(result.Success);
        Assert.True(result.AudioAvailable);
        Assert.Equal(ProcessLoopbackMode.ExcludeTargetProcessTree, audio.StartedWith?.Mode);
        Assert.Equal(webViewBrowserPid, audio.StartedWith?.TargetProcessId);
        Assert.NotEqual(Environment.ProcessId, audio.StartedWith?.TargetProcessId);
        Assert.Equal(CaptureTargetKind.Screen, video.StartedForKind);
    }

    // Sem o PID do WebView2, a exclusão ampla (árvore do Dispeak.exe) continua: nunca retransmitir a chamada vem antes.
    [Fact]
    public async Task StartAsync_ForScreenTarget_WithoutWebViewBrowserPid_ExcludesTheWholeAppTree()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);

        await coordinator.StartAsync(MakeTarget(kind: CaptureTargetKind.Screen), SessionId, CancellationToken.None);

        Assert.Equal(ProcessLoopbackMode.ExcludeTargetProcessTree, audio.StartedWith?.Mode);
        Assert.Equal(Environment.ProcessId, audio.StartedWith?.TargetProcessId);
    }

    // A janela continua incluindo só o aplicativo escolhido, mesmo com o PID do WebView2 informado.
    [Fact]
    public async Task StartAsync_ForWindowTarget_IgnoresTheWebViewBrowserPid()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId, callAudioProcessId: 7777);

        await coordinator.StartAsync(MakeTarget(pid: 4242), SessionId, CancellationToken.None);

        Assert.Equal(ProcessLoopbackMode.IncludeTargetProcessTree, audio.StartedWith?.Mode);
        Assert.Equal(4242, audio.StartedWith?.TargetProcessId);
    }

    [Fact]
    public async Task StartAsync_NeverTargetsAnotherChatProcess()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);
        const int otherChatAppPid = 9999;
        const int gamePid = 1111;

        await coordinator.StartAsync(MakeTarget(pid: gamePid), SessionId, CancellationToken.None);

        Assert.Equal(gamePid, audio.StartedForProcessId);
        Assert.NotEqual(otherChatAppPid, audio.StartedForProcessId);
    }

    [Fact]
    public void LoopbackActivationParams_BuildsIncludeAndSafeSystemExclusionModes()
    {
        var parameters = LoopbackActivationParams.ForProcessTree(4242);
        Assert.Equal(ProcessLoopbackMode.IncludeTargetProcessTree, parameters.Mode);
        Assert.Equal(4242, parameters.TargetProcessId);
        var exclusion = LoopbackActivationParams.ExcludingProcessTree(123);
        Assert.Equal(ProcessLoopbackMode.ExcludeTargetProcessTree, exclusion.Mode);
        Assert.Equal(123, exclusion.TargetProcessId);
        Assert.Throws<ArgumentOutOfRangeException>(() => LoopbackActivationParams.ForProcessTree(0));
        Assert.Throws<ArgumentOutOfRangeException>(() => LoopbackActivationParams.ExcludingProcessTree(0));
    }

    [Fact]
    public async Task StartAsync_WhenAudioFails_KeepsVideoCapturingAndReportsNoAudio()
    {
        var audio = new FakeProcessLoopbackAudioEngine { StartThrows = true };
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);

        var result = await coordinator.StartAsync(MakeTarget(), SessionId, CancellationToken.None);

        Assert.True(result.Success);
        Assert.False(result.AudioAvailable);
        Assert.NotNull(result.Warning);
        Assert.True(coordinator.IsCapturing);
        Assert.True(video.IsCapturing);
        Assert.True(audio.Disposed);
    }

    [Fact]
    public async Task UnexpectedStop_EmitsOneIdleWithReason()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);
        var terminal = new List<CaptureStateSnapshot>();
        coordinator.StateChanged += (_, state) => { if (state.State == CaptureLifecycleState.Idle) terminal.Add(state); };
        await coordinator.StartAsync(MakeTarget(), SessionId, CancellationToken.None);

        video.SimulateStop(WindowCaptureStopReason.WindowClosed);
        await Task.Delay(50);

        var idle = Assert.Single(terminal);
        Assert.Contains("fechada", idle.Reason);
    }

    [Fact]
    public async Task StartAsync_WhileAlreadyCapturing_FailsWithoutStartingASecondSession()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);
        await coordinator.StartAsync(MakeTarget(pid: 111), SessionId, CancellationToken.None);

        var second = await coordinator.StartAsync(MakeTarget(pid: 222), SessionId, CancellationToken.None);

        Assert.False(second.Success);
        Assert.Equal("already-capturing", second.ErrorCode);
        Assert.Equal(111, audio.StartedForProcessId);
    }

    [Fact]
    public async Task StartAsync_FromAnotherWindowsSession_IsRejected()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);

        var result = await coordinator.StartAsync(MakeTarget(), requesterSessionId: SessionId + 1, CancellationToken.None);

        Assert.False(result.Success);
        Assert.Equal("session-mismatch", result.ErrorCode);
        Assert.Null(audio.StartedForProcessId);
    }

    [Fact]
    public async Task StopAsync_WithStaleGeneration_DoesNotTearDownANewerCapture()
    {
        var audio1 = new FakeProcessLoopbackAudioEngine();
        var video1 = new FakeWindowVideoCaptureEngine();
        var firstAudio = audio1;
        var callCount = 0;
        var engines = new IProcessLoopbackAudioEngine[] { audio1, new FakeProcessLoopbackAudioEngine() };
        var videoEngines = new IWindowVideoCaptureEngine[] { video1, new FakeWindowVideoCaptureEngine() };
        var coordinator = new NativeCaptureCoordinator(() => engines[callCount], () => videoEngines[callCount++], SessionId);

        await coordinator.StartAsync(MakeTarget(pid: 111), SessionId, CancellationToken.None);
        var staleGeneration = coordinator.CurrentGeneration;

        await coordinator.StopAsync(); // encerra a primeira captura de verdade
        await coordinator.StartAsync(MakeTarget(pid: 222), SessionId, CancellationToken.None); // uma nova sobe
        var currentGeneration = coordinator.CurrentGeneration;

        // Uma parada atrasada referente à primeira geração chega só agora.
        await coordinator.StopAsync(staleGeneration);

        Assert.True(coordinator.IsCapturing);
        Assert.Equal(currentGeneration, coordinator.CurrentGeneration);
    }

    [Fact]
    public async Task StartAsync_WhenVideoIsUnsupported_StopsAudioAndReportsError()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine { StartThrowsUnsupported = true };
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);
        var result = await coordinator.StartAsync(MakeTarget(), SessionId, CancellationToken.None);

        Assert.False(result.Success);
        Assert.Equal("unsupported", result.ErrorCode);
        Assert.True(audio.Disposed);
        Assert.False(coordinator.IsCapturing);
    }

    [Fact]
    public async Task StartAsync_WaitsForThePreviousCaptureToFullyTearDown_BeforeStartingANewOne()
    {
        // Regressão: IsCapturing vira false em StopAsync ANTES do
        // DisposeAsync() de verdade terminar (device/duplication DXGI real
        // levam um tempo pra soltar o monitor) — sem esperar isso, um
        // StartAsync encadeado rápido o bastante tentava duplicar o mesmo
        // monitor enquanto a sessão anterior ainda estava sendo desmontada,
        // e o driver recusava com E_INVALIDARG.
        var video1 = new FakeWindowVideoCaptureEngine { DisposeGate = new TaskCompletionSource<bool>() };
        var video2 = new FakeWindowVideoCaptureEngine();
        var callCount = 0;
        var videoEngines = new[] { video1, video2 };
        var coordinator = new NativeCaptureCoordinator(
            () => new FakeProcessLoopbackAudioEngine(), () => videoEngines[callCount++], SessionId);

        await coordinator.StartAsync(MakeTarget(handle: 111), SessionId, CancellationToken.None);
        var stopTask = coordinator.StopAsync(); // não terminou de desmontar — video1.DisposeAsync está preso no gate

        var startTask = coordinator.StartAsync(MakeTarget(handle: 222), SessionId, CancellationToken.None);
        await Task.Delay(20); // dá tempo de sobra pra um bug fazer StartAsync prosseguir cedo demais
        Assert.False(video1.Disposed);
        Assert.Null(video2.StartedForWindowHandle); // ainda não deveria ter começado a subir a nova captura

        video1.DisposeGate!.SetResult(true); // libera o desmonte real
        await stopTask;
        var result = await startTask;

        Assert.True(video1.Disposed);
        Assert.True(result.Success);
        Assert.Equal(222, video2.StartedForWindowHandle);
    }

    [Fact]
    public async Task ProcessExited_AutomaticallyStopsTheCapture()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);
        await coordinator.StartAsync(MakeTarget(), SessionId, CancellationToken.None);

        audio.SimulateProcessExit();
        await Task.Delay(50); // handler é fire-and-forget (void EventHandler -> Task)

        Assert.False(coordinator.IsCapturing);
    }

    [Fact]
    public async Task RateMeasured_IsForwardedOnlyForTheActiveCapture()
    {
        var audio = new FakeProcessLoopbackAudioEngine();
        var video = new FakeWindowVideoCaptureEngine();
        var coordinator = new NativeCaptureCoordinator(() => audio, () => video, SessionId);
        var rates = new List<CaptureRate>();
        coordinator.RateMeasured += (_, rate) => rates.Add(rate);

        await coordinator.StartAsync(MakeTarget(), SessionId, CancellationToken.None);
        video.SimulateRate(new CaptureRate(SourceFps: 12, PublishedFps: 12));
        await coordinator.StopAsync();
        video.SimulateRate(new CaptureRate(SourceFps: 60, PublishedFps: 60));

        Assert.Equal([new CaptureRate(12, 12)], rates);
    }
}

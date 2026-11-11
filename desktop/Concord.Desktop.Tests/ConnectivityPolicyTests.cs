using System.Net.Http;
using System.Net.Sockets;
using Concord.Desktop.Shell;
using Microsoft.Web.WebView2.Core;
using Xunit;

namespace Concord.Desktop.Tests;

public class ConnectivityPolicyTests
{
    [Theory]
    [InlineData(0, 2)]
    [InlineData(1, 4)]
    [InlineData(2, 8)]
    [InlineData(3, 16)]
    [InlineData(4, 30)]
    [InlineData(50, 30)]
    [InlineData(-1, 2)]
    public void RetryDelay_DoublesFromTwoSecondsAndCapsAtThirty(int failures, int seconds) =>
        Assert.Equal(TimeSpan.FromSeconds(seconds), ConnectivityPolicy.RetryDelay(failures));

    [Theory]
    [InlineData(200, ProbeResult.Reachable)]
    [InlineData(404, ProbeResult.Reachable)] // frontend antigo sem /__dispeak/config: a origem está no ar
    [InlineData(499, ProbeResult.Reachable)]
    [InlineData(500, ProbeResult.ServerError)]
    [InlineData(502, ProbeResult.ServerError)]
    [InlineData(503, ProbeResult.ServerError)]
    public void ClassifyProbe_AnyResponseBelow500MeansReachable(int status, ProbeResult expected) =>
        Assert.Equal(expected, ConnectivityPolicy.ClassifyProbe(status, null));

    [Fact]
    public void ClassifyProbe_DnsFailureIsNameNotResolved()
    {
        Assert.Equal(ProbeResult.NameNotResolved, ConnectivityPolicy.ClassifyProbe(null, new HttpRequestException(HttpRequestError.NameResolutionError)));
        Assert.Equal(ProbeResult.NameNotResolved, ConnectivityPolicy.ClassifyProbe(null, new HttpRequestException("x", new SocketException((int)SocketError.HostNotFound))));
    }

    [Fact]
    public void ClassifyProbe_RefusedOrUnknownIsUnreachable()
    {
        Assert.Equal(ProbeResult.Unreachable, ConnectivityPolicy.ClassifyProbe(null, new HttpRequestException(HttpRequestError.ConnectionError)));
        Assert.Equal(ProbeResult.Unreachable, ConnectivityPolicy.ClassifyProbe(null, new HttpRequestException("x", new SocketException((int)SocketError.ConnectionRefused))));
        Assert.Equal(ProbeResult.Unreachable, ConnectivityPolicy.ClassifyProbe(null, null));
    }

    [Theory]
    // a origem respondeu: online, mesmo com o Windows dizendo que não há internet (rede corporativa)
    [InlineData(ProbeResult.Reachable, true, false, ConnectivityState.Online)]
    [InlineData(ProbeResult.Reachable, true, null, ConnectivityState.Online)]
    [InlineData(ProbeResult.ServerError, true, true, ConnectivityState.ServerDown)]
    // sem adaptador: offline, diga o Windows o que disser
    [InlineData(ProbeResult.Unreachable, false, true, ConnectivityState.Offline)]
    [InlineData(ProbeResult.Unreachable, false, null, ConnectivityState.Offline)]
    // adaptador conectado mas sem internet (portal cativo, cabo sem rota)
    [InlineData(ProbeResult.Unreachable, true, false, ConnectivityState.Offline)]
    [InlineData(ProbeResult.NameNotResolved, true, false, ConnectivityState.Offline)]
    // internet ok e a origem não responde: servidor fora
    [InlineData(ProbeResult.Unreachable, true, true, ConnectivityState.ServerDown)]
    [InlineData(ProbeResult.NameNotResolved, true, true, ConnectivityState.ServerDown)]
    // Windows sem opinião: DNS falhando é sem internet; o resto, servidor
    [InlineData(ProbeResult.NameNotResolved, true, null, ConnectivityState.Offline)]
    [InlineData(ProbeResult.Unreachable, true, null, ConnectivityState.ServerDown)]
    public void Classify_DistinguishesOfflineFromServerDown(ProbeResult probe, bool networkAvailable, bool? windowsInternet, ConnectivityState expected) =>
        Assert.Equal(expected, ConnectivityPolicy.Classify(probe, networkAvailable, windowsInternet));

    [Theory]
    [InlineData(CoreWebView2WebErrorStatus.ConnectionAborted)]
    [InlineData(CoreWebView2WebErrorStatus.ConnectionReset)]
    [InlineData(CoreWebView2WebErrorStatus.Disconnected)]
    [InlineData(CoreWebView2WebErrorStatus.CannotConnect)]
    [InlineData(CoreWebView2WebErrorStatus.HostNameNotResolved)]
    [InlineData(CoreWebView2WebErrorStatus.Timeout)]
    [InlineData(CoreWebView2WebErrorStatus.ServerUnreachable)]
    public void NavigationFailure_NetworkErrorsShowOverlay(CoreWebView2WebErrorStatus status) =>
        Assert.True(ConnectivityPolicy.IsConnectivityFailure(false, status, 0));

    [Theory]
    // nosso próprio cancelamento (link externo bloqueado em OnNavigationStarting) nunca vira "sem conexão"
    [InlineData(CoreWebView2WebErrorStatus.OperationCanceled)]
    [InlineData(CoreWebView2WebErrorStatus.CertificateCommonNameIsIncorrect)]
    [InlineData(CoreWebView2WebErrorStatus.ValidAuthenticationCredentialsRequired)]
    [InlineData(CoreWebView2WebErrorStatus.Unknown)]
    public void NavigationFailure_NonNetworkErrorsAreIgnored(CoreWebView2WebErrorStatus status) =>
        Assert.False(ConnectivityPolicy.IsConnectivityFailure(false, status, 0));

    [Fact]
    public void NavigationFailure_SuccessIsIgnoredUnlessServerError()
    {
        Assert.False(ConnectivityPolicy.IsConnectivityFailure(true, CoreWebView2WebErrorStatus.Unknown, 200));
        Assert.False(ConnectivityPolicy.IsConnectivityFailure(true, CoreWebView2WebErrorStatus.Unknown, 404));
        Assert.True(ConnectivityPolicy.IsConnectivityFailure(true, CoreWebView2WebErrorStatus.Unknown, 502));
        Assert.True(ConnectivityPolicy.IsConnectivityFailure(false, CoreWebView2WebErrorStatus.Unknown, 503));
    }

    [Theory]
    [InlineData(0, false, 0)]
    [InlineData(1, false, 0)]
    [InlineData(2, true, 0)]
    [InlineData(3, true, 1)]
    [InlineData(6, true, 4)]
    public void NavigationRetryStart_BacksOffAfterRepeatedFailures(int failures, bool hold, int initial) =>
        Assert.Equal((hold, initial), ConnectivityPolicy.NavigationRetryStart(failures));

    [Fact]
    public void Copy_IsPortugueseAndDistinctPerState()
    {
        var offline = ConnectivityCopy.For(ConnectivityState.Offline);
        var server = ConnectivityCopy.For(ConnectivityState.ServerDown);
        Assert.Equal("Sem conexão com a internet", offline.Title);
        Assert.Equal("Verifique sua rede. Tentaremos de novo automaticamente.", offline.Hint);
        Assert.NotEqual(offline.Title, server.Title);
        Assert.Contains("servidor", server.Hint);
    }

    [Theory]
    [InlineData(8000, "Nova tentativa em 8 s")]
    [InlineData(7200, "Nova tentativa em 8 s")]
    [InlineData(100, "Nova tentativa em 1 s")]
    [InlineData(0, "Verificando a conexão…")]
    [InlineData(-500, "Verificando a conexão…")]
    public void Countdown_RoundsUpAndNeverShowsZero(int ms, string expected) =>
        Assert.Equal(expected, ConnectivityCopy.Countdown(TimeSpan.FromMilliseconds(ms)));
}

public class ConnectivityGateTests
{
    /// <summary>Espera controlada pelo teste: registra o intervalo pedido e só termina quando liberada ou cancelada.</summary>
    private sealed class ManualDelay
    {
        public List<TimeSpan> Requested { get; } = [];
        private TaskCompletionSource? _current;
        public Task Delay(TimeSpan delay, CancellationToken ct)
        {
            Requested.Add(delay);
            var tcs = _current = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            ct.Register(() => tcs.TrySetCanceled(ct));
            return tcs.Task;
        }
        public void Elapse() => _current?.TrySetResult();
    }

    private static Func<CancellationToken, Task<ConnectivityState>> Sequence(params ConnectivityState[] states)
    {
        var queue = new Queue<ConnectivityState>(states);
        return _ => Task.FromResult(queue.Count > 1 ? queue.Dequeue() : queue.Peek());
    }

    private static async Task Until(Func<bool> condition)
    {
        for (var i = 0; i < 200 && !condition(); i++) await Task.Delay(5);
        Assert.True(condition());
    }

    [Fact]
    public async Task OnlineAtFirstCheck_ReturnsWithoutWaiting()
    {
        var delay = new ManualDelay();
        var gate = new ConnectivityGate(Sequence(ConnectivityState.Online), delay.Delay);
        Assert.Equal(0, await gate.WaitForOnlineAsync());
        Assert.Empty(delay.Requested);
    }

    [Fact]
    public async Task Failures_ReportStateAndBackOff()
    {
        var delay = new ManualDelay();
        var seen = new List<(ConnectivityState, TimeSpan)>();
        var gate = new ConnectivityGate(Sequence(ConnectivityState.Offline, ConnectivityState.Offline, ConnectivityState.ServerDown, ConnectivityState.Online), delay.Delay);
        gate.Failed += (state, wait) => seen.Add((state, wait));
        var run = gate.WaitForOnlineAsync();
        for (var i = 1; i <= 3; i++) { await Until(() => delay.Requested.Count == i); delay.Elapse(); }
        Assert.Equal(3, await run);
        Assert.Equal([(ConnectivityState.Offline, TimeSpan.FromSeconds(2)), (ConnectivityState.Offline, TimeSpan.FromSeconds(4)), (ConnectivityState.ServerDown, TimeSpan.FromSeconds(8))], seen);
    }

    [Fact]
    public async Task RetryNow_CutsTheWaitAndKeepsBackoff()
    {
        var delay = new ManualDelay();
        var checks = 0;
        var gate = new ConnectivityGate(_ => Task.FromResult(++checks >= 3 ? ConnectivityState.Online : ConnectivityState.Offline), delay.Delay);
        var run = gate.WaitForOnlineAsync();
        await Until(() => delay.Requested.Count == 1);
        gate.RetryNow();
        await Until(() => delay.Requested.Count == 2);
        gate.RetryNow();
        Assert.Equal(2, await run);
        Assert.Equal([TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(4)], delay.Requested);
    }

    [Fact]
    public async Task NetworkChanged_RestartsBackoffFromTwoSeconds()
    {
        var delay = new ManualDelay();
        var checks = 0;
        var gate = new ConnectivityGate(_ => Task.FromResult(++checks >= 5 ? ConnectivityState.Online : ConnectivityState.Offline), delay.Delay);
        var run = gate.WaitForOnlineAsync();
        await Until(() => delay.Requested.Count == 1); delay.Elapse();
        await Until(() => delay.Requested.Count == 2); delay.Elapse();
        await Until(() => delay.Requested.Count == 3);
        gate.RetryNow(networkChanged: true);
        await Until(() => delay.Requested.Count == 4); delay.Elapse();
        Assert.Equal(4, await run);
        Assert.Equal([TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(4), TimeSpan.FromSeconds(8), TimeSpan.FromSeconds(2)], delay.Requested);
    }

    [Fact]
    public async Task RetryNowDuringCheck_SkipsTheNextWait()
    {
        var delay = new ManualDelay();
        var release = new TaskCompletionSource<ConnectivityState>(TaskCreationOptions.RunContinuationsAsynchronously);
        var checks = 0;
        var gate = new ConnectivityGate(_ => ++checks == 1 ? release.Task : Task.FromResult(ConnectivityState.Online), delay.Delay);
        var run = gate.WaitForOnlineAsync();
        await Until(() => checks == 1);
        gate.RetryNow(); // botão apertado enquanto a sonda ainda corre
        release.SetResult(ConnectivityState.Offline);
        Assert.Equal(1, await run);
        Assert.Empty(delay.Requested);
    }

    [Fact]
    public async Task InitialFailures_StartWithLongerDelay()
    {
        var delay = new ManualDelay();
        var gate = new ConnectivityGate(Sequence(ConnectivityState.ServerDown, ConnectivityState.Online), delay.Delay);
        var run = gate.WaitForOnlineAsync(initialFailures: 2);
        await Until(() => delay.Requested.Count == 1); delay.Elapse();
        Assert.Equal(1, await run);
        Assert.Equal([TimeSpan.FromSeconds(8)], delay.Requested);
    }

    [Fact]
    public async Task Cancellation_StopsWaiting()
    {
        var delay = new ManualDelay();
        using var cts = new CancellationTokenSource();
        var gate = new ConnectivityGate(Sequence(ConnectivityState.Offline), delay.Delay);
        var run = gate.WaitForOnlineAsync(cts.Token);
        await Until(() => delay.Requested.Count == 1);
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => run);
    }
}

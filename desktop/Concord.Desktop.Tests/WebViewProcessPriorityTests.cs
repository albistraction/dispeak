using System.Diagnostics;
using Concord.Desktop.WebViewHost;
using Microsoft.Web.WebView2.Core;
using Xunit;

namespace Concord.Desktop.Tests;

public class WebViewProcessPriorityTests
{
    [Theory]
    [InlineData(CoreWebView2ProcessKind.Renderer)]
    [InlineData(CoreWebView2ProcessKind.Gpu)]
    [InlineData(CoreWebView2ProcessKind.Browser)]
    [InlineData(CoreWebView2ProcessKind.Utility)] // rede (UDP da chamada, ping) e áudio
    public void CallProcesses_GoAboveNormalWhileProtected_AndBackAfter(CoreWebView2ProcessKind kind)
    {
        Assert.Equal(ProcessPriorityClass.AboveNormal, WebViewProcessPriority.For(kind, protect: true));
        Assert.Equal(ProcessPriorityClass.Normal, WebViewProcessPriority.For(kind, protect: false));
    }

    // Regressão: o ping da voz passava de 500 ms com o jogo pesado numa chamada SÓ de voz —
    // a proteção só existia durante a captura.
    [Theory]
    [InlineData(true, false, true)]
    [InlineData(false, true, true)]
    [InlineData(true, true, true)]
    [InlineData(false, false, false)]
    public void Protection_CoversTheWholeCall_NotOnlyCapture(bool inCall, bool capturing, bool expected) =>
        Assert.Equal(expected, WebViewProcessPriority.ShouldProtect(inCall, capturing));

    // Regressão: com a janela atrás do jogo em tela cheia, o Windows 11 aplicava EcoQoS
    // (núcleos de eficiência, clock baixo) aos processos da chamada.
    [Fact]
    public void Protected_OptsOutOfEcoQos_AndUnprotected_GivesTheDecisionBackToWindows()
    {
        var (control, state) = WebViewProcessPriority.PowerThrottlingFor(protect: true);
        Assert.Equal(0x1u, control & 0x1u); // PROCESS_POWER_THROTTLING_EXECUTION_SPEED controlado…
        Assert.Equal(0x4u, control & 0x4u); // …e a resolução de timer também
        Assert.Equal(0u, state);            // …com o throttling desligado
        Assert.Equal((0u, 0u), WebViewProcessPriority.PowerThrottlingFor(protect: false));
    }

    // Regressão: oclusão nativa / bandeja tornavam o renderer "em segundo plano" (prioridade baixa,
    // timers estrangulados) — e é nele que roda a rede do WebRTC.
    [Theory]
    [InlineData("--disable-renderer-backgrounding")]
    [InlineData("--disable-backgrounding-occluded-windows")]
    [InlineData("--disable-background-timer-throttling")]
    [InlineData("--enable-features=SharedArrayBuffer")]
    public void BrowserArguments_KeepTheCallRendererInForeground(string argument) =>
        Assert.Contains(argument, WebViewProcessPriority.BrowserArguments.Split(' '));

    [Theory]
    [InlineData(CoreWebView2ProcessKind.SandboxHelper)]
    [InlineData(CoreWebView2ProcessKind.PpapiPlugin)]
    public void OtherProcesses_AreLeftAlone(CoreWebView2ProcessKind kind) =>
        Assert.Null(WebViewProcessPriority.For(kind, protect: true));

    [Fact]
    public void OnlyTheWebViewGpuProcess_GetsGpuPriority()
    {
        Assert.True(WebViewProcessPriority.RaisesGpuPriority(CoreWebView2ProcessKind.Gpu));
        foreach (var kind in Enum.GetValues<CoreWebView2ProcessKind>().Where(k => k != CoreWebView2ProcessKind.Gpu))
            Assert.False(WebViewProcessPriority.RaisesGpuPriority(kind));
    }

    [Fact]
    public void NeverHigh_TheGameMustNotLoseFps()
    {
        foreach (var kind in Enum.GetValues<CoreWebView2ProcessKind>())
            Assert.NotEqual(ProcessPriorityClass.High, WebViewProcessPriority.For(kind, protect: true));
    }
}

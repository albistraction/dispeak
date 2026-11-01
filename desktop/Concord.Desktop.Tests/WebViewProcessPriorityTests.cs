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
    public void TransmissionProcesses_GoAboveNormalWhileCapturing_AndBackAfter(CoreWebView2ProcessKind kind)
    {
        Assert.Equal(ProcessPriorityClass.AboveNormal, WebViewProcessPriority.For(kind, capturing: true));
        Assert.Equal(ProcessPriorityClass.Normal, WebViewProcessPriority.For(kind, capturing: false));
    }

    [Theory]
    [InlineData(CoreWebView2ProcessKind.Browser)]
    [InlineData(CoreWebView2ProcessKind.Utility)]
    public void OtherProcesses_AreLeftAlone(CoreWebView2ProcessKind kind) =>
        Assert.Null(WebViewProcessPriority.For(kind, capturing: true));

    [Fact]
    public void NeverHigh_TheGameMustNotLoseFps()
    {
        foreach (var kind in Enum.GetValues<CoreWebView2ProcessKind>())
            Assert.NotEqual(ProcessPriorityClass.High, WebViewProcessPriority.For(kind, capturing: true));
    }
}

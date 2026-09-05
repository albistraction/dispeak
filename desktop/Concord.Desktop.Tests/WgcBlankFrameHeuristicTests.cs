using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class WgcBlankFrameHeuristicTests
{
    [Fact]
    public void IsLikelyBlankFrame_TrueForUniformColor()
    {
        var frame = new byte[400]; // 100 pixels BGRA todos zerados
        Assert.True(WgcWindowVideoCaptureEngine.IsLikelyBlankFrame(frame));
    }

    [Fact]
    public void IsLikelyBlankFrame_FalseWhenPixelsVary()
    {
        var frame = new byte[8] { 0, 0, 0, 255, 10, 20, 30, 255 };
        Assert.False(WgcWindowVideoCaptureEngine.IsLikelyBlankFrame(frame));
    }
}

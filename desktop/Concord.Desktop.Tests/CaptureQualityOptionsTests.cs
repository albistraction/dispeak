using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class CaptureQualityOptionsTests
{
    [Theory]
    [InlineData(15, 66)]
    [InlineData(30, 33)]
    [InlineData(60, 16)]
    public void FrameIntervalMs_MatchesTheChosenFrameRate(int fps, int expectedIntervalMs)
    {
        var options = new CaptureQualityOptions(1920, fps);
        Assert.Equal(expectedIntervalMs, options.FrameIntervalMs);
    }

    [Theory]
    [InlineData(15, 66666)]
    [InlineData(30, 33333)]
    [InlineData(60, 16666)]
    public void FrameIntervalMicros_PreservesSubMillisecondPacing(int fps, long expectedIntervalMicros)
    {
        var options = new CaptureQualityOptions(1920, fps);
        Assert.Equal(expectedIntervalMicros, options.FrameIntervalMicros);
    }

    [Fact]
    public void Clamp_KeepsValuesWithinSaneBounds()
    {
        var options = CaptureQualityOptions.Clamp(maxLongestDimension: 99999, targetFps: 999);
        Assert.Equal(3840, options.MaxLongestDimension);
        Assert.Equal(60, options.TargetFps);
    }
}

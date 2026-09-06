using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class WgcDownscaleTests
{
    [Theory]
    [InlineData(3840, 2160, 1920, 1920, 1080)]
    [InlineData(2560, 1440, 1920, 1920, 1080)]
    [InlineData(1920, 1080, 1920, 1920, 1080)]
    [InlineData(1600, 900, 1920, 1600, 900)]
    public void OutputDimensions_CapsWithoutUpscaling(int width, int height, int limit, int expectedWidth, int expectedHeight)
    {
        Assert.Equal((expectedWidth, expectedHeight), WgcWindowVideoCaptureEngine.OutputDimensions(width, height, limit));
    }

    [Fact]
    public void DownscaleIfNeeded_PassesThroughFramesAtOrBelow1080p()
    {
        var packed = new byte[1920 * 1080 * 4];
        var (width, height, result) = WgcWindowVideoCaptureEngine.DownscaleIfNeeded(1920, 1080, packed, 1920);
        Assert.Equal(1920, width);
        Assert.Equal(1080, height);
        Assert.Same(packed, result);
    }

    [Fact]
    public void DownscaleIfNeeded_CapsLongestDimensionTo1920()
    {
        var packed = new byte[3840 * 2160 * 4]; // captura 4K
        var (width, height, result) = WgcWindowVideoCaptureEngine.DownscaleIfNeeded(3840, 2160, packed, 1920);

        Assert.Equal(1920, width);
        Assert.Equal(1080, height); // mantém a proporção 16:9
        Assert.Equal(width * height * 4, result.Length);
    }

    [Fact]
    public void DownscaleIfNeeded_KeepsEvenDimensions_ForOddAspectRatios()
    {
        var packed = new byte[3841 * 1601 * 4];
        var (width, height, _) = WgcWindowVideoCaptureEngine.DownscaleIfNeeded(3841, 1601, packed, 1920);

        Assert.Equal(0, width % 2);
        Assert.Equal(0, height % 2);
    }

    [Fact]
    public void DownscaleIfNeeded_PreservesCornerPixelColor()
    {
        const int width = 3840, height = 2160;
        var packed = new byte[width * height * 4];
        // Pinta o pixel (0,0) de uma cor conhecida.
        packed[0] = 10; packed[1] = 20; packed[2] = 30; packed[3] = 255;

        var (_, _, result) = WgcWindowVideoCaptureEngine.DownscaleIfNeeded(width, height, packed, 1920);

        Assert.Equal(10, result[0]);
        Assert.Equal(20, result[1]);
        Assert.Equal(30, result[2]);
        Assert.Equal(255, result[3]);
    }
}

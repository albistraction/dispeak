using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class WgcCropTests
{
    [Fact]
    public void CropToRect_ExtractsRequestedSubRegion()
    {
        const int width = 4, height = 4;
        var packed = new byte[width * height * 4];
        // Marca cada pixel com sua coluna na cor B, pra checar o alinhamento do recorte.
        for (var y = 0; y < height; y++)
            for (var x = 0; x < width; x++)
                packed[(y * width + x) * 4] = (byte)x;

        var (cropWidth, cropHeight, result) = WgcWindowVideoCaptureEngine.CropToRect(width, height, packed, cropLeft: 1, cropTop: 1, cropWidth: 2, cropHeight: 2);

        Assert.Equal(2, cropWidth);
        Assert.Equal(2, cropHeight);
        Assert.Equal(1, result[0]); // pixel (1,1) original
        Assert.Equal(2, result[4]); // pixel (2,1) original
    }

    [Fact]
    public void CropToRect_ClampsRectThatExtendsPastSourceBounds()
    {
        const int width = 4, height = 4;
        var packed = new byte[width * height * 4];

        var (cropWidth, cropHeight, result) = WgcWindowVideoCaptureEngine.CropToRect(width, height, packed, cropLeft: 3, cropTop: 3, cropWidth: 10, cropHeight: 10);

        Assert.Equal(1, cropWidth);
        Assert.Equal(1, cropHeight);
        Assert.Equal(4, result.Length);
    }

    [Fact]
    public void CropToRect_ClampsNegativeOrigin()
    {
        const int width = 4, height = 4;
        var packed = new byte[width * height * 4];
        packed[0] = 42; // pixel (0,0)

        var (_, _, result) = WgcWindowVideoCaptureEngine.CropToRect(width, height, packed, cropLeft: -5, cropTop: -5, cropWidth: 2, cropHeight: 2);

        Assert.Equal(42, result[0]);
    }
}

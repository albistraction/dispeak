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

        // Clampado pra 1x1 na borda, depois empurrado 1px pra trás pra virar
        // 2x2 (dimensão par) sem sair dos limites do quadro de origem (4x4).
        Assert.Equal(2, cropWidth);
        Assert.Equal(2, cropHeight);
        Assert.Equal(16, result.Length);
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

    [Fact]
    public void CropToRect_RoundsOddDimensionsDownToEven()
    {
        // Retângulo de janela real (via DWM) pode ter largura/altura ímpar —
        // ao contrário do monitor inteiro. Subamostragem 4:2:0 exige par;
        // alguns decoders de hardware decodificam verde quando não é.
        const int width = 10, height = 10;
        var packed = new byte[width * height * 4];

        var (cropWidth, cropHeight, result) = WgcWindowVideoCaptureEngine.CropToRect(width, height, packed, cropLeft: 1, cropTop: 1, cropWidth: 7, cropHeight: 5);

        Assert.Equal(6, cropWidth);
        Assert.Equal(4, cropHeight);
        Assert.Equal(0, cropWidth % 2);
        Assert.Equal(0, cropHeight % 2);
        Assert.Equal(cropWidth * cropHeight * 4, result.Length);
    }

    [Fact]
    public void CropToRect_NeverReadsPastSourceBufferBounds_WhenClampedWidthIsOne()
    {
        // Regressão: crescer de 1 pra 2px empurrando só a LARGURA (sem mover a
        // origem) leria a coluna width/height, que não existe — precisa
        // empurrar cropLeft/cropTop 1px pra trás em vez disso.
        const int width = 4, height = 4;
        var packed = new byte[width * height * 4];

        var (cropWidth, cropHeight, _) = WgcWindowVideoCaptureEngine.CropToRect(width, height, packed, cropLeft: 3, cropTop: 3, cropWidth: 1, cropHeight: 1);

        Assert.True(cropWidth <= width);
        Assert.True(cropHeight <= height);
    }
}

using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class WgcCropTests
{
    [Fact]
    public void ClampAndEvenRect_PassesThroughAnAlreadyValidEvenRect()
    {
        var (left, top, width, height) = WgcWindowVideoCaptureEngine.ClampAndEvenRect(100, 100, left: 10, top: 10, width: 20, height: 20);

        Assert.Equal(10, left);
        Assert.Equal(10, top);
        Assert.Equal(20, width);
        Assert.Equal(20, height);
    }

    [Fact]
    public void ClampAndEvenRect_ClampsRectThatExtendsPastSourceBounds()
    {
        var (left, top, width, height) = WgcWindowVideoCaptureEngine.ClampAndEvenRect(4, 4, left: 3, top: 3, width: 10, height: 10);

        // Clampado pra 1x1 na borda, depois empurrado 1px pra trás pra virar
        // 2x2 (dimensão par) sem sair dos limites do quadro de origem (4x4).
        Assert.Equal(2, left);
        Assert.Equal(2, top);
        Assert.Equal(2, width);
        Assert.Equal(2, height);
    }

    [Fact]
    public void ClampAndEvenRect_ClampsNegativeOrigin()
    {
        var (left, top, _, _) = WgcWindowVideoCaptureEngine.ClampAndEvenRect(4, 4, left: -5, top: -5, width: 2, height: 2);

        Assert.Equal(0, left);
        Assert.Equal(0, top);
    }

    [Fact]
    public void ClampAndEvenRect_RoundsOddDimensionsDownToEven()
    {
        // Retângulo de janela real (via DWM) pode ter largura/altura ímpar —
        // ao contrário do monitor inteiro. Subamostragem 4:2:0 exige par;
        // alguns decoders de hardware decodificam verde quando não é.
        var (_, _, width, height) = WgcWindowVideoCaptureEngine.ClampAndEvenRect(10, 10, left: 1, top: 1, width: 7, height: 5);

        Assert.Equal(6, width);
        Assert.Equal(4, height);
        Assert.Equal(0, width % 2);
        Assert.Equal(0, height % 2);
    }

    [Fact]
    public void ClampAndEvenRect_NeverExtendsPastSourceBounds_WhenClampedWidthIsOne()
    {
        // Regressão: crescer de 1 pra 2px empurrando só a LARGURA (sem mover a
        // origem) resultaria numa caixa que extrapola o quadro de origem —
        // precisa empurrar left/top 1px pra trás em vez disso.
        var (left, top, width, height) = WgcWindowVideoCaptureEngine.ClampAndEvenRect(4, 4, left: 3, top: 3, width: 1, height: 1);

        Assert.True(left + width <= 4);
        Assert.True(top + height <= 4);
    }
}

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

    [Fact]
    public void IsLikelyBlankFrame_WithPitch_IgnoresRowPaddingGarbage()
    {
        // Quadro entregue direto da textura mapeada: linhas com pitch maior que
        // largura·4. O preenchimento tem lixo do driver e não pode mascarar um
        // quadro protegido (todo preto).
        const int width = 10, height = 10, stride = 64;
        var frame = new byte[stride * height];
        for (var row = 0; row < height; row++) frame.AsSpan(row * stride + width * 4, stride - width * 4).Fill(0x7F);
        Assert.True(WgcWindowVideoCaptureEngine.IsLikelyBlankFrame(frame, width, height, stride));
    }

    [Fact]
    public void IsLikelyBlankFrame_WithPitch_DetectsRealContent()
    {
        const int width = 10, height = 10, stride = 64;
        var frame = new byte[stride * height];
        frame[5 * stride + 3 * 4 + 1] = 200; // um pixel verde de verdade no meio
        Assert.False(WgcWindowVideoCaptureEngine.IsLikelyBlankFrame(frame, width, height, stride));
    }
}

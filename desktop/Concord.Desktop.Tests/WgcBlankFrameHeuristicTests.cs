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
    public void IsLikelyBlankLuma_TrueForSolidBlackNv12_IgnoringUvAndPadding()
    {
        // Quadro protegido convertido na GPU: Y todo 16 (preto de faixa limitada).
        // O plano UV (128) e o preenchimento do pitch não podem contar como conteúdo.
        const int width = 10, height = 10, stride = 16;
        var frame = new byte[stride * height * 3 / 2];
        frame.AsSpan(0, stride * height).Fill(16);
        for (var row = 0; row < height; row++) frame.AsSpan(row * stride + width, stride - width).Fill(0x7F);
        frame.AsSpan(stride * height).Fill(128);
        Assert.True(WgcWindowVideoCaptureEngine.IsLikelyBlankLuma(frame, width, height, stride));
    }

    [Fact]
    public void IsLikelyBlankLuma_DetectsRealContent()
    {
        const int width = 10, height = 10, stride = 16;
        var frame = new byte[stride * height * 3 / 2];
        frame.AsSpan(0, stride * height).Fill(16);
        frame[5 * stride + 3] = 200;
        Assert.False(WgcWindowVideoCaptureEngine.IsLikelyBlankLuma(frame, width, height, stride));
    }

    [Fact]
    public void IsLikelyBlankFrame_WithPitch_DetectsRealContent()
    {
        const int width = 10, height = 10, stride = 64;
        var frame = new byte[stride * height];
        frame[5 * stride + 3 * 4 + 1] = 200; // um pixel verde de verdade no meio
        Assert.False(WgcWindowVideoCaptureEngine.IsLikelyBlankFrame(frame, width, height, stride));
    }

    // Regressão: cena escura/pausa no preto do VLC em tela cheia dava ~0,5 s de quadro sólido e derrubava a
    // transmissão como "conteúdo protegido". Só a exclusão de captura pedida pela janela confirma proteção.
    [Theory]
    [InlineData(0x1u, true)]   // WDA_MONITOR
    [InlineData(0x11u, true)]  // WDA_EXCLUDEFROMCAPTURE
    [InlineData(0x0u, false)]  // WDA_NONE: janela comum (VLC) mostrando preto
    [InlineData(null, false)]  // tela inteira / afinidade desconhecida
    public void ProtectedOnlyWhenWindowExcludesCapture(uint? affinity, bool expected)
    {
        Assert.Equal(expected, WgcWindowVideoCaptureEngine.IsCaptureExcludedAffinity(affinity));
    }
}

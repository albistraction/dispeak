using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

/// <summary>Recorte do DIB do PrintWindow (fallback GDI da captura de janela).</summary>
public class WgcGdiCaptureRectTests
{
    [Fact]
    public void CropsTheInvisibleResizeBorderUsingTheDwmFrameBounds()
    {
        // GetWindowRect inclui ~7 px de borda invisível dos lados e embaixo (Windows 10/11).
        var crop = WgcWindowVideoCaptureEngine.GdiCaptureRect(100, 100, 914, 707, (107, 100, 907, 700));

        Assert.Equal((7, 0, 800, 600), crop);
    }

    [Fact]
    public void WithoutDwmBounds_UsesTheWholeWindowWithEvenSides()
    {
        Assert.Equal((0, 0, 800, 600), WgcWindowVideoCaptureEngine.GdiCaptureRect(0, 0, 801, 601, null));
    }

    [Fact]
    public void BoundsOutsideTheWindow_AreClampedIntoTheBitmap()
    {
        var crop = WgcWindowVideoCaptureEngine.GdiCaptureRect(0, 0, 400, 300, (-10, -10, 500, 400));

        Assert.Equal((0, 0, 400, 300), crop);
    }

    [Fact]
    public void DegenerateBounds_FallBackToTheWholeWindow()
    {
        Assert.Equal((0, 0, 400, 300), WgcWindowVideoCaptureEngine.GdiCaptureRect(0, 0, 400, 300, (50, 50, 50, 50)));
    }

    [Fact]
    public void TinyWindow_IsSkipped()
    {
        Assert.Null(WgcWindowVideoCaptureEngine.GdiCaptureRect(0, 0, 1, 300, null));
    }
}

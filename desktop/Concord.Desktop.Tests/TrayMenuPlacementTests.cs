using Concord.Desktop.Shell;
using Xunit;

namespace Concord.Desktop.Tests;

public class TrayMenuPlacementTests
{
    private static readonly TrayMenuPlacement.Box WorkArea = new(0, 0, 1920, 1040);

    [Fact]
    public void Compute_TaskbarAtBottom_OpensAboveAndLeftOfCursor()
    {
        var (left, top) = TrayMenuPlacement.Compute(1800, 1060, 250, 160, WorkArea);

        Assert.Equal(1550, left);
        Assert.Equal(880, top);
    }

    [Fact]
    public void Compute_TaskbarAtTop_OpensBelowCursor()
    {
        var area = new TrayMenuPlacement.Box(0, 48, 1920, 1032);

        var (_, top) = TrayMenuPlacement.Compute(1800, 20, 250, 160, area);

        Assert.Equal(48, top);
    }

    [Fact]
    public void Compute_CursorNearLeftEdge_OpensToTheRight()
    {
        var (left, _) = TrayMenuPlacement.Compute(100, 1060, 250, 160, WorkArea);

        Assert.Equal(100, left);
    }

    [Fact]
    public void Compute_SecondaryMonitorWithNegativeOrigin_StaysInsideItsWorkArea()
    {
        var area = new TrayMenuPlacement.Box(-1920, 0, 1920, 1040);

        var (left, top) = TrayMenuPlacement.Compute(-10, 1070, 250, 160, area);

        Assert.Equal(-260, left);
        Assert.Equal(880, top);
    }
}

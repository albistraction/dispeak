using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class WgcDirtyRegionGateTests
{
    [Fact]
    public void WithoutDirtyRegionInfo_EveryFrameGoesOn()
    {
        var gate = new WgcDirtyRegionGate();
        for (var i = 0; i < 3; i++)
        {
            Assert.True(gate.ShouldConsider(null));
            gate.Published();
        }
    }

    [Fact]
    public void FirstFrame_GoesOnEvenWithoutDirtyRegions()
    {
        Assert.True(new WgcDirtyRegionGate().ShouldConsider(0));
    }

    [Fact]
    public void UnchangedFrameAfterPublishing_IsDropped()
    {
        var gate = new WgcDirtyRegionGate();
        Assert.True(gate.ShouldConsider(2));
        gate.Published();

        Assert.False(gate.ShouldConsider(0));
        Assert.True(gate.ShouldConsider(1));
    }

    [Fact]
    public void ChangeRefusedByThePacer_IsPublishedOnTheNextFrameEvenIfClean()
    {
        // As regiões sujas são relativas ao quadro anterior do WGC: se o pacer recusou o
        // quadro com a mudança, o próximo "limpo" ainda é diferente do último publicado.
        var gate = new WgcDirtyRegionGate();
        Assert.True(gate.ShouldConsider(1));
        gate.Published();

        Assert.True(gate.ShouldConsider(3)); // pacer recusa: sem Published()
        Assert.True(gate.ShouldConsider(0));
        gate.Published();
        Assert.False(gate.ShouldConsider(0));
    }

    [Fact]
    public void Reset_ForcesTheNextFrameThrough()
    {
        var gate = new WgcDirtyRegionGate();
        gate.ShouldConsider(1);
        gate.Published();

        gate.Reset();

        Assert.True(gate.ShouldConsider(0));
    }
}

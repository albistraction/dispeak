using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class FramePacerTests
{
    private const long Sixty = 1_000_000 / 60;

    /// <summary>Publica uma fonte de <paramref name="sourceHz"/> por <paramref name="seconds"/> e devolve os fps publicados.</summary>
    private static double PublishedFps(double sourceHz, long intervalMicros, double seconds = 5, double jitterMicros = 0)
    {
        var pacer = new FramePacer(intervalMicros);
        var random = new Random(42);
        var published = 0;
        var frames = (int)(sourceHz * seconds);
        for (var i = 0; i < frames; i++)
        {
            var t = (long)(i * 1_000_000 / sourceHz + (jitterMicros == 0 ? 0 : (random.NextDouble() - 0.5) * 2 * jitterMicros));
            if (pacer.ShouldPublish(t)) published++;
        }
        return published / seconds;
    }

    [Fact]
    public void GameAbove60Hz_Publishes60_NotHalfTheSource()
    {
        // Regressão medida no trace da 1.0.5: CS2 a 94 Hz publicava ~47 fps com 60 pedidos.
        Assert.InRange(PublishedFps(94, Sixty), 58, 61);
        Assert.InRange(PublishedFps(144, Sixty), 58, 61);
        Assert.InRange(PublishedFps(240, Sixty), 58, 61);
    }

    [Fact]
    public void Source60HzWithPresentJitter_LosesNoFrames()
    {
        Assert.InRange(PublishedFps(60, Sixty, jitterMicros: 1500), 59, 61);
    }

    [Fact]
    public void SourceSlowerThanTarget_PublishesEverything()
    {
        Assert.Equal(45, PublishedFps(45, Sixty), 0);
    }

    [Fact]
    public void ThirtyFpsRequested_CapsAt30()
    {
        Assert.InRange(PublishedFps(94, 1_000_000 / 30), 29, 31);
    }

    [Fact]
    public void AfterTheScreenStopsChanging_NoBurstToCatchUp()
    {
        var pacer = new FramePacer(Sixty);
        Assert.True(pacer.ShouldPublish(0));
        Assert.True(pacer.ShouldPublish(2_000_000)); // 2 s sem quadro novo
        Assert.False(pacer.ShouldPublish(2_000_000 + 2_000)); // 2 ms depois: não é rajada
        Assert.True(pacer.ShouldPublish(2_000_000 + Sixty));
    }
}

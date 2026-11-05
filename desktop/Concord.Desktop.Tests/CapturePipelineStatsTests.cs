using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class CapturePipelineStatsTests
{
    private const long TicksPerSecond = 1_000_000;

    [Fact]
    public void TryCloseWindow_SummarizesOneSecondAndResets()
    {
        var stats = new CapturePipelineStats(TicksPerSecond);
        Assert.Null(stats.TryCloseWindow(0)); // abre a janela
        stats.FrameAcquired();
        stats.FrameAcquired();
        stats.FrameSkippedByFps();
        stats.FramePublished(gpuTicks: 4_000, publishTicks: 1_000);
        stats.FramePublished(gpuTicks: 8_000, publishTicks: 3_000);
        stats.BlockedOnFullRing(12_000);
        Assert.Null(stats.TryCloseWindow(500_000));

        var summary = stats.TryCloseWindow(1_000_000);

        Assert.NotNull(summary);
        Assert.Contains("2.0 quadros/s publicados (2 da fonte, 1 acima do fps pedido)", summary);
        Assert.Contains("gpu média 6.0 ms / máx 8.0 ms", summary);
        Assert.Contains("publicar média 2.0 ms / máx 3.0 ms", summary);
        Assert.Contains("anel cheio 1x (bloqueado média 12.0 ms / máx 12.0 ms)", summary);

        var next = stats.TryCloseWindow(2_000_000);
        Assert.Contains("0.0 quadros/s publicados (0 da fonte", next);
        Assert.Contains("anel cheio 0x", next);
    }

    [Fact]
    public void TryCloseWindow_ReportsSourceAndPublishedRateSeparately()
    {
        // Fonte entregou 4 quadros em 2 s, só 1 saiu: a diferença é o que a página usa
        // para não confundir "jogo parado" com "captura não deu conta".
        var stats = new CapturePipelineStats(TicksPerSecond);
        Assert.Null(stats.TryCloseWindow(0, out _));
        for (var i = 0; i < 4; i++) stats.FrameAcquired();
        stats.FramePublished(gpuTicks: 1_000, publishTicks: 1_000);

        Assert.NotNull(stats.TryCloseWindow(2 * TicksPerSecond, out var rate));
        Assert.Equal(new CaptureRate(SourceFps: 2, PublishedFps: 0.5), rate);
    }

    [Fact]
    public void PresentTimeNotAdvancing_IsCountedPerWindow()
    {
        var stats = new CapturePipelineStats(TicksPerSecond);
        Assert.Null(stats.TryCloseWindow(0));
        stats.PresentTimeNotAdvancing();
        stats.PresentTimeNotAdvancing();
        Assert.Contains("horário de apresentação parado 2x", stats.TryCloseWindow(TicksPerSecond));
        Assert.Contains("horário de apresentação parado 0x", stats.TryCloseWindow(2 * TicksPerSecond));
    }
}

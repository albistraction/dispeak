using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class StagingRingTests
{
    private static StagedFrame Frame(long timestamp) => new(1920, 1080, timestamp, timestamp);

    [Fact]
    public void Commit_UsesSlotsRoundRobinAndReportsFull()
    {
        var ring = new StagingRing(3);
        Assert.Equal(0, ring.Commit(Frame(1)));
        Assert.Equal(1, ring.Commit(Frame(2)));
        Assert.Equal(2, ring.Commit(Frame(3)));
        Assert.True(ring.IsFull);
        Assert.Throws<InvalidOperationException>(() => ring.NextWriteSlot);

        ring.CompleteOldest();
        Assert.False(ring.IsFull);
        Assert.Equal(0, ring.NextWriteSlot); // o slot liberado é o próximo a receber cópia
    }

    [Fact]
    public void Drain_ReadsOldestFirstAndStopsAtFirstFrameTheGpuHasNotFinished()
    {
        // Regressão do engasgo com jogo pesado: a leitura nunca espera a GPU;
        // um slot ainda em uso só fica para a próxima volta do loop.
        var ring = new StagingRing(3);
        ring.Commit(Frame(10));
        ring.Commit(Frame(20));
        ring.Commit(Frame(30));
        var gpuFinished = new HashSet<long> { 10, 20 };
        var read = new List<long>();

        var count = ring.Drain((_, frame) =>
        {
            if (!gpuFinished.Contains(frame.TimestampMicros)) return false;
            read.Add(frame.TimestampMicros);
            return true;
        });

        Assert.Equal(2, count);
        Assert.Equal([10L, 20L], read);
        Assert.Equal(1, ring.PendingCount);
        Assert.True(ring.TryPeekOldest(out var slot, out var oldest));
        Assert.Equal(2, slot);
        Assert.Equal(30, oldest.TimestampMicros);
    }

    [Fact]
    public void Drain_NeverReadsANewerFrameBeforeAnOlderOne()
    {
        var ring = new StagingRing(3);
        ring.Commit(Frame(1));
        ring.Commit(Frame(2));
        var asked = new List<long>();
        ring.Drain((_, frame) => { asked.Add(frame.TimestampMicros); return false; });
        Assert.Equal([1L], asked);
        Assert.Equal(2, ring.PendingCount);
    }

    [Fact]
    public void Wraparound_KeepsFifoOrderAcrossManyFrames()
    {
        var ring = new StagingRing(3);
        var delivered = new List<long>();
        for (var timestamp = 1L; timestamp <= 10; timestamp++)
        {
            if (ring.IsFull) { ring.TryPeekOldest(out _, out var oldest); delivered.Add(oldest.TimestampMicros); ring.CompleteOldest(); }
            ring.Commit(Frame(timestamp));
        }
        ring.Drain((_, frame) => { delivered.Add(frame.TimestampMicros); return true; });
        Assert.Equal(Enumerable.Range(1, 10).Select(value => (long)value), delivered);
    }

    [Fact]
    public void RequiresAtLeastTwoSlots()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new StagingRing(1));
    }
}

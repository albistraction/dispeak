using Concord.Desktop.Encoding;
using Xunit;

namespace Concord.Desktop.Tests;

public class EncoderInputPoolTests
{
    [Fact]
    public void TryAcquire_HandsOutEachSlotOnceThenRefuses()
    {
        var pool = new EncoderInputPool(3);

        Assert.Equal([0, 1, 2], new[] { pool.TryAcquire(10), pool.TryAcquire(20), pool.TryAcquire(30) });
        Assert.Equal(-1, pool.TryAcquire(40)); // cheio: descarta, nunca reescreve uma textura que o encoder lê
        Assert.Equal(3, pool.InFlightCount);
    }

    [Fact]
    public void ReleaseUpTo_FreesThatFrameAndEveryEarlierOne()
    {
        var pool = new EncoderInputPool(3);
        pool.TryAcquire(10);
        pool.TryAcquire(20);
        pool.TryAcquire(30);

        pool.ReleaseUpTo(20); // o encoder pode ter pulado o 10 no controle de taxa

        Assert.Equal(1, pool.InFlightCount);
        Assert.Equal(0, pool.TryAcquire(40));
        Assert.Equal(1, pool.TryAcquire(50));
        Assert.Equal(-1, pool.TryAcquire(60));
    }

    [Fact]
    public void Release_ReturnsASlotThatNeverReachedTheEncoder()
    {
        var pool = new EncoderInputPool(2);
        var slot = pool.TryAcquire(10);
        pool.TryAcquire(20);

        pool.Release(slot);
        pool.Release(-1); // inválido: ignora

        Assert.Equal(slot, pool.TryAcquire(30));
    }

    [Fact]
    public void Clear_FreesEverything()
    {
        var pool = new EncoderInputPool(2);
        pool.TryAcquire(1);
        pool.TryAcquire(2);

        pool.Clear();

        Assert.Equal(0, pool.InFlightCount);
    }

    [Fact]
    public void Constructor_RejectsEmptyPool()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new EncoderInputPool(0));
    }
}

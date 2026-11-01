using System.Windows;
using Concord.Desktop.Shell;
using Xunit;

namespace Concord.Desktop.Tests;

public class WindowGeometryTests
{
    [Fact]
    public void Overhang_MaximizedBorderlessWindow_ReturnsTheBorderOnEverySide()
    {
        // Forma real de uma janela WindowChrome maximizada a 100%: 8 px para fora da
        // área de trabalho em cada lado; a barra de tarefas (40 px) fica abaixo da área.
        var workArea = new PixelRect(0, 0, 1920, 1040);
        var window = new PixelRect(-8, -8, 1928, 1048);

        Assert.Equal(new Thickness(8, 8, 8, 8), WindowGeometry.Overhang(window, workArea));
    }

    [Fact]
    public void Overhang_WindowInsideTheArea_IsZero()
    {
        Assert.Equal(new Thickness(0), WindowGeometry.Overhang(new PixelRect(100, 100, 900, 700), new PixelRect(0, 0, 1920, 1040)));
    }

    [Fact]
    public void Overhang_SecondMonitorWithNegativeCoordinates_IsRelativeToThatMonitor()
    {
        var workArea = new PixelRect(-2560, 0, 0, 1400);
        var window = new PixelRect(-2571, -11, 11, 1411);

        Assert.Equal(new Thickness(11, 11, 11, 11), WindowGeometry.Overhang(window, workArea));
    }

    [Fact]
    public void ToDips_ScalesPixelsByTheMonitorDpi()
    {
        Assert.Equal(new Thickness(8, 8, 8, 8), WindowGeometry.ToDips(new Thickness(12, 12, 12, 12), 1.5, 1.5));
    }
}

public class SingleInstanceTests
{
    // Nome único por teste: o mutex é do sistema, e um nome fixo colidiria com o app instalado.
    private static string UniqueName() => $"ConcordDesktopTest-{Guid.NewGuid():N}";

    [Fact]
    public void SecondAcquire_FromAnotherThread_IsNotPrimary()
    {
        var name = UniqueName();
        using var first = SingleInstance.Acquire(TimeSpan.Zero, name);
        var secondIsPrimary = RunOnOtherThread(() => { using var second = SingleInstance.Acquire(TimeSpan.Zero, name); return second.IsPrimary; });

        Assert.True(first.IsPrimary);
        Assert.False(secondIsPrimary);
    }

    [Fact]
    public void AfterThePrimaryExits_ANewInstanceBecomesPrimary()
    {
        var name = UniqueName();
        SingleInstance.Acquire(TimeSpan.Zero, name).Dispose();

        var isPrimary = RunOnOtherThread(() => { using var next = SingleInstance.Acquire(TimeSpan.Zero, name); return next.IsPrimary; });

        Assert.True(isPrimary);
    }

    [Fact]
    public void SignalFromSecondInstance_WakesThePrimary()
    {
        var name = UniqueName();
        using var primary = SingleInstance.Acquire(TimeSpan.Zero, name);
        using var activated = new ManualResetEventSlim();
        primary.ListenForActivation(activated.Set);

        RunOnOtherThread(() => { using var second = SingleInstance.Acquire(TimeSpan.Zero, name); second.SignalPrimary(); return true; });

        Assert.True(activated.Wait(TimeSpan.FromSeconds(5)));
    }

    // Mutex é reentrante na mesma thread: a "segunda instância" precisa de outra thread.
    private static T RunOnOtherThread<T>(Func<T> action)
    {
        T result = default!;
        var thread = new Thread(() => result = action());
        thread.Start();
        thread.Join();
        return result;
    }
}

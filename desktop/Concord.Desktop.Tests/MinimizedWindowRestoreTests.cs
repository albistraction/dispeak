using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

// Regressão (2026-11-10): escolher uma janela minimizada no app desktop recusava a transmissão com
// "A janela está minimizada. Restaure-a antes de capturar."; agora ela é restaurada e a captura segue.
public class MinimizedWindowRestoreTests
{
    private static Task NoDelay(TimeSpan _, CancellationToken __) => Task.CompletedTask;

    [Fact]
    public async Task JanelaVisivelNaoEMexida()
    {
        var restores = 0;
        var ok = await MinimizedWindowRestore.EnsureRestoredAsync(() => false, () => restores++, NoDelay, MinimizedWindowRestore.DefaultTimeout, CancellationToken.None);
        Assert.True(ok);
        Assert.Equal(0, restores);
    }

    [Fact]
    public async Task JanelaMinimizadaERestauradaUmaVezEACapturaSegue()
    {
        var minimized = true;
        var restores = 0;
        var checks = 0;
        // O Windows leva alguns ciclos para tirar a janela do estado minimizado.
        bool IsMinimized() { checks++; return minimized && checks < 4; }
        var ok = await MinimizedWindowRestore.EnsureRestoredAsync(IsMinimized, () => restores++, NoDelay, MinimizedWindowRestore.DefaultTimeout, CancellationToken.None);
        Assert.True(ok);
        Assert.Equal(1, restores);
    }

    [Fact]
    public async Task JanelaQueContinuaMinimizadaDesisteNoPrazo()
    {
        var restores = 0;
        var delays = 0;
        Task CountDelay(TimeSpan _, CancellationToken __) { delays++; return Task.CompletedTask; }
        var ok = await MinimizedWindowRestore.EnsureRestoredAsync(() => true, () => restores++, CountDelay, TimeSpan.FromMilliseconds(200), CancellationToken.None);
        Assert.False(ok);
        Assert.Equal(1, restores);
        Assert.Equal(4, delays);
    }

    [Fact]
    public async Task CancelamentoInterrompeAEspera()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            MinimizedWindowRestore.EnsureRestoredAsync(() => true, () => { }, Task.Delay, MinimizedWindowRestore.DefaultTimeout, cts.Token));
    }
}

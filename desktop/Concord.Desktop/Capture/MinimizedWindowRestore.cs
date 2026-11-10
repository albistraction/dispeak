namespace Concord.Desktop.Capture;

/// <summary>
/// Janela escolhida para transmitir que está minimizada: o Windows não entrega quadro dela, então
/// antes recusávamos com "A janela está minimizada. Restaure-a antes de capturar." Quem escolheu a
/// janela quer transmiti-la; agora ela é restaurada (como estava antes de minimizar) e a captura segue assim que
/// o Windows a mostra. Só desiste (StillMinimizedMessage) se ela continuar minimizada.
/// Os delegates existem para o teste (Concord.Desktop.Tests/MinimizedWindowRestoreTests.cs).
/// </summary>
public static class MinimizedWindowRestore
{
    public static readonly TimeSpan DefaultTimeout = TimeSpan.FromMilliseconds(1500);
    public static readonly TimeSpan PollInterval = TimeSpan.FromMilliseconds(50);
    public const string StillMinimizedMessage = "A janela está minimizada e não pôde ser restaurada. Restaure-a e tente de novo.";

    /// <summary>Verdadeiro quando a janela está (ou ficou) visível; falso se continuou minimizada até o prazo.</summary>
    public static async Task<bool> EnsureRestoredAsync(Func<bool> isMinimized, Action restore, Func<TimeSpan, CancellationToken, Task> delay, TimeSpan timeout, CancellationToken cancellationToken)
    {
        if (!isMinimized()) return true;
        restore();
        var waited = TimeSpan.Zero;
        while (isMinimized())
        {
            if (waited >= timeout) return false;
            await delay(PollInterval, cancellationToken).ConfigureAwait(false);
            waited += PollInterval;
        }
        return true;
    }
}

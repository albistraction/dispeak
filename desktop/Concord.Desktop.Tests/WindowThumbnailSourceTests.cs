using Concord.Desktop.Capture;
using Xunit;
using Source = Concord.Desktop.Capture.ProcessEnumerator.WindowThumbnailSource;

namespace Concord.Desktop.Tests;

/// <summary>Regressão: com dois monitores, abrir o seletor de transmissão minimizava o jogo em
/// tela cheia no outro monitor — a miniatura vinha de PrintWindow, que tira o jogo da tela cheia
/// — e a listagem repetida no início da captura o minimizava de novo.</summary>
public sealed class WindowThumbnailSourceTests
{
    private static readonly (int, int, int, int) SecondMonitor = (1920, 0, 4480, 1440);

    [Fact]
    public void FullscreenWindow_ComesFromTheScreenCopy_NeverFromPrintWindow() =>
        Assert.Equal(Source.Screen, ProcessEnumerator.ChooseWindowThumbnail(minimized: false, coversMonitor: true));

    [Fact]
    public void MinimizedWindow_GetsNoThumbnail_AndIsNotTouched() =>
        Assert.Equal(Source.None, ProcessEnumerator.ChooseWindowThumbnail(minimized: true, coversMonitor: false));

    [Fact]
    public void OrdinaryWindow_KeepsPrintWindow() =>
        Assert.Equal(Source.PrintWindow, ProcessEnumerator.ChooseWindowThumbnail(minimized: false, coversMonitor: false));

    [Theory]
    [InlineData(1920, 0, 4480, 1440, true)]   // tela cheia exata no segundo monitor
    [InlineData(1912, -8, 4488, 1448, true)]  // maximizada sem borda que transborda o monitor
    [InlineData(1920, 0, 4480, 1400, false)]  // janela que deixa a barra de tarefas à mostra
    [InlineData(0, 0, 1920, 1080, false)]     // janela no outro monitor
    public void CoversMonitor_OnlyWhenTheWindowFillsIt(int left, int top, int right, int bottom, bool expected) =>
        Assert.Equal(expected, ProcessEnumerator.CoversMonitor((left, top, right, bottom), SecondMonitor));
}

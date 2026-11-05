using System.Windows;
using Xunit;

namespace Concord.Desktop.Tests;

/// <summary>
/// Crash real (v1.0.15): janela maximizada, fechada para a bandeja e reaberta pelo ícone.
/// Na partida ela é mostrada com <c>ShowActivated = false</c> (camuflada atrás da tela de
/// início) e o WPF recusa <c>Show()</c> de janela maximizada sem ativar.
/// </summary>
public class ShowFromTrayTests
{
    private static void RunSta(Action action)
    {
        Exception? failure = null;
        var thread = new Thread(() =>
        {
            try { action(); }
            catch (Exception ex) { failure = ex; }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        if (failure is not null) throw new Xunit.Sdk.XunitException(failure.ToString());
    }

    private static Window HiddenMaximizedWindowShownWithoutActivation()
    {
        var window = new Window { ShowActivated = false, ShowInTaskbar = false, Left = -32000, Top = -32000, Width = 10, Height = 10 };
        window.Show();
        window.WindowState = WindowState.Maximized;
        window.Hide();
        return window;
    }

    [Fact]
    public void PlainShow_ThrowsOnMaximizedWindowShownWithoutActivation()
    {
        RunSta(() =>
        {
            var window = HiddenMaximizedWindowShownWithoutActivation();
            try { Assert.Throws<InvalidOperationException>(window.Show); }
            finally { window.Close(); }
        });
    }

    [Fact]
    public void ShowFromTray_ReopensMaximizedWindowFromTray()
    {
        RunSta(() =>
        {
            var window = HiddenMaximizedWindowShownWithoutActivation();
            try
            {
                MainWindow.ShowFromTray(window);
                Assert.True(window.IsVisible);
                Assert.Equal(WindowState.Maximized, window.WindowState);
            }
            finally { window.Close(); }
        });
    }
}

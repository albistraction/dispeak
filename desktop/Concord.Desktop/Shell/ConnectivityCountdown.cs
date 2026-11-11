using System.Windows.Controls;
using System.Windows.Threading;

namespace Concord.Desktop.Shell;

/// <summary>"Nova tentativa em N s" de uma tela de falta de conexão, atualizado a cada segundo
/// até a próxima tentativa automática do <see cref="ConnectivityGate"/>.</summary>
internal sealed class ConnectivityCountdown
{
    private readonly TextBlock _text;
    private readonly DispatcherTimer _timer;
    private DateTime _due;

    public ConnectivityCountdown(TextBlock text, Dispatcher dispatcher)
    {
        _text = text;
        _timer = new DispatcherTimer(DispatcherPriority.Normal, dispatcher) { Interval = TimeSpan.FromMilliseconds(250) };
        _timer.Tick += (_, _) => Render();
    }

    public void Start(TimeSpan remaining)
    {
        _due = DateTime.UtcNow + remaining;
        Render();
        _timer.Start();
    }

    public void Stop() => _timer.Stop();

    private void Render()
    {
        var remaining = _due - DateTime.UtcNow;
        _text.Text = ConnectivityCopy.Countdown(remaining);
        if (remaining <= TimeSpan.Zero) _timer.Stop();
    }
}

using System.Windows;
using Application = System.Windows.Application;

namespace Concord.Desktop.Shell;

/// <summary>
/// Ícone na bandeja do sistema, igual ao comportamento do Discord: fechar a
/// janela (X) minimiza para a bandeja em vez de encerrar o processo; só
/// "Sair" no menu da bandeja realmente fecha o app (o que dispara a limpeza
/// de captura/updater já feita em <c>MainWindow.OnClosed</c>).
/// </summary>
public sealed class TrayIconService : IDisposable
{
    private readonly System.Windows.Forms.NotifyIcon _notifyIcon;
    private readonly Window _window;

    public event EventHandler? ExitRequested;

    public TrayIconService(Window window)
    {
        _window = window;
        _notifyIcon = new System.Windows.Forms.NotifyIcon
        {
            Icon = LoadEmbeddedIcon(),
            Visible = true,
            Text = "Concord",
        };
        _notifyIcon.DoubleClick += (_, _) => ShowWindow();

        var menu = new System.Windows.Forms.ContextMenuStrip();
        menu.Items.Add("Abrir Concord", null, (_, _) => ShowWindow());
        menu.Items.Add(new System.Windows.Forms.ToolStripSeparator());
        menu.Items.Add("Sair", null, (_, _) => ExitRequested?.Invoke(this, EventArgs.Empty));
        _notifyIcon.ContextMenuStrip = menu;
    }

    private static System.Drawing.Icon LoadEmbeddedIcon()
    {
        var streamInfo = Application.GetResourceStream(new Uri("Assets/concord.ico", UriKind.Relative));
        using var stream = streamInfo!.Stream;
        // Pede explicitamente o tamanho "pequeno" do sistema (bandeja) em vez
        // de deixar o construtor de um argumento só escolher sozinho — sem
        // isto ele tende a pegar um quadro grande demais e o Windows
        // reamostra para caber, ficando borrado/pequeno na prática.
        var small = System.Windows.Forms.SystemInformation.SmallIconSize;
        return new System.Drawing.Icon(stream, small);
    }

    private void ShowWindow()
    {
        // Volta ao estado de antes (maximizada continua maximizada), não sempre a Normal.
        if (_window is MainWindow main) { main.BringToFront(); return; }
        _window.Show();
        _window.WindowState = WindowState.Normal;
        _window.Activate();
    }

    public void Dispose() => _notifyIcon.Dispose();
}

using System.Windows;
using Application = System.Windows.Application;
using Forms = System.Windows.Forms;

namespace Concord.Desktop.Shell;

/// <summary>
/// Ícone na bandeja do sistema, igual ao comportamento do Discord: fechar a
/// janela (X) minimiza para a bandeja em vez de encerrar o processo; clique
/// esquerdo traz a janela de volta; clique direito abre o menu
/// (<see cref="TrayMenuWindow"/>), e só "Sair" nele realmente fecha o app (o que
/// dispara a limpeza de captura/updater já feita em <c>MainWindow.OnClosed</c>).
/// </summary>
public sealed class TrayIconService : IDisposable
{
    private readonly Forms.NotifyIcon _notifyIcon;
    private readonly Window _window;
    private readonly string _version;
    private TrayMenuWindow? _menu;
    private bool _capturing;
    private Bridge.ShellAudioStateRequest? _audioState;

    public event EventHandler? ExitRequested;
    /// <summary>O menu pediu para alternar microfone/áudio; quem liga isto à página é a <c>MainWindow</c>.</summary>
    public event EventHandler<Bridge.TrayAudioAction>? AudioActionRequested;

    public TrayIconService(Window window)
    {
        _window = window;
        _version = System.Reflection.Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
        _notifyIcon = new Forms.NotifyIcon
        {
            Icon = LoadEmbeddedIcon(),
            Visible = true,
            Text = "Concord",
        };
        _notifyIcon.MouseClick += (_, e) =>
        {
            if (e.Button == Forms.MouseButtons.Left) ShowWindow();
        };
        _notifyIcon.MouseUp += (_, e) =>
        {
            if (e.Button == Forms.MouseButtons.Right) _ = ShowMenuAsync(Forms.Cursor.Position);
        };
    }

    public void SetCaptureState(bool active)
    {
        _capturing = active;
        _notifyIcon.Text = active ? "Concord — transmitindo" : "Concord";
    }

    /// <summary>Estado do microfone/áudio que a página informou (chamar na thread da UI);
    /// um menu aberto se atualiza na hora.</summary>
    public void SetAudioState(Bridge.ShellAudioStateRequest? state)
    {
        _audioState = state;
        _menu?.SetAudioState(state);
    }

    /// <summary>Abre o menu junto ao cursor, no tema que a página usa agora.</summary>
    private async Task ShowMenuAsync(System.Drawing.Point cursor)
    {
        _menu?.Dismiss();
        var theme = _window is MainWindow main ? await main.CurrentThemeAsync() : SplashTheme.Load();
        var menu = new TrayMenuWindow(theme, _capturing, _version, cursor, _audioState);
        menu.OpenRequested += (_, _) => ShowWindow();
        menu.AudioActionRequested += (_, action) => AudioActionRequested?.Invoke(this, action);
        menu.ExitRequested += (_, _) => ExitRequested?.Invoke(this, EventArgs.Empty);
        menu.Closed += (_, _) => { if (_menu == menu) _menu = null; };
        _menu = menu;
        menu.Show();
        // O clique na bandeja dá ao processo o direito de ficar em primeiro plano;
        // sem ativar, o menu não receberia Deactivated e ficaria aberto ao clicar fora.
        menu.Activate();
    }

    private static System.Drawing.Icon LoadEmbeddedIcon()
    {
        var streamInfo = Application.GetResourceStream(new Uri("Assets/concord.ico", UriKind.Relative));
        using var stream = streamInfo!.Stream;
        // Pede explicitamente o tamanho "pequeno" do sistema (bandeja) em vez
        // de deixar o construtor de um argumento só escolher sozinho — sem
        // isto ele tende a pegar um quadro grande demais e o Windows
        // reamostra para caber, ficando borrado/pequeno na prática.
        var small = Forms.SystemInformation.SmallIconSize;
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

    public void Dispose()
    {
        _menu?.Dismiss();
        _notifyIcon.Dispose();
    }
}

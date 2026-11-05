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
    private bool _inCall;
    private TrayIconRenderer _renderer;
    private System.Drawing.Icon _baseIcon;
    private TrayIconBadge _badge = TrayIconBadge.None;

    public event EventHandler? ExitRequested;
    /// <summary>O menu pediu para alternar microfone/áudio; quem liga isto à página é a <c>MainWindow</c>.</summary>
    public event EventHandler<Bridge.TrayAudioAction>? AudioActionRequested;

    public TrayIconService(Window window)
    {
        _window = window;
        _version = System.Reflection.Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
        _baseIcon = LoadEmbeddedIcon(dark: !BrandIcon.TaskbarIsLight());
        _renderer = new TrayIconRenderer(_baseIcon);
        _notifyIcon = new Forms.NotifyIcon
        {
            Icon = _renderer.Get(TrayIconBadge.None),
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
        // Barra de tarefas trocou de tema: logo e selo são redesenhados nas cores novas.
        Microsoft.Win32.SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;
    }

    public void SetCaptureState(bool active)
    {
        _capturing = active;
        Refresh();
    }

    /// <summary>Se estou numa chamada de voz (<c>shell.callState</c>): o selo só aparece nela.</summary>
    public void SetCallState(bool inCall)
    {
        _inCall = inCall;
        Refresh();
    }

    /// <summary>Ícone e balão a partir do estado atual. Só troca o ícone quando o selo muda.</summary>
    private void Refresh()
    {
        _notifyIcon.Text = TrayIconBadges.Tooltip(_capturing, _inCall, _audioState);
        var badge = TrayIconBadges.Resolve(_inCall, _audioState);
        if (badge == _badge) return;
        _badge = badge;
        _notifyIcon.Icon = _renderer.Get(badge);
    }

    private void OnUserPreferenceChanged(object? sender, Microsoft.Win32.UserPreferenceChangedEventArgs e)
    {
        if (e.Category != Microsoft.Win32.UserPreferenceCategory.General) return;
        Application.Current?.Dispatcher.BeginInvoke(() =>
        {
            // Logo na variante do tema novo (a perninha de baixo some na barra escura com o original).
            // O ícone novo entra ANTES de soltar o antigo: a bandeja pode estar usando um deles.
            var (oldRenderer, oldBase) = (_renderer, _baseIcon);
            _baseIcon = LoadEmbeddedIcon(dark: !BrandIcon.TaskbarIsLight());
            _renderer = new TrayIconRenderer(_baseIcon);
            _notifyIcon.Icon = _renderer.Get(_badge);
            oldRenderer.Dispose();
            oldBase.Dispose();
        });
    }

    /// <summary>Estado do microfone/áudio que a página informou (chamar na thread da UI);
    /// um menu aberto se atualiza na hora.</summary>
    public void SetAudioState(Bridge.ShellAudioStateRequest? state)
    {
        var menuChanged = (state is null) != (_audioState is null) || state?.MicMuted != _audioState?.MicMuted || state?.OutputMuted != _audioState?.OutputMuted;
        _audioState = state;
        // "Falando" muda várias vezes por segundo: só o ícone acompanha, o menu não.
        if (menuChanged) _menu?.SetAudioState(state);
        Refresh();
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
        // ativo, o menu recebe o teclado (setas, Esc). Clique fora fecha pelo gancho do próprio menu.
        menu.Activate();
    }

    private static System.Drawing.Icon LoadEmbeddedIcon(bool dark)
    {
        var streamInfo = Application.GetResourceStream(BrandIcon.IcoUri(dark));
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
        Microsoft.Win32.SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;
        _notifyIcon.Dispose();
        _renderer.Dispose();
        _baseIcon.Dispose();
    }
}

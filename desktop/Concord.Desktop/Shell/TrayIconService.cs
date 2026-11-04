using System.Windows;
using Application = System.Windows.Application;
using Forms = System.Windows.Forms;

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
    private readonly Forms.ToolStripMenuItem _statusItem;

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

        var menu = new Forms.ContextMenuStrip
        {
            AutoSize = false,
            Width = 244,
            Height = 154,
            BackColor = ConcordTrayColors.Surface,
            ForeColor = ConcordTrayColors.Text,
            Padding = new Forms.Padding(8),
            ShowImageMargin = false,
            Renderer = new ConcordTrayRenderer(),
            Font = new System.Drawing.Font("Segoe UI", 9.5f, System.Drawing.FontStyle.Regular),
        };
        var title = new Forms.ToolStripMenuItem("CONCORD") { Enabled = false, Height = 30, ForeColor = ConcordTrayColors.Muted };
        _statusItem = new Forms.ToolStripMenuItem("●  Em execução") { Enabled = false, Height = 28, ForeColor = ConcordTrayColors.Accent };
        var open = new Forms.ToolStripMenuItem("Abrir Concord") { Height = 34 };
        open.Click += (_, _) => ShowWindow();
        var exit = new Forms.ToolStripMenuItem("Sair") { Height = 34 };
        exit.Click += (_, _) => ExitRequested?.Invoke(this, EventArgs.Empty);
        menu.Items.AddRange([title, _statusItem, new Forms.ToolStripSeparator(), open, exit]);
        _notifyIcon.ContextMenuStrip = menu;
    }

    public void SetCaptureState(bool active)
    {
        _statusItem.Text = active ? "●  Transmissão ativa" : "●  Em execução";
        _notifyIcon.Text = active ? "Concord — transmitindo" : "Concord";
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

    private static class ConcordTrayColors
    {
        public static readonly System.Drawing.Color Surface = System.Drawing.Color.FromArgb(31, 33, 30);
        public static readonly System.Drawing.Color Hover = System.Drawing.Color.FromArgb(48, 52, 47);
        public static readonly System.Drawing.Color Border = System.Drawing.Color.FromArgb(70, 76, 68);
        public static readonly System.Drawing.Color Text = System.Drawing.Color.FromArgb(239, 239, 232);
        public static readonly System.Drawing.Color Muted = System.Drawing.Color.FromArgb(163, 168, 158);
        public static readonly System.Drawing.Color Accent = System.Drawing.Color.FromArgb(126, 173, 137);
    }

    private sealed class ConcordTrayColorTable : Forms.ProfessionalColorTable
    {
        public override System.Drawing.Color ToolStripDropDownBackground => ConcordTrayColors.Surface;
        public override System.Drawing.Color MenuItemSelected => ConcordTrayColors.Hover;
        public override System.Drawing.Color MenuItemBorder => ConcordTrayColors.Hover;
        public override System.Drawing.Color ImageMarginGradientBegin => ConcordTrayColors.Surface;
        public override System.Drawing.Color ImageMarginGradientMiddle => ConcordTrayColors.Surface;
        public override System.Drawing.Color ImageMarginGradientEnd => ConcordTrayColors.Surface;
        public override System.Drawing.Color SeparatorDark => ConcordTrayColors.Border;
        public override System.Drawing.Color SeparatorLight => ConcordTrayColors.Border;
    }

    private sealed class ConcordTrayRenderer() : Forms.ToolStripProfessionalRenderer(new ConcordTrayColorTable())
    {
        protected override void OnRenderToolStripBorder(Forms.ToolStripRenderEventArgs e)
        {
            using var pen = new System.Drawing.Pen(ConcordTrayColors.Border);
            e.Graphics.DrawRectangle(pen, 0, 0, e.ToolStrip.Width - 1, e.ToolStrip.Height - 1);
        }
    }
}

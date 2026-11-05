using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Concord.Desktop.Shell;

/// <summary>Selo no canto do ícone da bandeja durante uma chamada, como a atividade de voz
/// do Discord: verde enquanto eu falo, vermelho riscado com o microfone mudo ou o áudio
/// desativado. Fora de chamada, o ícone fica limpo.</summary>
public enum TrayIconBadge { None, Speaking, MicMuted, Deafened }

public static class TrayIconBadges
{
    /// <summary>Áudio desativado ganha de mudo (já inclui o microfone), que ganha de falando.</summary>
    public static TrayIconBadge Resolve(bool inCall, Bridge.ShellAudioStateRequest? audio)
    {
        if (!inCall || audio is null) return TrayIconBadge.None;
        if (audio.OutputMuted) return TrayIconBadge.Deafened;
        if (audio.MicMuted) return TrayIconBadge.MicMuted;
        return audio.Speaking ? TrayIconBadge.Speaking : TrayIconBadge.None;
    }

    /// <summary>Texto do balão do ícone (o Windows corta acima de 127 caracteres).</summary>
    public static string Tooltip(bool capturing, bool inCall, Bridge.ShellAudioStateRequest? audio)
    {
        var text = capturing ? "Concord — transmitindo" : "Concord";
        if (!inCall) return text;
        var voice = audio switch
        {
            { OutputMuted: true } => "áudio desativado",
            { MicMuted: true } => "microfone mudo",
            _ => "em chamada",
        };
        return $"{text} · {voice}";
    }
}

/// <summary>
/// Desenha (e guarda) uma variante do ícone por selo, no tamanho que a bandeja usa.
/// O selo abre um recorte transparente em volta de si, então funciona em barra de
/// tarefas clara ou escura; as cores seguem o tema da barra (não o da página).
/// </summary>
internal sealed class TrayIconRenderer : IDisposable
{
    private readonly Icon _baseIcon;
    private readonly Dictionary<TrayIconBadge, (Icon Icon, IntPtr Handle)> _cache = new();

    public TrayIconRenderer(Icon baseIcon) => _baseIcon = baseIcon;

    public Icon Get(TrayIconBadge badge)
    {
        if (badge == TrayIconBadge.None) return _baseIcon;
        if (_cache.TryGetValue(badge, out var cached)) return cached.Icon;
        var size = _baseIcon.Width;
        using var bitmap = new Bitmap(size, size, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bitmap))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.DrawIcon(_baseIcon, new Rectangle(0, 0, size, size));
            DrawBadge(g, size, badge, TaskbarIsLight());
        }
        var handle = bitmap.GetHicon();
        var icon = Icon.FromHandle(handle);
        _cache[badge] = (icon, handle);
        return icon;
    }

    /// <summary>Tema da barra de tarefas mudou: as variantes são redesenhadas no próximo uso.
    /// Quem chama troca o ícone ANTES (o antigo pode estar em uso pela bandeja).</summary>
    public void Invalidate()
    {
        foreach (var (icon, handle) in _cache.Values) { icon.Dispose(); DestroyIcon(handle); }
        _cache.Clear();
    }

    private static void DrawBadge(Graphics g, int size, TrayIconBadge badge, bool lightTaskbar)
    {
        var diameter = MathF.Round(size * 0.45f);
        var cut = MathF.Max(1f, size / 16f);
        var x = size - diameter;
        var y = size - diameter;

        // Recorte: pixels transparentes em volta do selo, separando-o do logo.
        var previous = g.CompositingMode;
        g.CompositingMode = CompositingMode.SourceCopy;
        using (var clear = new SolidBrush(Color.Transparent))
            g.FillEllipse(clear, x - cut, y - cut, diameter + 2 * cut, diameter + 2 * cut);
        g.CompositingMode = previous;

        var fill = badge == TrayIconBadge.Speaking
            ? (lightTaskbar ? Color.FromArgb(0x52, 0x69, 0x4F) : Color.FromArgb(0x87, 0xA9, 0x7D))
            : (lightTaskbar ? Color.FromArgb(0xB4, 0x49, 0x3E) : Color.FromArgb(0xE0, 0x8A, 0x7E));
        using (var brush = new SolidBrush(fill)) g.FillEllipse(brush, x, y, diameter, diameter);
        if (badge == TrayIconBadge.Speaking) return;

        // Risco do mudo; com o áudio desativado, o selo ganha também um anel interno.
        var ink = lightTaskbar ? Color.White : Color.FromArgb(0x1C, 0x1D, 0x1A);
        var stroke = MathF.Max(1.25f, diameter / 6f);
        var inset = diameter * 0.28f;
        using var pen = new Pen(ink, stroke) { StartCap = LineCap.Round, EndCap = LineCap.Round };
        g.DrawLine(pen, x + inset, y + inset, x + diameter - inset, y + diameter - inset);
        if (badge == TrayIconBadge.Deafened && diameter >= 12)
        {
            using var ring = new Pen(ink, MathF.Max(1f, stroke * 0.7f));
            var r = diameter * 0.18f;
            g.DrawEllipse(ring, x + r, y + r, diameter - 2 * r, diameter - 2 * r);
        }
    }

    private static bool TaskbarIsLight()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return key?.GetValue("SystemUsesLightTheme") is int value && value == 1;
        }
        catch (System.Security.SecurityException) { return false; }
    }

    public void Dispose() => Invalidate();

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DestroyIcon(IntPtr handle);
}

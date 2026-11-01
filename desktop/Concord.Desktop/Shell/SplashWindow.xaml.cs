using System.Windows;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using Concord.Desktop.Updates;

namespace Concord.Desktop.Shell;

/// <summary>
/// Tela de início/atualização: janela pequena, sem borda, que aparece antes da
/// janela principal enquanto <see cref="StartupUpdateFlow"/> procura, baixa e
/// instala uma versão nova, e some quando a página carregou. Estrutura de
/// referência: o splash de apps de comunicação desktop (logo, uma linha de
/// estado, barra de progresso, uma dica). Visual, textos e assets são do Concord.
/// </summary>
public partial class SplashWindow : Window
{
    private static readonly Duration FadeDuration = TimeSpan.FromMilliseconds(180);
    private readonly bool _animate = SystemParameters.ClientAreaAnimation; // "Mostrar animações no Windows" desligado → sem movimento
    private bool _indeterminate;

    public SplashWindow(string theme)
    {
        InitializeComponent();
        ApplyTheme(theme);
        Logo.Source = LoadLargestIconFrame();
        TipText.Text = SplashCopy.Tips[Random.Shared.Next(SplashCopy.Tips.Count)];
        Loaded += (_, _) => { StartBreathing(); SetIndeterminate(true); };
    }

    /// <summary>Atualiza a tela com a etapa atual (chamar na thread da UI).</summary>
    public void ShowStatus(StartupStatus status)
    {
        var (title, detail) = SplashCopy.For(status);
        StatusText.Text = title;
        DetailText.Text = detail;
        if (status.Stage == StartupStage.Downloading && status.Percent is { } percent) SetProgress(percent);
        else SetIndeterminate(status.Stage is StartupStage.Checking or StartupStage.Installing or StartupStage.Starting);
        Track.Visibility = status.Stage == StartupStage.Failed ? Visibility.Hidden : Visibility.Visible;
    }

    /// <summary>Some com um fade curto e fecha.</summary>
    public void FadeOutAndClose()
    {
        if (!_animate) { Close(); return; }
        var fade = new DoubleAnimation(0, FadeDuration);
        fade.Completed += (_, _) => Close();
        BeginAnimation(OpacityProperty, fade);
    }

    private void ApplyTheme(string theme)
    {
        var light = theme == "light";
        Resources["SplashBackground"] = Brush(light ? "#F6F7F4" : "#171815");
        Resources["SplashBorder"] = Brush(light ? "#DCE3D8" : "#2B2D28");
        Resources["SplashText"] = Brush(light ? "#263127" : "#E5E1D8");
        Resources["SplashMuted"] = Brush(light ? "#5E6B5C" : "#9A9B93");
        Resources["SplashTrack"] = Brush(light ? "#E3EBE0" : "#2C2E29");
        Resources["SplashAccent"] = Brush(light ? "#52694F" : "#87A97D");
    }

    private static SolidColorBrush Brush(string hex)
    {
        var brush = new SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString(hex));
        brush.Freeze();
        return brush;
    }

    private static BitmapSource? LoadLargestIconFrame()
    {
        try
        {
            var decoder = BitmapDecoder.Create(new Uri("pack://application:,,,/Assets/concord.ico"), BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
            return decoder.Frames.OrderByDescending(frame => frame.PixelWidth).FirstOrDefault();
        }
        catch (Exception ex) when (ex is NotSupportedException or System.IO.IOException) { return null; /* sem logo, o resto da tela funciona */ }
    }

    private void StartBreathing()
    {
        if (!_animate) return;
        var ease = new SineEase { EasingMode = EasingMode.EaseInOut };
        var halo = new DoubleAnimation(0.82, 1.0, TimeSpan.FromMilliseconds(1100)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = ease };
        HaloScale.BeginAnimation(ScaleTransform.ScaleXProperty, halo);
        HaloScale.BeginAnimation(ScaleTransform.ScaleYProperty, halo);
        var logo = new DoubleAnimation(1.0, 1.04, TimeSpan.FromMilliseconds(1100)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = ease };
        LogoScale.BeginAnimation(ScaleTransform.ScaleXProperty, logo);
        LogoScale.BeginAnimation(ScaleTransform.ScaleYProperty, logo);
    }

    private void SetIndeterminate(bool on)
    {
        if (_indeterminate == on && on) return;
        _indeterminate = on;
        FillOffset.BeginAnimation(TranslateTransform.XProperty, null);
        Fill.BeginAnimation(WidthProperty, null);
        if (!on) return;
        Fill.Width = 56;
        if (!_animate) { FillOffset.X = (Track.Width - Fill.Width) / 2; return; }
        var slide = new DoubleAnimation(-Fill.Width, Track.Width, TimeSpan.FromMilliseconds(1300))
        { RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new QuadraticEase { EasingMode = EasingMode.EaseInOut } };
        FillOffset.BeginAnimation(TranslateTransform.XProperty, slide);
    }

    private void SetProgress(int percent)
    {
        if (_indeterminate) SetIndeterminate(false);
        FillOffset.X = 0;
        var width = Track.Width * Math.Clamp(percent, 0, 100) / 100.0;
        if (_animate) Fill.BeginAnimation(WidthProperty, new DoubleAnimation(width, TimeSpan.FromMilliseconds(160)));
        else Fill.Width = width;
    }

    private void OnDrag(object sender, MouseButtonEventArgs e)
    {
        if (e.ButtonState == MouseButtonState.Pressed) DragMove();
    }
}

/// <summary>Textos da tela de início (pt-BR), separados para teste.</summary>
public static class SplashCopy
{
    public static (string Title, string Detail) For(StartupStatus status) => status.Stage switch
    {
        StartupStage.Checking => ("Procurando atualizações…", ""),
        StartupStage.Downloading => ("Baixando atualização…", status.Percent is { } p ? $"Versão {status.Version} · {p}%" : $"Versão {status.Version}"),
        StartupStage.Installing => ("Instalando atualização…", "O Concord reabre sozinho em instantes"),
        StartupStage.Failed => ("Não deu para atualizar agora", "Abrindo a versão atual"),
        _ => ("Iniciando…", ""),
    };

    /// <summary>Só fatos verdadeiros sobre o Concord.</summary>
    public static readonly IReadOnlyList<string> Tips =
    [
        "Fechar no X deixa o Concord na bandeja. Para sair de vez, use o ícone da bandeja.",
        "A supressão de ruído roda no seu computador: sua voz não passa pelo servidor.",
        "Pausar o que a sala assiste é votado: a maioria decide.",
        "A transmissão de alguém só é baixada quando você clica em Assistir.",
        "Abrir o Concord de novo traz de volta a janela que já está aberta.",
    ];
}

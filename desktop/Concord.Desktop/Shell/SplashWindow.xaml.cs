using System.Windows;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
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
    private readonly string? _updatedTo;

    /// <param name="updatedTo">Versão recém-instalada, quando o app acabou de reabrir depois de atualizar.</param>
    public SplashWindow(string theme, string? updatedTo = null)
    {
        _updatedTo = updatedTo;
        InitializeComponent();
        ApplyTheme(theme);
        _countdown = new ConnectivityCountdown(CountdownText, Dispatcher);
        Logo.Source = BrandIcon.LoadFrame(dark: theme != "light", int.MaxValue);
        if (BrandIcon.WindowIcon() is { } icon) Icon = icon;
        TipText.Text = SplashCopy.Tips[Random.Shared.Next(SplashCopy.Tips.Count)];
        Loaded += (_, _) => { StartBreathing(); SetIndeterminate(true); };
    }

    /// <summary>Atualiza a tela com a etapa atual (chamar na thread da UI).</summary>
    public void ShowStatus(StartupStatus status)
    {
        var (title, detail) = SplashCopy.For(status, _updatedTo);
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

    /// <summary>"Tentar agora" na tela de falta de conexão.</summary>
    public event EventHandler? RetryRequested;

    /// <summary>"Fechar" na tela de falta de conexão: o usuário desistiu de esperar.</summary>
    public event EventHandler? QuitRequested;

    private readonly ConnectivityCountdown _countdown;

    /// <summary>Sem conexão: troca a barra e a dica pelo motivo, a contagem até a próxima
    /// tentativa automática e os botões (chamar na thread da UI).</summary>
    public void ShowConnectivity(ConnectivityState state, TimeSpan nextRetry)
    {
        var (title, hint) = ConnectivityCopy.For(state);
        StatusText.Text = title;
        DetailText.Text = hint;
        Track.Visibility = Visibility.Collapsed;
        TipText.Visibility = Visibility.Collapsed;
        OfflineActions.Visibility = Visibility.Visible;
        RetryButton.IsEnabled = true;
        _countdown.Start(nextRetry);
    }

    /// <summary>Nova checagem em andamento (automática ou pelo botão).</summary>
    public void ShowConnectivityChecking()
    {
        if (OfflineActions.Visibility != Visibility.Visible) return; // primeira checagem: fica o "Procurando atualizações…"
        _countdown.Stop();
        CountdownText.Text = ConnectivityCopy.Checking;
        RetryButton.IsEnabled = false;
    }

    /// <summary>A conexão voltou: devolve a tela ao fluxo normal de abertura.</summary>
    public void HideConnectivity()
    {
        _countdown.Stop();
        OfflineActions.Visibility = Visibility.Collapsed;
        TipText.Visibility = Visibility.Visible;
        Track.Visibility = Visibility.Visible;
    }

    private void OnRetryClick(object sender, RoutedEventArgs e) => RetryRequested?.Invoke(this, EventArgs.Empty);

    private void OnQuitClick(object sender, RoutedEventArgs e) => QuitRequested?.Invoke(this, EventArgs.Empty);

    private void ApplyTheme(string theme) => ApplyPalette(Resources, theme);

    /// <summary>Cores da tela de início por tema, também usadas pela tela de falta de conexão da janela principal.</summary>
    internal static void ApplyPalette(ResourceDictionary resources, string theme)
    {
        var light = theme == "light";
        resources["SplashBackground"] = Brush(light ? "#F6F7F4" : "#070709");
        resources["SplashBorder"] = Brush(light ? "#DCE3D8" : "#25252b");
        resources["SplashText"] = Brush(light ? "#263127" : "#d6d6dc");
        resources["SplashMuted"] = Brush(light ? "#5E6B5C" : "#9c9ca6");
        resources["SplashTrack"] = Brush(light ? "#E3EBE0" : "#17171b");
        resources["SplashAccent"] = Brush(light ? "#52694F" : "#87A97D");
        resources["SplashOnAccent"] = Brush(light ? "#FFFFFF" : "#070709");
    }

    private static SolidColorBrush Brush(string hex)
    {
        var brush = new SolidColorBrush((System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString(hex));
        brush.Freeze();
        return brush;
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
    public static (string Title, string Detail) For(StartupStatus status, string? updatedTo = null) => status.Stage switch
    {
        StartupStage.Checking => ("Procurando atualizações…", Updated(updatedTo)),
        StartupStage.Downloading => ("Baixando atualização…", status.Percent is { } p ? $"Versão {status.Version} · {p}%" : $"Versão {status.Version}"),
        StartupStage.Installing => ("Instalando atualização…", "O Dispeak reabre sozinho em instantes"),
        StartupStage.Failed => ("Não deu para atualizar agora", "Abrindo a versão atual"),
        _ => ("Iniciando…", Updated(updatedTo)),
    };

    private static string Updated(string? version) => version is null ? "" : $"Atualizado para a versão {version}";

    /// <summary>Só fatos verdadeiros sobre o Concord.</summary>
    public static readonly IReadOnlyList<string> Tips =
    [
        "Fechar no X deixa o Dispeak na bandeja. Para sair de vez, use o ícone da bandeja.",
        "A supressão de ruído roda no seu computador: sua voz não passa pelo servidor.",
        "Pausar o que a sala assiste é votado: a maioria decide.",
        "A transmissão de alguém só é baixada quando você clica em Assistir.",
        "Abrir o Dispeak de novo traz de volta a janela que já está aberta.",
    ];
}

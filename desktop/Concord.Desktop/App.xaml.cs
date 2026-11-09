using System.Net.Http;
using System.Reflection;
using System.Windows;
using System.Windows.Interop;
using Concord.Desktop.Configuration;
using Concord.Desktop.Shell;
using Concord.Desktop.Updates;
using Velopack;

namespace Concord.Desktop;

// Totalmente qualificado: com UseWindowsForms=true (só por causa do ícone da
// bandeja em Shell/TrayIconService.cs), "Application" sozinho fica ambíguo
// entre System.Windows.Application e System.Windows.Forms.Application.
public partial class App : System.Windows.Application
{
    private readonly SingleInstance _singleInstance;

    public App()
    {
        // Tem que ser a primeira coisa a rodar: se o processo foi invocado
        // pelo instalador/atualizador do Velopack com argumentos internos
        // (criar atalho, aplicar update, etc.), isto trata e encerra sem
        // nunca chegar a abrir a janela.
        var restartedAfterUpdate = false;
        VelopackApp.Build().WithRestarted(version => { restartedAfterUpdate = true; _updatedTo = version.ToString(); }).Run();

        // Sonda do encoder de hardware (ADR 0005): processo filho sem janela, antes da
        // instância única (senão o filho acordaria a janela do pai e sairia sem sondar).
        var args = Environment.GetCommandLineArgs();
        if (Encoding.EncoderProbe.IsProbeInvocation(args)) Environment.Exit(Encoding.EncoderProbe.RunChild(args, Console.Out));

        // Uma instância só por sessão: a segunda execução acorda a primeira e sai
        // antes de criar janela, WebView2 ou captura.
        _singleInstance = SingleInstance.Acquire(restartedAfterUpdate ? TimeSpan.FromSeconds(10) : TimeSpan.Zero);
        if (!_singleInstance.IsPrimary)
        {
            _singleInstance.SignalPrimary();
            _singleInstance.Dispose();
            Environment.Exit(0);
        }
        _singleInstance.ListenForActivation(() => Dispatcher.BeginInvoke(() =>
        {
            if (MainWindow is MainWindow main) main.BringToFront();
            else _splash?.Activate(); // ainda na tela de início
        }));
        Exit += (_, _) => _singleInstance.Dispose();

        // Só a instância primária, antes de qualquer arquivo de dados ser aberto (tema, WebView2, trace):
        // %LocalAppData%Concord vira %LocalAppData%Dispeak sem perder o login.
        AppDataFolder.MigrateLegacy();

        InitializeComponent();
        DispatcherUnhandledException += OnDispatcherUnhandledException;
    }

    private SplashWindow? _splash;
    /// <summary>Versão recém-instalada quando o Velopack reabriu o app depois de atualizar; a tela de início avisa.</summary>
    private string? _updatedTo;

    /// <summary>Tempo máximo esperando o manifesto antes de abrir sem atualizar (rede lenta ou fora).</summary>
    private static readonly TimeSpan UpdateCheckTimeout = TimeSpan.FromSeconds(6);
    private static readonly TimeSpan UpdateDownloadTimeout = TimeSpan.FromMinutes(10);
    /// <summary>Se a página não carregar até aqui, a janela principal aparece mesmo assim (com o próprio estado de erro).</summary>
    private static readonly TimeSpan FirstPageTimeout = TimeSpan.FromSeconds(20);
    /// <summary>Tempo para "Instalando atualização…" aparecer antes de o processo sair para a troca.</summary>
    private static readonly TimeSpan InstallingNoticeDelay = TimeSpan.FromMilliseconds(700);

    /// <summary>
    /// Tela de início → atualização (se houver, instala e reabre) → janela
    /// principal, que fica escondida atrás da tela de início até a página carregar.
    /// </summary>
    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        _splash = new SplashWindow(SplashTheme.Load(), _updatedTo);
        _splash.Show();

        var failed = false;
        var report = new Progress<StartupStatus>(status =>
        {
            if (status.Stage == StartupStage.Failed) failed = true;
            _splash?.ShowStatus(status);
        });
        try
        {
            using var http = new HttpClient();
            var installed = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
            var restarting = await StartupUpdateFlow.RunAsync(
                new UpdateHttpClient(http, BackendEndpoint.FromEnvironment(http)), new VelopackNativeUpdater(), installed, report, UpdateCheckTimeout, UpdateDownloadTimeout);
            if (restarting)
            {
                // A troca é silenciosa e só começa quando este processo sai: a tela de início
                // fica com "Instalando atualização…" por um instante e o app encerra; o
                // Velopack reabre a versão nova, que mostra "Atualizado para a versão…".
                await Task.Delay(InstallingNoticeDelay);
                Shutdown();
                return;
            }
        }
        catch (Exception ex)
        {
            // A atualização nunca impede o app de abrir.
            System.Diagnostics.Debug.WriteLine($"Atualização na abertura falhou: {ex.GetType().Name}");
        }
        if (failed) await Task.Delay(1500); // deixa a mensagem de falha legível antes de seguir
        _splash.ShowStatus(new StartupStatus(StartupStage.Starting));

        var main = new MainWindow();
        MainWindow = main;
        ShutdownMode = ShutdownMode.OnMainWindowClose;
        var revealed = false;
        var hwnd = new WindowInteropHelper(main).EnsureHandle();
        void Reveal()
        {
            if (revealed) return;
            revealed = true;
            WindowGeometry.SetCloaked(hwnd, false);
            main.ShowInTaskbar = true;
            main.ShowActivated = true; // só a primeira exibição (camuflada) é sem ativar
            main.Activate();
            _splash?.FadeOutAndClose();
            _splash = null;
        }
        main.FirstPageLoaded += (_, _) => Reveal();
        // A janela principal é mostrada camuflada (invisível na tela, sem botão na
        // barra de tarefas): o WebView2 só navega numa janela mostrada de verdade,
        // e assim a página carrega atrás da tela de início. Sem camuflagem (DWM
        // indisponível), aparece direto — a tela de início fecha quando a página carregar.
        main.ShowInTaskbar = false;
        main.ShowActivated = false;
        if (!WindowGeometry.SetCloaked(hwnd, true)) main.ShowInTaskbar = true;
        main.Show();
        await Task.Delay(FirstPageTimeout);
        Reveal();
    }

    private void OnDispatcherUnhandledException(object sender, System.Windows.Threading.DispatcherUnhandledExceptionEventArgs e)
    {
        // Nunca loga conteúdo de mensagem que possa carregar payload de
        // usuário (cookie, token, áudio/vídeo) — só o tipo da exceção.
        System.Diagnostics.Debug.WriteLine($"Exceção não tratada: {e.Exception.GetType().Name}");
    }
}

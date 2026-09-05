using Velopack;

namespace Concord.Desktop;

// Totalmente qualificado: com UseWindowsForms=true (só por causa do ícone da
// bandeja em Shell/TrayIconService.cs), "Application" sozinho fica ambíguo
// entre System.Windows.Application e System.Windows.Forms.Application.
public partial class App : System.Windows.Application
{
    public App()
    {
        // Tem que ser a primeira coisa a rodar: se o processo foi invocado
        // pelo instalador/atualizador do Velopack com argumentos internos
        // (criar atalho, aplicar update, etc.), isto trata e encerra sem
        // nunca chegar a abrir a janela.
        VelopackApp.Build().Run();

        InitializeComponent();
        DispatcherUnhandledException += OnDispatcherUnhandledException;
    }

    private void OnDispatcherUnhandledException(object sender, System.Windows.Threading.DispatcherUnhandledExceptionEventArgs e)
    {
        // Nunca loga conteúdo de mensagem que possa carregar payload de
        // usuário (cookie, token, áudio/vídeo) — só o tipo da exceção.
        System.Diagnostics.Debug.WriteLine($"Exceção não tratada: {e.Exception.GetType().Name}");
    }
}

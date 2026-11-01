using System.Runtime.InteropServices;

namespace Concord.Desktop.Shell;

/// <summary>
/// Garante um único Concord por sessão do Windows. Uma segunda execução (atalho,
/// menu iniciar, link) não abre outro processo: ela acorda a instância que já
/// roda, que traz a janela para a frente (inclusive se estava escondida na
/// bandeja), e encerra. Duas instâncias disputariam a mesma pasta de dados do
/// WebView2, a sessão de voz e a captura nativa.
/// </summary>
/// <remarks>
/// Mutex nomeado em <c>Local\</c> (por sessão do Windows, não global) + um
/// <see cref="EventWaitHandle"/> nomeado para o sinal "mostre a janela".
/// O mutex é liberado pelo sistema quando o processo morre, mesmo num crash.
/// </remarks>
public sealed class SingleInstance : IDisposable
{
#if DEBUG
    // Build de desenvolvimento não disputa a trava com o Concord instalado.
    public const string DefaultName = "ConcordDesktop.Dev";
#else
    public const string DefaultName = "ConcordDesktop";
#endif

    private readonly Mutex _mutex;
    private readonly EventWaitHandle _activateSignal;
    private readonly bool _owned;
    private RegisteredWaitHandle? _registration;

    private SingleInstance(string name, TimeSpan waitForPrevious)
    {
        _mutex = new Mutex(initiallyOwned: false, $@"Local\{name}.SingleInstance");
        _activateSignal = new EventWaitHandle(false, EventResetMode.AutoReset, $@"Local\{name}.Activate");
        try { _owned = _mutex.WaitOne(waitForPrevious); }
        catch (AbandonedMutexException) { _owned = true; /* a instância anterior caiu sem liberar: o mutex passa a ser nosso */ }
    }

    /// <summary>Verdadeiro se esta é a instância principal.</summary>
    public bool IsPrimary => _owned;

    /// <param name="waitForPrevious">Quanto esperar a instância anterior sair. Zero no
    /// início normal; alguns segundos quando o Velopack reinicia o app depois de
    /// aplicar uma atualização, porque o processo antigo pode ainda estar encerrando
    /// — sem essa espera, o app atualizado se acharia "segunda instância" e sumiria.</param>
    public static SingleInstance Acquire(TimeSpan waitForPrevious, string name = DefaultName) => new(name, waitForPrevious);

    /// <summary>Instância secundária: pede para a principal aparecer.</summary>
    public void SignalPrimary()
    {
        // A instância que roda em segundo plano não pode roubar o foco sozinha
        // (regra de foreground do Windows); quem foi aberto pelo usuário pode ceder.
        AllowSetForegroundWindow(AsfwAny);
        _activateSignal.Set();
    }

    /// <summary>Instância principal: chama <paramref name="onActivate"/> (numa thread do pool)
    /// cada vez que outra execução pedir para mostrar a janela.</summary>
    public void ListenForActivation(Action onActivate)
    {
        if (!_owned) throw new InvalidOperationException("Só a instância principal escuta o sinal de ativação.");
        _registration = ThreadPool.RegisterWaitForSingleObject(_activateSignal, (_, _) => onActivate(), null, Timeout.Infinite, executeOnlyOnce: false);
    }

    public void Dispose()
    {
        _registration?.Unregister(null);
        if (_owned) _mutex.ReleaseMutex();
        _mutex.Dispose();
        _activateSignal.Dispose();
    }

    private const int AsfwAny = -1;

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AllowSetForegroundWindow(int processId);
}

using System.Net.Http;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.Shell;

/// <summary>Por que a página não abre: sem internet no computador, ou internet ok e o servidor do Dispeak fora.</summary>
public enum ConnectivityState { Online, Offline, ServerDown }

/// <summary>Resultado da sonda HTTP à origem do frontend (<see cref="ConnectivityProbe"/>).</summary>
public enum ProbeResult
{
    /// <summary>A origem respondeu (qualquer status abaixo de 500).</summary>
    Reachable,
    /// <summary>A origem respondeu 5xx: proxy no ar, aplicação fora.</summary>
    ServerError,
    /// <summary>O DNS não resolveu o nome: quase sempre rede sem internet.</summary>
    NameNotResolved,
    /// <summary>Sem resposta (recusa, queda, tempo esgotado).</summary>
    Unreachable,
}

/// <summary>
/// Decisões puras da falta de conexão do app desktop: classificar a sonda e a falha de
/// navegação do WebView2, o intervalo entre tentativas e os textos. O IO (sonda HTTP,
/// estado de internet do Windows, eventos de rede) fica em <see cref="ConnectivityProbe"/>.
/// </summary>
public static class ConnectivityPolicy
{
    /// <summary>Teto do intervalo entre tentativas automáticas.</summary>
    public static readonly TimeSpan MaxRetryDelay = TimeSpan.FromSeconds(30);

    /// <summary>2 s, 4 s, 8 s, 16 s e depois 30 s fixos (<paramref name="failures"/> = falhas anteriores a esta).</summary>
    public static TimeSpan RetryDelay(int failures) =>
        failures >= 4 ? MaxRetryDelay : TimeSpan.FromSeconds(Math.Min(2 << Math.Max(failures, 0), MaxRetryDelay.TotalSeconds));

    /// <summary>
    /// Recarregar depois de <paramref name="consecutiveFailures"/> navegações falhas seguidas. A
    /// sonda pode responder e a página continuar falhando (a origem serve o JSON mas a página dá
    /// erro): da segunda falha em diante, a primeira resposta da sonda não recarrega na hora
    /// (<c>HoldFirstOnline</c>, mostrada como servidor fora) e o intervalo continua crescendo
    /// em vez de recarregar em laço.
    /// </summary>
    public static (bool HoldFirstOnline, int InitialFailures) NavigationRetryStart(int consecutiveFailures) =>
        (consecutiveFailures > 1, Math.Max(0, consecutiveFailures - 2));

    /// <summary>Status HTTP ou exceção da sonda → <see cref="ProbeResult"/>.</summary>
    public static ProbeResult ClassifyProbe(int? statusCode, Exception? error)
    {
        if (statusCode is { } status) return status >= 500 ? ProbeResult.ServerError : ProbeResult.Reachable;
        if (error is HttpRequestException { HttpRequestError: HttpRequestError.NameResolutionError }) return ProbeResult.NameNotResolved;
        if (error?.InnerException is System.Net.Sockets.SocketException { SocketErrorCode: System.Net.Sockets.SocketError.HostNotFound or System.Net.Sockets.SocketError.NoData or System.Net.Sockets.SocketError.TryAgain }) return ProbeResult.NameNotResolved;
        return ProbeResult.Unreachable;
    }

    /// <summary>
    /// Junta a sonda com o que o Windows sabe. Resposta da origem sempre vence (o indicador de
    /// internet do Windows erra em rede corporativa). Sem resposta: sem adaptador ou o Windows
    /// dizendo "sem internet" → <see cref="ConnectivityState.Offline"/>; Windows dizendo que há
    /// internet → o servidor é que está fora. Sem a opinião do Windows, DNS falhando conta como offline.
    /// </summary>
    /// <param name="windowsReportsInternet">Nulo quando o Network List Manager não respondeu.</param>
    public static ConnectivityState Classify(ProbeResult probe, bool networkAvailable, bool? windowsReportsInternet) => probe switch
    {
        ProbeResult.Reachable => ConnectivityState.Online,
        ProbeResult.ServerError => ConnectivityState.ServerDown,
        _ when !networkAvailable || windowsReportsInternet == false => ConnectivityState.Offline,
        _ when windowsReportsInternet == true => ConnectivityState.ServerDown,
        ProbeResult.NameNotResolved => ConnectivityState.Offline,
        _ => ConnectivityState.ServerDown,
    };

    /// <summary>
    /// A navegação falhou por falta de conexão (e a janela deve trocar a página de erro do
    /// Chromium pela tela nativa)? Cancelamento — inclusive o nosso, de link externo em
    /// <c>WebViewHostService.OnNavigationStarting</c> — e erro de certificado não contam.
    /// Resposta 5xx do frame principal conta (servidor fora atrás do proxy).
    /// </summary>
    public static bool IsConnectivityFailure(bool isSuccess, CoreWebView2WebErrorStatus status, int httpStatusCode)
    {
        if (httpStatusCode >= 500) return true;
        if (isSuccess) return false;
        return status is CoreWebView2WebErrorStatus.ConnectionAborted
            or CoreWebView2WebErrorStatus.ConnectionReset
            or CoreWebView2WebErrorStatus.Disconnected
            or CoreWebView2WebErrorStatus.CannotConnect
            or CoreWebView2WebErrorStatus.HostNameNotResolved
            or CoreWebView2WebErrorStatus.Timeout
            or CoreWebView2WebErrorStatus.ServerUnreachable
            or CoreWebView2WebErrorStatus.ErrorHttpInvalidServerResponse;
    }
}

/// <summary>Textos da tela de falta de conexão (pt-BR), separados para teste.</summary>
public static class ConnectivityCopy
{
    public const string Checking = "Verificando a conexão…";
    public const string RetryNow = "Tentar agora";

    public static (string Title, string Hint) For(ConnectivityState state) => state switch
    {
        ConnectivityState.ServerDown => ("Não foi possível falar com o Dispeak", "Sua internet está funcionando, mas o servidor não respondeu. Tentaremos de novo automaticamente."),
        _ => ("Sem conexão com a internet", "Verifique sua rede. Tentaremos de novo automaticamente."),
    };

    /// <summary>Contagem até a próxima tentativa, arredondada para cima (nunca "em 0 s").</summary>
    public static string Countdown(TimeSpan remaining) =>
        remaining <= TimeSpan.Zero ? Checking : $"Nova tentativa em {Math.Max(1, (int)Math.Ceiling(remaining.TotalSeconds))} s";
}

/// <summary>
/// Tenta até a origem responder: checa, e a cada falha espera <see cref="ConnectivityPolicy.RetryDelay"/>.
/// <see cref="RetryNow"/> ("Tentar agora" ou o Windows avisando que a rede mudou) corta a espera;
/// com <c>networkChanged</c>, o intervalo volta ao começo. Sem dependência de UI: os eventos saem
/// no contexto de quem chamou <see cref="WaitForOnlineAsync"/> (a thread da UI no app).
/// </summary>
public sealed class ConnectivityGate
{
    private readonly Func<CancellationToken, Task<ConnectivityState>> _check;
    private readonly Func<TimeSpan, CancellationToken, Task> _delay;
    private readonly object _lock = new();
    private CancellationTokenSource? _wait;
    private bool _retryPending;
    private bool _resetPending;
    private int _failures;

    public ConnectivityGate(Func<CancellationToken, Task<ConnectivityState>> check, Func<TimeSpan, CancellationToken, Task>? delay = null)
    {
        _check = check;
        _delay = delay ?? Task.Delay;
    }

    /// <summary>Uma checagem começou.</summary>
    public event Action? Checking;

    /// <summary>A checagem falhou: estado e quanto falta para a próxima tentativa automática.</summary>
    public event Action<ConnectivityState, TimeSpan>? Failed;

    public int Failures => _failures;

    /// <param name="initialFailures">Falhas já acumuladas antes (o intervalo começa mais longo).</param>
    /// <returns>Quantas falhas houve nesta espera antes de a origem responder (0 = respondeu de primeira).</returns>
    public async Task<int> WaitForOnlineAsync(CancellationToken ct = default, int initialFailures = 0)
    {
        _failures = Math.Max(0, initialFailures);
        var failed = 0;
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            lock (_lock) _retryPending = false;
            Checking?.Invoke();
            var state = await _check(ct);
            if (state == ConnectivityState.Online) return failed;
            failed++;
            var delay = ConnectivityPolicy.RetryDelay(_failures++);
            Failed?.Invoke(state, delay);

            using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
            lock (_lock)
            {
                if (_resetPending) { _resetPending = false; _failures = 0; }
                if (_retryPending) continue; // pedido de "tentar agora" chegou durante a checagem
                _wait = wait;
            }
            try { await _delay(delay, wait.Token); }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested) { /* tentar agora */ }
            finally
            {
                lock (_lock)
                {
                    _wait = null;
                    if (_resetPending) { _resetPending = false; _failures = 0; }
                }
            }
        }
    }

    /// <summary>Corta a espera atual e checa já. <paramref name="networkChanged"/>: o Windows
    /// avisou mudança de rede, então o intervalo recomeça em 2 s se ainda falhar.</summary>
    public void RetryNow(bool networkChanged = false)
    {
        lock (_lock)
        {
            _retryPending = true;
            if (networkChanged) _resetPending = true;
            try { _wait?.Cancel(); } catch (ObjectDisposedException) { }
        }
    }
}

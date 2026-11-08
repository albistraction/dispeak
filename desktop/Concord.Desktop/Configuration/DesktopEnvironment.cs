using System.IO;

namespace Concord.Desktop.Configuration;

/// <summary>Único ponto de leitura de variáveis de ambiente do app desktop.</summary>
public static class DesktopEnvironment
{
    // Domínio customizado real de produção — o backend só libera CORS para
    // ele (ver FRONTEND_URL no Railway). O subdomínio *.up.railway.app do
    // serviço frontend ainda existe e carrega a mesma página, mas não está
    // na allowlist de CORS: login/qualquer fetch para o backend falha com
    // "Failed to fetch" silencioso se o app carregar esse domínio em vez
    // deste.
    public const string DefaultWebUrl = "https://concordbeta.lucasmoreira.cc";

    public static string WebUrl =>
        Environment.GetEnvironmentVariable("CONCORD_WEB_URL") is { Length: > 0 } value ? value : DefaultWebUrl;

    /// <summary>Só desenvolvimento: aponta o app para um backend específico. Sem ela, a URL vem do frontend em runtime (<see cref="BackendEndpoint"/>).</summary>
    public static string? ApiUrlOverride =>
        Environment.GetEnvironmentVariable("CONCORD_API_URL") is { Length: > 0 } value ? value : null;

    /// <summary>DevTools só ligam de propósito: build de depuração OU esta variável setada explicitamente.</summary>
    public static bool DevToolsEnabled =>
#if DEBUG
        true;
#else
        Environment.GetEnvironmentVariable("CONCORD_DESKTOP_DEVTOOLS") == "1";
#endif

    /// <summary>Diagnóstico de desempenho da captura nativa (tempo de GPU, de
    /// bloqueio e de publicação por quadro, resumidos por segundo) em
    /// <see cref="CaptureTraceFile"/>. Desligado por padrão: só liga com
    /// <c>CONCORD_CAPTURE_TRACE=1</c> explícito.</summary>
    public static bool CaptureTraceEnabled => Environment.GetEnvironmentVariable("CONCORD_CAPTURE_TRACE") == "1";

    /// <summary>Comparação A/B da conversão para NV12 na GPU: com
    /// <c>CONCORD_CAPTURE_NV12=0</c> os quadros seguem em BGRA (o Chromium
    /// converte na CPU, como até a 1.0.4). Ligado por padrão.</summary>
    public static bool CaptureNv12Enabled => Environment.GetEnvironmentVariable("CONCORD_CAPTURE_NV12") != "0";

    public static string CaptureTraceFile => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Concord", "capture-trace.log");

    public static string UserDataFolder => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Concord", "WebView2");

    public static TimeSpan FrontendVersionPollInterval => TimeSpan.FromMinutes(5);
    public static TimeSpan NativeUpdatePollInterval => TimeSpan.FromMinutes(30);
}

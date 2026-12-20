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

    public static string CaptureTraceFile => Path.Combine(AppDataFolder.Root, "capture-trace.log");

    /// <summary>Por que "Abrir em outra janela" de uma transmissão não abriu (motivo, versão do WebView2): só
    /// estados, nunca mídia nem URL além de about:blank. Sempre ligado, pequeno e sem dado pessoal.</summary>
    public static string PopoutTraceFile => Path.Combine(AppDataFolder.Root, "popout-trace.log");

    /// <summary>Só desenvolvimento (ADR 0005, F0): com <c>CONCORD_ENCODER_DUMP=&lt;caminho .h264&gt;</c>,
    /// uma captura com NV12 ativo também alimenta o encoder H.264 de hardware nativo e grava o
    /// bitstream Annex B bruto nesse arquivo. A transmissão não muda. Desligado por padrão.</summary>
    public static string? EncoderDumpPath =>
        Environment.GetEnvironmentVariable("CONCORD_ENCODER_DUMP") is { Length: > 0 } value ? value : null;

    /// <summary>Resultado em cache da sonda do encoder (<c>--probe-encoder</c>), por adaptador e
    /// versão de driver. Fica na pasta de dados do app, ao lado do trace — não dentro da pasta
    /// do WebView2, que é do Chromium.</summary>
    public static string EncoderProbeCacheFile => Path.Combine(AppDataFolder.Root, "encoder-probe.json");

    public static string UserDataFolder => Path.Combine(AppDataFolder.Root, "WebView2");

    public static TimeSpan FrontendVersionPollInterval => TimeSpan.FromMinutes(5);
    public static TimeSpan NativeUpdatePollInterval => TimeSpan.FromMinutes(30);
}

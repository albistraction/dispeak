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

    public static string ApiBaseUrl =>
        Environment.GetEnvironmentVariable("CONCORD_API_URL") is { Length: > 0 } value ? value : "https://backend-concord-chat-production.up.railway.app";

    /// <summary>Troque para o repositório real antes de empacotar para distribuição — ver
    /// "Publicar uma atualização nativa" em desktop/README.md. Vazio de propósito no repositório
    /// público: sem isto configurado (nem por env var), o app roda normalmente, só sem
    /// autoatualização nativa (a atualização web continua funcionando de qualquer forma).</summary>
    public const string DefaultDesktopReleasesRepoUrl = "";

    /// <summary>Repositório GitHub (URL completa) que hospeda os releases do Velopack, publicados via
    /// <c>vpk upload github</c>. Sem isto, o updater nativo simplesmente não roda (build de dev via
    /// <c>dotnet run</c> também não roda, por não estar "instalado" pelo Velopack).</summary>
    public static string? DesktopReleasesRepoUrl =>
        Environment.GetEnvironmentVariable("CONCORD_DESKTOP_RELEASES_REPO") is { Length: > 0 } value ? value : DefaultDesktopReleasesRepoUrl;

    /// <summary>DevTools só ligam de propósito: build de depuração OU esta variável setada explicitamente.</summary>
    public static bool DevToolsEnabled =>
#if DEBUG
        true;
#else
        Environment.GetEnvironmentVariable("CONCORD_DESKTOP_DEVTOOLS") == "1";
#endif

    public static string UserDataFolder => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Concord", "WebView2");

    public static TimeSpan FrontendVersionPollInterval => TimeSpan.FromMinutes(5);
    public static TimeSpan NativeUpdatePollInterval => TimeSpan.FromMinutes(30);
}

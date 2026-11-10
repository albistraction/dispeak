using System;
using System.Text.RegularExpressions;
using Concord.Desktop.Security;

namespace Concord.Desktop.WebViewHost;

/// <summary>O que fazer com um <c>window.open</c>/<c>target="_blank"</c> da página.</summary>
public enum NewWindowDecision
{
    /// <summary>Navegador padrão do usuário (todo link comum).</summary>
    External,
    /// <summary>Janela do próprio app, hospedando um WebView2 que é a janela aberta pela página (mantém o opener).</summary>
    InAppPopout,
    /// <summary>Nem abre: pedido que não é link http(s) e não é a janela de transmissão.</summary>
    Deny,
}

/// <summary>
/// "Abrir em outra janela" de uma transmissão (frontend/app/room-client/stream-popout.ts): a página abre um
/// <c>about:blank</c> do mesmo documento e desenha o player nele por portal, com o mesmo MediaStream. Só ESSE
/// caso vira janela do app; qualquer outro <c>window.open</c> continua indo para o navegador padrão.
/// Restrições (todas obrigatórias): URL exatamente <c>about:blank</c>; quem pediu é a origem confiável (o frame
/// de origem, não só o principal — um iframe do YouTube não abre janela do app); veio de um gesto do usuário; o
/// nome da janela tem o prefixo do frontend e só caracteres seguros. A janela aberta nunca navega para fora de
/// <c>about:blank</c> (<see cref="AllowsPopoutNavigation"/>) e nunca recebe a ponte nativa nem permissões.
/// </summary>
public static partial class PopoutWindowPolicy
{
    /// <summary>Mesmo prefixo de <c>POPOUT_NAME_PREFIX</c> em frontend/app/room-client/stream-popout.ts.</summary>
    public const string NamePrefix = "dispeak-popout-";
    public const int MaxNameLength = 128;

    public const double DefaultWidth = 960;
    public const double DefaultHeight = 540;
    public const double MinWidth = 320;
    public const double MinHeight = 180;

    [GeneratedRegex("^[A-Za-z0-9_-]+$")]
    private static partial Regex SafeNameSuffix();

    public static bool IsPopoutName(string? name) =>
        !string.IsNullOrEmpty(name)
        && name.Length <= MaxNameLength
        && name.StartsWith(NamePrefix, StringComparison.Ordinal)
        && name.Length > NamePrefix.Length
        && SafeNameSuffix().IsMatch(name[NamePrefix.Length..]);

    public static NewWindowDecision Decide(TrustedOriginPolicy originPolicy, string? uri, string? sourceUri, string? name, bool isUserInitiated)
    {
        if (string.Equals(uri, "about:blank", StringComparison.OrdinalIgnoreCase))
            return isUserInitiated && IsPopoutName(name) && originPolicy.IsTrusted(sourceUri) ? NewWindowDecision.InAppPopout : NewWindowDecision.Deny;
        return Uri.TryCreate(uri, UriKind.Absolute, out var target) && target.Scheme is "http" or "https" ? NewWindowDecision.External : NewWindowDecision.Deny;
    }

    /// <summary>A janela de transmissão só existe como <c>about:blank</c>: qualquer navegação dela é cancelada.</summary>
    public static bool AllowsPopoutNavigation(string? uri) => string.Equals(uri, "about:blank", StringComparison.OrdinalIgnoreCase);

    /// <summary>Tamanho pedido pela página (<c>width</c>/<c>height</c> do window.open), preso entre o mínimo e a área do monitor.</summary>
    public static (double Width, double Height) ClampSize(bool hasSize, double width, double height, double maxWidth, double maxHeight)
    {
        var w = hasSize && width > 0 ? width : DefaultWidth;
        var h = hasSize && height > 0 ? height : DefaultHeight;
        return (Math.Clamp(w, MinWidth, Math.Max(MinWidth, maxWidth)), Math.Clamp(h, MinHeight, Math.Max(MinHeight, maxHeight)));
    }
}

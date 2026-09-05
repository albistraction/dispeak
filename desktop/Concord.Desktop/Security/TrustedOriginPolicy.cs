using System;
using Concord.Desktop.Configuration;

namespace Concord.Desktop.Security;

/// <summary>
/// Única fonte de verdade sobre qual origem pode falar com o mundo nativo.
/// Ameaça modelada: uma página comprometida (XSS na origem confiável, ou uma
/// navegação para uma origem hostil) tentando chamar <c>window.chrome.webview</c>
/// para listar processos, iniciar captura ou disparar atualização. A defesa é
/// em profundidade: (1) só a origem exata de <see cref="TrustedOrigin"/> recebe
/// os host objects/mensagens nativas; (2) navegação do frame principal para
/// qualquer outra origem é bloqueada antes de carregar; (3) mesmo dentro da
/// origem confiável, toda mensagem ainda passa por validação de esquema em
/// <c>Bridge/NativeMessageValidator</c> — a origem correta não implica payload
/// confiável, só que o remetente é o nosso próprio frontend servido pelo Railway.
/// </summary>
public sealed class TrustedOriginPolicy
{
    public Uri TrustedOrigin { get; }

    public TrustedOriginPolicy(Uri trustedOrigin)
    {
        if (!trustedOrigin.IsAbsoluteUri)
            throw new ArgumentException("CONCORD_WEB_URL precisa ser uma URL absoluta.", nameof(trustedOrigin));
        TrustedOrigin = trustedOrigin;
    }

    // Delega para DesktopEnvironment.WebUrl de propósito — nunca duplique o
    // valor padrão aqui. Foi exatamente essa duplicação (dois defaults
    // hardcoded que divergiram) que causou "Failed to fetch" silencioso em
    // produção: a origem confiável apontava para um domínio, o CORS do
    // backend só liberava outro.
    public static TrustedOriginPolicy FromEnvironment() =>
        new(new Uri(DesktopEnvironment.WebUrl, UriKind.Absolute));

    /// <summary>
    /// Comparação estrita de origem (esquema + host + porta), igual à noção de
    /// "origin" do próprio navegador — path, query e fragmento não importam.
    /// Nunca use <c>StartsWith</c> ou verificação de subdomínio aqui.
    /// </summary>
    public bool IsTrusted(string? candidateUrl)
    {
        if (string.IsNullOrWhiteSpace(candidateUrl)) return false;
        if (!Uri.TryCreate(candidateUrl, UriKind.Absolute, out var candidate)) return false;
        return IsTrusted(candidate);
    }

    public bool IsTrusted(Uri candidate) =>
        string.Equals(candidate.Scheme, TrustedOrigin.Scheme, StringComparison.OrdinalIgnoreCase) &&
        string.Equals(candidate.Host, TrustedOrigin.Host, StringComparison.OrdinalIgnoreCase) &&
        candidate.Port == TrustedOrigin.Port;

    /// <summary>
    /// Navegação do frame principal: qualquer coisa fora da origem confiável
    /// (exceto <c>about:blank</c> inicial do WebView2) deve ser bloqueada e,
    /// se for um link de verdade, reaberta no navegador padrão do usuário.
    /// </summary>
    public bool AllowsMainFrameNavigation(string targetUrl) =>
        string.Equals(targetUrl, "about:blank", StringComparison.OrdinalIgnoreCase) || IsTrusted(targetUrl);
}

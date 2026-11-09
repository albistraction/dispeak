namespace Circulo.Api;

/// <summary>
/// STUN público devolvido junto com o TURN por `/signal-ticket` e `/ice-servers` (ADR 0002): o frontend não fixa
/// mais servidor ICE nenhum, só guarda um último recurso até a primeira resposta daqui. `ICE_STUN_URLS` é uma lista
/// separada por vírgula; só `stun:`/`stuns:` são aceitos (TURN tem credencial e vem só do CloudflareTurnService).
/// </summary>
public sealed class IceStunServers
{
    public static readonly IReadOnlyList<string> DefaultUrls = ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"];

    public IReadOnlyList<IceServerCredential> Servers { get; }

    public IceStunServers(IConfiguration configuration, ILogger<IceStunServers> logger)
    {
        var (urls, rejected) = Parse(configuration["ICE_STUN_URLS"]);
        if (rejected.Count > 0) logger.LogWarning("ICE_STUN_URLS ignorou {Count} entrada(s) que não são stun:/stuns: válidas.", rejected.Count);
        if (urls.Count == 0 && !string.IsNullOrWhiteSpace(configuration["ICE_STUN_URLS"])) logger.LogWarning("ICE_STUN_URLS não tem nenhuma URL válida; usando o STUN padrão.");
        Servers = (urls.Count > 0 ? urls : DefaultUrls).Select(url => new IceServerCredential([url])).ToArray();
    }

    /// <summary>Separa por vírgula, apara, descarta duplicadas e devolve à parte as entradas inválidas.</summary>
    public static (IReadOnlyList<string> Urls, IReadOnlyList<string> Rejected) Parse(string? raw)
    {
        var urls = new List<string>();
        var rejected = new List<string>();
        foreach (var entry in (raw ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (!IsValidStunUrl(entry)) { rejected.Add(entry); continue; }
            if (!urls.Contains(entry, StringComparer.OrdinalIgnoreCase)) urls.Add(entry);
        }
        return (urls, rejected);
    }

    /// <summary>`stun:host[:porta]` ou `stuns:host[:porta]` (RFC 7064), sem credencial, caminho, query nem espaço.</summary>
    public static bool IsValidStunUrl(string url)
    {
        var separator = url.IndexOf(':');
        if (separator <= 0) return false;
        var scheme = url[..separator];
        if (!scheme.Equals("stun", StringComparison.OrdinalIgnoreCase) && !scheme.Equals("stuns", StringComparison.OrdinalIgnoreCase)) return false;
        var authority = url[(separator + 1)..];
        if (authority.Length == 0 || authority.Any(c => char.IsWhiteSpace(c) || c is '/' or '?' or '#' or '@' or ',')) return false;
        var portSeparator = authority.LastIndexOf(':');
        var host = portSeparator >= 0 ? authority[..portSeparator] : authority;
        if (portSeparator >= 0 && (!int.TryParse(authority[(portSeparator + 1)..], out var port) || port is < 1 or > 65_535)) return false;
        return Uri.CheckHostName(host) is UriHostNameType.Dns or UriHostNameType.IPv4;
    }

    /// <summary>STUN configurado primeiro; dos servidores do TURN, tira as URLs STUN repetidas (a Cloudflare já devolve o dela).</summary>
    public IReadOnlyList<IceServerCredential> With(IReadOnlyList<IceServerCredential> turnServers)
    {
        var known = Servers.SelectMany(server => server.Urls).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var rest = turnServers
            .Select(server => server with { Urls = server.Urls.Where(url => !known.Contains(url)).ToArray() })
            .Where(server => server.Urls.Length > 0);
        return [.. Servers, .. rest];
    }
}

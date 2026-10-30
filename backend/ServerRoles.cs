namespace Circulo.Api;

/// Cargo já limpo e validado (nome 1–32, cor hex ou nenhuma, mostrar separado na lista de membros).
public sealed record ServerRoleValues(string Name, string? Color, bool Hoist);

/// Regras dos cargos de servidor (as "tags" de membro). Puras para serem testadas sem banco —
/// ver tests/backend/ServerRoleRulesTests.cs. Posição maior = cargo mais alto, como no Discord.
public static class ServerRoleRules
{
    public const int MaxNameLength = 32;
    public const int MaxRolesPerServer = 50;

    /// Mesmo critério do PATCH do perfil do servidor: o dono ou um administrador do Concord.
    public static bool CanManage(Guid ownerId, Guid userId, bool isAdmin) => isAdmin || (ownerId != Guid.Empty && ownerId == userId);

    /// Nome 1–32 depois do trim (sem quebra de linha), cor `#rrggbb` ou vazia (= sem cor). Devolve null quando algo é inválido.
    public static ServerRoleValues? Normalize(string? name, string? color, bool hoist)
    {
        var cleanName = name?.Trim() ?? "";
        if (cleanName.Length is < 1 or > MaxNameLength || cleanName.Any(char.IsControl)) return null;
        var cleanColor = string.IsNullOrWhiteSpace(color) ? null : color.Trim();
        if (cleanColor is not null && !ServerProfileRules.ValidAccent(cleanColor)) return null;
        return new ServerRoleValues(cleanName, cleanColor?.ToLowerInvariant(), hoist);
    }

    /// A nova ordem precisa conter exatamente os cargos existentes, sem repetir nenhum.
    public static bool ValidOrder(IReadOnlyList<Guid>? requested, IReadOnlyCollection<Guid> existing)
    {
        if (requested is null || requested.Count != existing.Count) return false;
        var seen = new HashSet<Guid>();
        foreach (var id in requested) if (!existing.Contains(id) || !seen.Add(id)) return false;
        return true;
    }

    /// Ordem pedida do mais alto para o mais baixo → posições n, n−1, …, 1.
    public static IReadOnlyDictionary<Guid, int> PositionsFor(IReadOnlyList<Guid> ordered) =>
        ordered.Select((id, index) => (id, position: ordered.Count - index)).ToDictionary(item => item.id, item => item.position);
}

using System.IO;

namespace Concord.Desktop.Configuration;

/// <summary>
/// Pasta de dados do app em <c>%LocalAppData%</c>: perfil do WebView2 (login, cookies, preferências da
/// página), tema da tela de início e trace de captura. Até 2026-11-09 era <c>Concord</c>; agora é
/// <c>Dispeak</c>. <see cref="MigrateLegacy()"/> roda na abertura, antes de qualquer arquivo ser aberto,
/// e renomeia a pasta antiga inteira (mesmo volume: troca de nome atômica), então a sessão continua logada.
/// Se a troca falhar (arquivo preso por um processo antigo), o app segue usando a pasta antiga nesta
/// abertura e tenta de novo na próxima — nunca começa com um perfil vazio por causa disso.
/// </summary>
public static class AppDataFolder
{
    public const string FolderName = "Dispeak";
    public const string LegacyFolderName = "Concord";

    private static string LocalAppData => Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

    /// <summary>Pasta em uso: a nova, ou a antiga enquanto a migração não conseguiu terminar.</summary>
    public static string Root => Resolve(LocalAppData);

    public static void MigrateLegacy() => MigrateLegacy(LocalAppData);

    /// <summary>Move <c>Concord</c> para <c>Dispeak</c> se só a antiga existir. Devolve se moveu.</summary>
    public static bool MigrateLegacy(string localAppData)
    {
        var legacy = Path.Combine(localAppData, LegacyFolderName);
        var current = Path.Combine(localAppData, FolderName);
        if (Directory.Exists(current) || !Directory.Exists(legacy)) return false;
        try
        {
            Directory.Move(legacy, current);
            return true;
        }
        catch (IOException) { return false; /* arquivo preso: Resolve continua na pasta antiga e a próxima abertura tenta de novo */ }
        catch (UnauthorizedAccessException) { return false; /* idem */ }
    }

    public static string Resolve(string localAppData)
    {
        var current = Path.Combine(localAppData, FolderName);
        var legacy = Path.Combine(localAppData, LegacyFolderName);
        return !Directory.Exists(current) && Directory.Exists(legacy) ? legacy : current;
    }
}

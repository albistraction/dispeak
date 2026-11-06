namespace Concord.Desktop.Shell;

public enum TrayMenuCommand
{
    None = 0,
    Open = 1,
    ToggleMic = 2,
    ToggleOutput = 3,
    Exit = 4,
}

/// <summary>Uma linha do menu da bandeja. <see cref="Header"/>: a linha do logo (ativa, para o
/// logo não sair acinzentado como sai em item desabilitado; clicar nela abre o Concord).</summary>
public sealed record TrayMenuEntry(
    TrayMenuCommand Command,
    string Text,
    bool Enabled = true,
    bool Checked = false,
    bool Default = false,
    bool Separator = false,
    bool Header = false)
{
    public static readonly TrayMenuEntry Divider = new(TrayMenuCommand.None, "", Separator: true);
}

/// <summary>
/// O que o menu da bandeja mostra, separado do desenho (menu nativo do Windows em
/// <see cref="NativeTrayMenu"/>): cabeçalho com o logo, o nome e a versão; o estado
/// (transmitindo ou em execução); abrir; microfone e áudio como no app (só em chamada); sair.
/// </summary>
public static class TrayMenuModel
{
    public static IReadOnlyList<TrayMenuEntry> Build(bool capturing, bool inCall, string version, Bridge.ShellAudioStateRequest? audio)
    {
        var entries = new List<TrayMenuEntry>
        {
            new(TrayMenuCommand.Open, $"Concord  v{version}", Header: true),
            new(TrayMenuCommand.None, capturing ? "Transmitindo agora" : "Em execução", Enabled: false),
            TrayMenuEntry.Divider,
            new(TrayMenuCommand.Open, "Abrir o Concord", Default: true),
        };
        // Microfone e áudio só em chamada (fora dela não há o que silenciar) e só com o estado
        // da página em mãos (carregando ainda, não há o que alternar).
        if (inCall && audio is not null)
        {
            entries.Add(TrayMenuEntry.Divider);
            // Igual à barra do app: com o áudio desativado o microfone fica mudo e travado.
            entries.Add(new(TrayMenuCommand.ToggleMic, "Silenciar microfone", Enabled: !audio.OutputMuted, Checked: audio.MicMuted));
            entries.Add(new(TrayMenuCommand.ToggleOutput, "Desativar áudio", Checked: audio.OutputMuted));
        }
        entries.Add(TrayMenuEntry.Divider);
        entries.Add(new(TrayMenuCommand.Exit, "Sair do Concord"));
        return entries;
    }
}

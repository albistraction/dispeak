namespace Concord.Desktop.Shell;

/// <summary>
/// Quando o menu da bandeja fecha. Antes fechava em todo <c>Deactivated</c>, e a ativação
/// muda sem o usuário pedir: o painel de ícones ocultos da bandeja (Windows 11) fecha quando
/// o mouse sai e leva o primeiro plano, e o menu sumia só de tirar o mouse de cima. Agora,
/// como um menu de verdade (e o do Discord), ele fica aberto até:
/// <list type="bullet">
/// <item>um clique fora dele (gancho de mouse de baixo nível, <see cref="IsOutsideClick"/>);</item>
/// <item>Esc ou um item que fecha (Abrir, Sair);</item>
/// <item>o usuário ir para outro app pelo teclado (Alt+Tab, Win): <see cref="ShouldDismissOnDeactivate"/>.</item>
/// </list>
/// </summary>
public static class TrayMenuDismissal
{
    public const int WmLButtonDown = 0x0201;
    public const int WmRButtonDown = 0x0204;
    public const int WmMButtonDown = 0x0207;
    public const int WmXButtonDown = 0x020B;
    public const int WmNcLButtonDown = 0x00A1;

    public readonly record struct Rect(int Left, int Top, int Right, int Bottom)
    {
        public bool Contains(int x, int y) => x >= Left && x < Right && y >= Top && y < Bottom;
    }

    /// <summary>Botão apertado fora do retângulo do menu (pixels físicos, como o gancho entrega).</summary>
    public static bool IsOutsideClick(int message, int x, int y, Rect menu) =>
        (message is WmLButtonDown or WmRButtonDown or WmMButtonDown or WmXButtonDown or WmNcLButtonDown) && !menu.Contains(x, y);

    /// <summary>Janelas da própria bandeja/barra de tarefas: tomar o primeiro plano não é o usuário saindo.</summary>
    private static readonly HashSet<string> ShellTrayClasses = new(StringComparer.Ordinal)
    {
        "Shell_TrayWnd",                          // barra de tarefas principal
        "Shell_SecondaryTrayWnd",                 // barra de tarefas de outro monitor
        "NotifyIconOverflowWindow",               // ícones ocultos (Windows 10)
        "TopLevelWindowForOverflowXamlIsland",    // ícones ocultos (Windows 11)
        "Xaml_WindowedPopupClass",                // popups XAML da barra (Windows 11)
    };

    /// <summary>Perdeu a ativação: fecha só se foi para outro app de verdade. Clique fora já
    /// fecha pelo gancho; o que sobra aqui é troca pelo teclado.
    /// Sem janela em primeiro plano (transição do Windows) também não fecha.</summary>
    public static bool ShouldDismissOnDeactivate(bool foregroundIsOwnProcess, string? foregroundClass) =>
        !foregroundIsOwnProcess && !string.IsNullOrEmpty(foregroundClass) && !ShellTrayClasses.Contains(foregroundClass);
}

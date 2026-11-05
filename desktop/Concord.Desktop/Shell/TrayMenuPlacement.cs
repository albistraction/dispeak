namespace Concord.Desktop.Shell;

/// <summary>
/// Onde o menu da bandeja abre, em pixels físicos: como o menu nativo do
/// Windows, encostado no cursor e crescendo para cima/esquerda (a bandeja fica
/// embaixo à direita), mas virando para o outro lado quando não cabe — barra
/// de tarefas no topo ou à esquerda — e sempre dentro da área de trabalho.
/// </summary>
public static class TrayMenuPlacement
{
    public readonly record struct Box(int Left, int Top, int Width, int Height)
    {
        public int Right => Left + Width;
        public int Bottom => Top + Height;
    }

    public static (int Left, int Top) Compute(int cursorX, int cursorY, int menuWidth, int menuHeight, Box workArea)
    {
        var left = cursorX - menuWidth >= workArea.Left ? cursorX - menuWidth : cursorX;
        var top = cursorY - menuHeight >= workArea.Top ? cursorY - menuHeight : cursorY;
        left = Math.Clamp(left, workArea.Left, Math.Max(workArea.Left, workArea.Right - menuWidth));
        top = Math.Clamp(top, workArea.Top, Math.Max(workArea.Top, workArea.Bottom - menuHeight));
        return (left, top);
    }
}

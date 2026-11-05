using Concord.Desktop.Shell;
using Xunit;

namespace Concord.Desktop.Tests;

/// <summary>
/// O menu da bandeja fechava só de tirar o mouse de cima: o painel de ícones ocultos do
/// Windows 11 fecha e leva o primeiro plano, e todo Deactivated fechava o menu.
/// </summary>
public class TrayMenuDismissalTests
{
    private static readonly TrayMenuDismissal.Rect Menu = new(100, 100, 300, 400);

    [Theory]
    [InlineData("TopLevelWindowForOverflowXamlIsland")] // ícones ocultos (Windows 11)
    [InlineData("NotifyIconOverflowWindow")]            // ícones ocultos (Windows 10)
    [InlineData("Shell_TrayWnd")]
    [InlineData("Shell_SecondaryTrayWnd")]
    [InlineData("Xaml_WindowedPopupClass")]
    public void ShellTrayTakingForeground_KeepsMenuOpen(string foregroundClass) =>
        Assert.False(TrayMenuDismissal.ShouldDismissOnDeactivate(foregroundIsOwnProcess: false, foregroundClass));

    [Fact]
    public void NoForegroundWindow_KeepsMenuOpen()
    {
        Assert.False(TrayMenuDismissal.ShouldDismissOnDeactivate(false, null));
        Assert.False(TrayMenuDismissal.ShouldDismissOnDeactivate(false, ""));
    }

    [Fact]
    public void OwnWindowTakingForeground_KeepsMenuOpen() =>
        Assert.False(TrayMenuDismissal.ShouldDismissOnDeactivate(foregroundIsOwnProcess: true, "HwndWrapper[Concord.Desktop;;]"));

    [Fact]
    public void AltTabToAnotherApp_ClosesMenu() =>
        Assert.True(TrayMenuDismissal.ShouldDismissOnDeactivate(foregroundIsOwnProcess: false, "Chrome_WidgetWin_1"));

    [Theory]
    [InlineData(TrayMenuDismissal.WmLButtonDown)]
    [InlineData(TrayMenuDismissal.WmRButtonDown)]
    [InlineData(TrayMenuDismissal.WmMButtonDown)]
    [InlineData(TrayMenuDismissal.WmXButtonDown)]
    [InlineData(TrayMenuDismissal.WmNcLButtonDown)]
    public void ClickOutside_ClosesMenu(int message) =>
        Assert.True(TrayMenuDismissal.IsOutsideClick(message, 50, 50, Menu));

    [Fact]
    public void ClickInside_KeepsMenuOpen() =>
        Assert.False(TrayMenuDismissal.IsOutsideClick(TrayMenuDismissal.WmLButtonDown, 150, 200, Menu));

    [Theory]
    [InlineData(0x0200)] // WM_MOUSEMOVE: tirar o mouse de cima não fecha
    [InlineData(0x0202)] // WM_LBUTTONUP
    [InlineData(0x020A)] // WM_MOUSEWHEEL
    public void MovingOrReleasingOutside_KeepsMenuOpen(int message) =>
        Assert.False(TrayMenuDismissal.IsOutsideClick(message, 50, 50, Menu));

    [Fact]
    public void MenuEdges_RightAndBottomAreOutside()
    {
        Assert.False(TrayMenuDismissal.IsOutsideClick(TrayMenuDismissal.WmLButtonDown, 100, 100, Menu));
        Assert.True(TrayMenuDismissal.IsOutsideClick(TrayMenuDismissal.WmLButtonDown, 300, 200, Menu));
        Assert.True(TrayMenuDismissal.IsOutsideClick(TrayMenuDismissal.WmLButtonDown, 200, 400, Menu));
    }
}

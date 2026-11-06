using Concord.Desktop.Bridge;
using Concord.Desktop.Shell;
using Xunit;

namespace Concord.Desktop.Tests;

/// <summary>O que o menu nativo da bandeja mostra: identidade (logo, nome, versão), estado e comandos.</summary>
public class TrayMenuModelTests
{
    private static IReadOnlyList<TrayMenuEntry> Items(IReadOnlyList<TrayMenuEntry> entries) => entries.Where(entry => !entry.Separator).ToList();

    [Fact]
    public void Header_ShowsLogoNameAndVersion_AndOpensConcord()
    {
        var header = TrayMenuModel.Build(false, false, "1.0.18", null)[0];
        Assert.True(header.Header);
        Assert.Equal("Concord  v1.0.18", header.Text);
        // Ativo: item desabilitado acinzenta o logo no menu nativo.
        Assert.True(header.Enabled);
        Assert.Equal(TrayMenuCommand.Open, header.Command);
    }

    [Theory]
    [InlineData(true, "Transmitindo agora")]
    [InlineData(false, "Em execução")]
    public void Status_IsInformativeOnly(bool capturing, string text)
    {
        var status = TrayMenuModel.Build(capturing, false, "1.0.18", null)[1];
        Assert.Equal(text, status.Text);
        Assert.False(status.Enabled);
        Assert.Equal(TrayMenuCommand.None, status.Command);
    }

    [Fact]
    public void WithoutPageAudioState_NoToggles()
    {
        var commands = Items(TrayMenuModel.Build(false, true, "1.0.18", null)).Select(entry => entry.Command);
        Assert.DoesNotContain(TrayMenuCommand.ToggleMic, commands);
        Assert.DoesNotContain(TrayMenuCommand.ToggleOutput, commands);
    }

    [Fact]
    public void OutsideACall_NoToggles()
    {
        var entries = TrayMenuModel.Build(false, false, "1.0.18", new ShellAudioStateRequest(false, false));
        var commands = entries.Select(entry => entry.Command);
        Assert.DoesNotContain(TrayMenuCommand.ToggleMic, commands);
        Assert.DoesNotContain(TrayMenuCommand.ToggleOutput, commands);
        for (var i = 1; i < entries.Count; i++) Assert.False(entries[i].Separator && entries[i - 1].Separator);
    }

    [Fact]
    public void Toggles_ReflectPageState()
    {
        var items = Items(TrayMenuModel.Build(false, true, "1.0.18", new ShellAudioStateRequest(MicMuted: true, OutputMuted: false)));
        var mic = items.Single(entry => entry.Command == TrayMenuCommand.ToggleMic);
        var output = items.Single(entry => entry.Command == TrayMenuCommand.ToggleOutput);
        Assert.True(mic.Checked);
        Assert.True(mic.Enabled);
        Assert.False(output.Checked);
    }

    [Fact]
    public void OutputMuted_LocksMicrophone_LikeTheAppBar()
    {
        var items = Items(TrayMenuModel.Build(false, true, "1.0.18", new ShellAudioStateRequest(MicMuted: true, OutputMuted: true)));
        Assert.False(items.Single(entry => entry.Command == TrayMenuCommand.ToggleMic).Enabled);
        Assert.True(items.Single(entry => entry.Command == TrayMenuCommand.ToggleOutput).Checked);
    }

    [Fact]
    public void OpenIsTheDefault_AndExitIsLast()
    {
        var entries = TrayMenuModel.Build(true, true, "1.0.18", new ShellAudioStateRequest(false, false));
        Assert.Equal(TrayMenuCommand.Open, entries.Single(entry => entry.Default).Command);
        Assert.Equal(TrayMenuCommand.Exit, entries[^1].Command);
        Assert.Equal("Sair do Concord", entries[^1].Text);
        // Separadores nunca colados nem nas pontas.
        for (var i = 1; i < entries.Count; i++) Assert.False(entries[i].Separator && entries[i - 1].Separator);
        Assert.False(entries[0].Separator);
        Assert.False(entries[^1].Separator);
    }
}

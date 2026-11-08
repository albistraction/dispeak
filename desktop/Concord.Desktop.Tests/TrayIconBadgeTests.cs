using Concord.Desktop.Bridge;
using Concord.Desktop.Shell;
using Xunit;

namespace Concord.Desktop.Tests;

public class TrayIconBadgeTests
{
    [Theory]
    [InlineData(false, false, true, TrayIconBadge.Speaking)]
    [InlineData(false, false, false, TrayIconBadge.None)]
    [InlineData(true, false, false, TrayIconBadge.MicMuted)]
    [InlineData(true, true, false, TrayIconBadge.Deafened)]
    [InlineData(false, true, true, TrayIconBadge.Deafened)]
    public void Resolve_InCall_FollowsVoiceState(bool micMuted, bool outputMuted, bool speaking, TrayIconBadge expected) =>
        Assert.Equal(expected, TrayIconBadges.Resolve(inCall: true, new ShellAudioStateRequest(micMuted, outputMuted, speaking)));

    [Fact]
    public void Resolve_OutsideACallOrWithoutState_ShowsTheCleanIcon()
    {
        Assert.Equal(TrayIconBadge.None, TrayIconBadges.Resolve(inCall: false, new ShellAudioStateRequest(true, true, true)));
        Assert.Equal(TrayIconBadge.None, TrayIconBadges.Resolve(inCall: true, null));
    }

    [Fact]
    public void Tooltip_DescribesCaptureAndVoice()
    {
        Assert.Equal("Dispeak", TrayIconBadges.Tooltip(false, false, null));
        Assert.Equal("Dispeak — transmitindo · microfone mudo", TrayIconBadges.Tooltip(true, true, new ShellAudioStateRequest(true, false)));
        Assert.Equal("Dispeak · áudio desativado", TrayIconBadges.Tooltip(false, true, new ShellAudioStateRequest(true, true)));
        Assert.Equal("Dispeak · em chamada", TrayIconBadges.Tooltip(false, true, new ShellAudioStateRequest(false, false, true)));
    }
}

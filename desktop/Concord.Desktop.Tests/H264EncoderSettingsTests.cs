using Concord.Desktop.Encoding;
using Xunit;

namespace Concord.Desktop.Tests;

public class H264EncoderSettingsTests
{
    [Theory]
    [InlineData(H264Profile.ConstrainedBaseline, new uint[] { 256, 66 })]
    [InlineData(H264Profile.Main, new uint[] { 77 })]
    [InlineData(H264Profile.High, new uint[] { 100 })]
    public void MfProfileCandidates_MapToCodecApiValuesInOrder(H264Profile profile, uint[] expected)
    {
        Assert.Equal(expected, H264Profiles.MfProfileCandidates(profile));
    }

    [Fact]
    public void ProfileNames_RoundTrip()
    {
        foreach (var profile in H264Profiles.All) Assert.Equal(profile, H264Profiles.Parse(H264Profiles.Name(profile)));
        Assert.Null(H264Profiles.Parse("baseline"));
        Assert.Null(H264Profiles.Parse(null));
    }

    [Fact]
    public void SpsMatches_RequiresConstraintSet1ForConstrainedBaseline()
    {
        Assert.True(H264Profiles.SpsMatches(H264Profile.ConstrainedBaseline, 66, 0xC0));
        Assert.False(H264Profiles.SpsMatches(H264Profile.ConstrainedBaseline, 66, 0x80)); // baseline sem constraint_set1
        Assert.True(H264Profiles.SpsMatches(H264Profile.Main, 77, 0x00));
        Assert.True(H264Profiles.SpsMatches(H264Profile.High, 100, 0x00));
        Assert.False(H264Profiles.SpsMatches(H264Profile.High, 77, 0x00));
    }

    [Theory]
    [InlineData(1280, 720, 30, 4_000_000u, H264Profile.ConstrainedBaseline, 31u)]
    [InlineData(1920, 1080, 30, 8_000_000u, H264Profile.High, 40u)]
    [InlineData(1920, 1080, 30, 30_000_000u, H264Profile.Main, 41u)]  // bitrate acima do 4.0
    [InlineData(1920, 1080, 60, 8_000_000u, H264Profile.High, 42u)]
    [InlineData(2560, 1440, 60, 12_000_000u, H264Profile.High, 51u)]
    [InlineData(3840, 2160, 60, 20_000_000u, H264Profile.High, 52u)]
    public void Level_IsTheSmallestThatFitsSizeRateAndBitrate(int width, int height, int fps, uint bitrate, H264Profile profile, uint expected)
    {
        Assert.Equal(expected, new H264EncoderSettings(width, height, fps, bitrate, profile).Level);
    }

    [Fact]
    public void Level_HighProfileGetsTheLargerBitrateCeiling()
    {
        // 22 Mbps em 1080p30: passa do 4.0 no main (20 Mbps), cabe no 4.0 do high (25 Mbps).
        Assert.Equal(41u, H264Levels.Minimum(1920, 1080, 30, 22_000_000, H264Profile.Main));
        Assert.Equal(40u, H264Levels.Minimum(1920, 1080, 30, 22_000_000, H264Profile.High));
    }

    [Theory]
    [InlineData(6_000_000u, 60, 12_500u)]  // um quadro de bits, em bytes
    [InlineData(6_000_000u, 30, 25_000u)]
    [InlineData(100_000u, 60, 4_096u)]     // piso
    public void VbvBuffer_IsOneFrameOfBitsInBytes(uint bitrate, int fps, uint expected)
    {
        Assert.Equal(expected, H264EncoderSettings.VbvBufferBytesFor(bitrate, fps));
    }

    [Fact]
    public void VbvBuffer_FollowsRuntimeBitrateChange()
    {
        var settings = new H264EncoderSettings(1920, 1080, 60, 6_000_000, H264Profile.High);
        Assert.Equal(24_000u, (settings with { BitrateBps = 11_520_000 }).VbvBufferBytes);
    }

    [Fact]
    public void FrameDuration_IsIn100NanosecondUnits()
    {
        Assert.Equal(166_666, new H264EncoderSettings(1920, 1080, 60, 6_000_000, H264Profile.High).FrameDurationHns);
    }

    [Theory]
    [InlineData(1921, 1080)]
    [InlineData(8, 8)]
    [InlineData(8192, 4320)]
    public void Validate_RejectsSizesTheEncoderCannotTake(int width, int height)
    {
        Assert.Throws<ArgumentException>(() => new H264EncoderSettings(width, height, 30, 6_000_000, H264Profile.High).Validate());
    }

    [Fact]
    public void Validate_RejectsTinyBitrate()
    {
        Assert.Throws<ArgumentException>(() => new H264EncoderSettings(1280, 720, 30, 10_000, H264Profile.High).Validate());
    }
}

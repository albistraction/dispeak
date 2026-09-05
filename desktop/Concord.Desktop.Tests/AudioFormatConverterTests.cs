using Concord.Desktop.Capture;
using Xunit;

namespace Concord.Desktop.Tests;

public class AudioFormatConverterTests
{
    [Fact]
    public void Convert_PassesThroughAlreadyStereo48k()
    {
        float[] source = [0.1f, -0.1f, 0.2f, -0.2f];
        var result = AudioFormatConverter.Convert(source, sourceChannels: 2, sourceSampleRate: 48_000);
        Assert.Equal(source, result);
    }

    [Fact]
    public void Convert_DuplicatesMonoIntoBothChannels()
    {
        float[] source = [0.5f, -0.25f];
        var result = AudioFormatConverter.Convert(source, sourceChannels: 1, sourceSampleRate: 48_000);
        Assert.Equal([0.5f, 0.5f, -0.25f, -0.25f], result);
    }

    [Fact]
    public void Convert_ResamplesToTargetFrameCountApproximately()
    {
        var source = new float[2 * 44_100]; // 1s estéreo a 44.1kHz
        var result = AudioFormatConverter.Convert(source, sourceChannels: 2, sourceSampleRate: 44_100);
        var resultFrames = result.Length / 2;
        Assert.InRange(resultFrames, 47_900, 48_100);
    }

    [Fact]
    public void RootMeanSquare_IsZeroForSilence() =>
        Assert.Equal(0, AudioFormatConverter.RootMeanSquare(new float[100]));

    [Fact]
    public void RootMeanSquare_IsOneForFullScaleConstant() =>
        Assert.Equal(1.0, AudioFormatConverter.RootMeanSquare([1f, 1f, 1f, 1f]), 3);
}

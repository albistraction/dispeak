using Concord.Desktop.Encoding;
using Xunit;

namespace Concord.Desktop.Tests;

public class H264AnnexBTests
{
    // SPS (constrained baseline 42 e0 1f), PPS e uma fatia IDR, com códigos de 4 e 3 bytes.
    private static readonly byte[] Sps = [0x67, 0x42, 0xE0, 0x1F, 0xAB, 0xCD];
    private static readonly byte[] Pps = [0x68, 0xCE, 0x3C, 0x80];
    private static readonly byte[] IdrSlice = [0x65, 0x88, 0x84, 0x00, 0x33];
    private static readonly byte[] PSlice = [0x41, 0x9A, 0x02];

    private static byte[] AnnexB(params byte[][] nals)
    {
        var bytes = new List<byte>();
        for (var i = 0; i < nals.Length; i++)
        {
            bytes.AddRange(i % 2 == 0 ? [0, 0, 0, 1] : new byte[] { 0, 0, 1 });
            bytes.AddRange(nals[i]);
        }
        return [.. bytes];
    }

    [Fact]
    public void ParseNals_FindsEveryNalWithItsTypeAndExactBounds()
    {
        var data = AnnexB(Sps, Pps, IdrSlice);

        var nals = H264AnnexB.ParseNals(data);

        Assert.Equal([7, 8, 5], nals.Select(nal => nal.Type));
        Assert.Equal(Sps, data.AsSpan(nals[0].Offset, nals[0].Length).ToArray());
        Assert.Equal(Pps, data.AsSpan(nals[1].Offset, nals[1].Length).ToArray());
        // O 0x00 no meio da fatia IDR não é código de início e fica dentro da NAL.
        Assert.Equal(IdrSlice, data.AsSpan(nals[2].Offset, nals[2].Length).ToArray());
    }

    [Fact]
    public void ParseNals_IgnoresLeadingGarbageAndTrailingZeros()
    {
        byte[] data = [0xFF, 0xEE, 0, 0, 1, 0x41, 0x9A, 0, 0, 0, 0, 1, 0x41, 0x01, 0, 0];

        var nals = H264AnnexB.ParseNals(data);

        Assert.Equal(2, nals.Count);
        Assert.Equal(2, nals[0].Length); // os zeros antes do próximo código não entram
        Assert.Equal(2, nals[1].Length); // trailing_zero_8bits no fim também não
    }

    [Fact]
    public void ParseNals_WithoutStartCode_ReturnsNothing()
    {
        Assert.Empty(H264AnnexB.ParseNals([0x65, 0x88, 0x84]));
        Assert.Empty(H264AnnexB.ParseNals([]));
    }

    [Fact]
    public void IsIdrAndParameterSets_AreDetectedFromNalTypes()
    {
        var keyframe = AnnexB(Sps, Pps, IdrSlice);
        var delta = AnnexB(PSlice);

        Assert.True(H264AnnexB.IsIdr(keyframe));
        Assert.True(H264AnnexB.HasParameterSets(keyframe));
        Assert.False(H264AnnexB.IsIdr(delta));
        Assert.False(H264AnnexB.HasParameterSets(delta));
        Assert.False(H264AnnexB.HasParameterSets(AnnexB(Sps, IdrSlice))); // falta a PPS
    }

    [Fact]
    public void ReadSpsProfile_ReturnsProfileConstraintsAndLevel()
    {
        Assert.Equal((66, 0xE0, 0x1F), H264AnnexB.ReadSpsProfile(AnnexB(Sps, Pps, IdrSlice)));
        Assert.Null(H264AnnexB.ReadSpsProfile(AnnexB(PSlice)));
    }

    [Fact]
    public void EnsureParameterSets_PrependsSequenceHeaderOnlyToIdrWithoutThem()
    {
        var header = AnnexB(Sps, Pps);
        var bareIdr = AnnexB(IdrSlice);

        var fixedIdr = H264AnnexB.EnsureParameterSets(bareIdr, header);

        Assert.Equal([7, 8, 5], H264AnnexB.ParseNals(fixedIdr).Select(nal => nal.Type));
        var complete = AnnexB(Sps, Pps, IdrSlice);
        Assert.Same(complete, H264AnnexB.EnsureParameterSets(complete, header));
        var delta = AnnexB(PSlice);
        Assert.Same(delta, H264AnnexB.EnsureParameterSets(delta, header));
        Assert.Same(bareIdr, H264AnnexB.EnsureParameterSets(bareIdr, []));
    }

    [Fact]
    public void EnsureParameterSets_AddsStartCodeToRawSequenceHeader()
    {
        var fixedIdr = H264AnnexB.EnsureParameterSets(AnnexB(IdrSlice), Sps);

        Assert.Equal([7, 5], H264AnnexB.ParseNals(fixedIdr).Select(nal => nal.Type));
        Assert.Equal([0, 0, 0, 1, 0x67], fixedIdr[..5]);
    }
}

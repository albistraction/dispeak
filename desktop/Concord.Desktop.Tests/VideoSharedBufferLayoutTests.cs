using System.Buffers.Binary;
using System.Text.Json;
using Concord.Desktop.Bridge;
using Xunit;

namespace Concord.Desktop.Tests;

/// <summary>Contrato com app/desktop-capture-video.ts (tests/desktop-capture-video.test.mjs
/// confere os mesmos offsets do lado JS).</summary>
public class VideoSharedBufferLayoutTests
{
    private static byte[] NewBuffer(int slotBytes)
    {
        var buffer = new byte[VideoSharedBufferLayout.TotalBytesFor(slotBytes)];
        VideoSharedBufferLayout.Initialize(buffer);
        return buffer;
    }

    private static int Meta(int slot) => VideoSharedBufferLayout.SlotMetadataOffset + slot * VideoSharedBufferLayout.SlotMetadataBytes;

    [Fact]
    public void Initialize_WritesVersionAndSlotCount()
    {
        var buffer = NewBuffer(64);
        Assert.Equal(0u, BinaryPrimitives.ReadUInt32LittleEndian(buffer.AsSpan(0)));
        Assert.Equal(2, BinaryPrimitives.ReadInt32LittleEndian(buffer.AsSpan(4)));
        Assert.Equal(3, BinaryPrimitives.ReadInt32LittleEndian(buffer.AsSpan(8)));
        Assert.True(VideoSharedBufferLayout.HeaderBytes >= Meta(VideoSharedBufferLayout.SlotCount));
    }

    [Fact]
    public void WriteFrame_GoesToSlotNModSlotCountWithBeginEndAndMetadata()
    {
        var slotBytes = VideoSharedBufferLayout.SlotBytesFor(2 * 8 * 2);
        var buffer = NewBuffer(slotBytes);
        var pixels = Enumerable.Range(1, 32).Select(value => (byte)value).ToArray(); // 2x2, stride 16 (8 de padding por linha)

        for (var frame = 1u; frame <= 4; frame++)
            VideoSharedBufferLayout.WriteFrame(buffer, slotBytes, frame, 2, 2, 16, 1000 * frame, pixels);

        // O quadro 4 cai no slot 1 (4 % 3); o 3 continua intacto no slot 0.
        Assert.Equal(4u, BinaryPrimitives.ReadUInt32LittleEndian(buffer.AsSpan(0)));
        var meta = Meta(1);
        Assert.Equal(4u, BinaryPrimitives.ReadUInt32LittleEndian(buffer.AsSpan(meta)));
        Assert.Equal(4u, BinaryPrimitives.ReadUInt32LittleEndian(buffer.AsSpan(meta + 4)));
        Assert.Equal(2, BinaryPrimitives.ReadInt32LittleEndian(buffer.AsSpan(meta + 8)));
        Assert.Equal(2, BinaryPrimitives.ReadInt32LittleEndian(buffer.AsSpan(meta + 12)));
        Assert.Equal(16, BinaryPrimitives.ReadInt32LittleEndian(buffer.AsSpan(meta + 16)));
        Assert.Equal(4000L, BinaryPrimitives.ReadInt64LittleEndian(buffer.AsSpan(meta + 24)));
        Assert.Equal(pixels, buffer.AsSpan(VideoSharedBufferLayout.PixelOffset(1, slotBytes), pixels.Length).ToArray());
        Assert.Equal(3u, BinaryPrimitives.ReadUInt32LittleEndian(buffer.AsSpan(Meta(0) + 4)));
    }

    [Fact]
    public void WriteFrame_NeverTouchesTheSlotOfThePreviousFrame()
    {
        // Sem tearing: enquanto o JS copia o quadro n, o nativo escreve n+1 em outro slot.
        var slotBytes = VideoSharedBufferLayout.SlotBytesFor(16);
        var buffer = NewBuffer(slotBytes);
        VideoSharedBufferLayout.WriteFrame(buffer, slotBytes, 1, 2, 2, 8, 1, Enumerable.Repeat((byte)0xAA, 16).ToArray());
        var previous = buffer.AsSpan(VideoSharedBufferLayout.PixelOffset(1, slotBytes), 16).ToArray();

        VideoSharedBufferLayout.WriteFrame(buffer, slotBytes, 2, 2, 2, 8, 2, Enumerable.Repeat((byte)0x55, 16).ToArray());

        Assert.Equal(previous, buffer.AsSpan(VideoSharedBufferLayout.PixelOffset(1, slotBytes), 16).ToArray());
        Assert.NotEqual(VideoSharedBufferLayout.SlotFor(1), VideoSharedBufferLayout.SlotFor(2));
    }

    [Theory]
    [InlineData(1920, 1080, 7680 * 1080, 7680)]   // pitch == largura·4
    [InlineData(1366, 768, 5632 * 768, 5632)]     // pitch alinhado do driver (> 1366·4 = 5464)
    [InlineData(2, 2, 16, 8)]
    public void StrideOf_InfersRowPitchFromLength(int width, int height, int length, int expected)
    {
        Assert.Equal(expected, VideoSharedBufferLayout.StrideOf(width, height, length));
    }

    [Theory]
    [InlineData(1920, 1080, 7680 * 1080 - 1)] // não fecha em linhas inteiras
    [InlineData(1920, 1080, 7000 * 1080)]     // linha menor que largura·4
    [InlineData(0, 1080, 7680)]
    public void StrideOf_RejectsInconsistentFrames(int width, int height, int length)
    {
        Assert.Null(VideoSharedBufferLayout.StrideOf(width, height, length));
    }

    [Fact]
    public void AdditionalData_DescribesSlotsAndOmitsLegacyCapacityField()
    {
        var slotBytes = VideoSharedBufferLayout.SlotBytesFor(1920 * 1080 * 4);
        using var json = JsonDocument.Parse(VideoSharedBufferLayout.AdditionalDataJson(slotBytes));
        var root = json.RootElement;
        Assert.Equal("video", root.GetProperty("kind").GetString());
        Assert.Equal(2, root.GetProperty("version").GetInt32());
        Assert.Equal(VideoSharedBufferLayout.HeaderBytes, root.GetProperty("headerBytes").GetInt32());
        Assert.Equal(3, root.GetProperty("slotCount").GetInt32());
        Assert.Equal(slotBytes, root.GetProperty("slotBytes").GetInt32());
        Assert.Equal(VideoSharedBufferLayout.TotalBytesFor(slotBytes), root.GetProperty("totalBytes").GetInt32());
        // Uma página antiga (versão 1) só aceita buffer com capacityBytes: sem ele, ignora em vez de ler lixo.
        Assert.False(root.TryGetProperty("capacityBytes", out _));
        Assert.Equal(0, slotBytes % 64);
        Assert.True(slotBytes >= 1920 * 1080 * 4);
    }
}

using Concord.Desktop.Bridge;
using Xunit;

namespace Concord.Desktop.Tests;

public class ShellAudioStateTests
{
    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public void Validate_AcceptsBooleanAudioState(bool micMuted, bool outputMuted)
    {
        var json = "{\"type\":\"shell.audioState\",\"payload\":{\"micMuted\":" + (micMuted ? "true" : "false") + ",\"outputMuted\":" + (outputMuted ? "true" : "false") + "}}";

        var result = NativeMessageValidator.Validate(json);

        Assert.True(result.IsValid);
        Assert.Equal(NativeMessageType.ShellAudioState, result.Type);
        Assert.Equal(new ShellAudioStateRequest(micMuted, outputMuted), result.ShellAudioState);
    }

    [Theory]
    [InlineData("""{"type":"shell.audioState","payload":{"micMuted":true}}""")]
    [InlineData("""{"type":"shell.audioState","payload":{"micMuted":"true","outputMuted":false}}""")]
    [InlineData("""{"type":"shell.audioState","payload":{"micMuted":true,"outputMuted":0}}""")]
    public void Validate_RejectsAnythingButTwoBooleans(string json) =>
        Assert.Equal(MessageRejectionReason.InvalidField, NativeMessageValidator.Validate(json).Rejection);

    [Fact]
    public void Validate_RejectsAudioStateWithoutPayload() =>
        Assert.Equal(MessageRejectionReason.MissingField, NativeMessageValidator.Validate("""{"type":"shell.audioState"}""").Rejection);

    [Fact]
    public void AudioCommand_IsNativeToWebOnly()
    {
        // A página nunca manda comando de áudio para o nativo — só o contrário.
        Assert.DoesNotContain(NativeMessageType.ShellAudioCommand, NativeMessageTypeNames.InboundFromWeb);
        Assert.Equal(MessageRejectionReason.NotInboundType,
            NativeMessageValidator.Validate("""{"type":"shell.audioCommand","payload":{"action":"toggleMic"}}""").Rejection);
    }
}

public class ShellAudioStateSpeakingTests
{
    [Fact]
    public void Validate_SpeakingIsOptionalButBooleanWhenPresent()
    {
        Assert.False(NativeMessageValidator.Validate("""{"type":"shell.audioState","payload":{"micMuted":false,"outputMuted":false}}""").ShellAudioState!.Speaking);
        Assert.True(NativeMessageValidator.Validate("""{"type":"shell.audioState","payload":{"micMuted":false,"outputMuted":false,"speaking":true}}""").ShellAudioState!.Speaking);
        Assert.Equal(MessageRejectionReason.InvalidField,
            NativeMessageValidator.Validate("""{"type":"shell.audioState","payload":{"micMuted":false,"outputMuted":false,"speaking":"sim"}}""").Rejection);
    }
}

using Concord.Desktop.Bridge;
using Xunit;

namespace Concord.Desktop.Tests;

public class ShellCallStateTests
{
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Validate_AcceptsBooleanCallState(bool inCall)
    {
        var result = NativeMessageValidator.Validate("""{"type":"shell.callState","payload":{"inCall":""" + (inCall ? "true" : "false") + "}}");

        Assert.True(result.IsValid);
        Assert.Equal(NativeMessageType.ShellCallState, result.Type);
        Assert.Equal(inCall, result.ShellCallState!.InCall);
    }

    [Theory]
    [InlineData("""{"type":"shell.callState","payload":{"inCall":"true"}}""")]
    [InlineData("""{"type":"shell.callState","payload":{"inCall":1}}""")]
    [InlineData("""{"type":"shell.callState","payload":{}}""")]
    public void Validate_RejectsAnythingButABoolean(string json) =>
        Assert.Equal(MessageRejectionReason.InvalidField, NativeMessageValidator.Validate(json).Rejection);

    [Fact]
    public void CallState_IsAcceptedFromTheWeb() =>
        Assert.Contains(NativeMessageType.ShellCallState, NativeMessageTypeNames.InboundFromWeb);
}

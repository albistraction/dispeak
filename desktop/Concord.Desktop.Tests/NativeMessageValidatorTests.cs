using Concord.Desktop.Bridge;
using Xunit;

namespace Concord.Desktop.Tests;

public class NativeMessageValidatorTests
{
    [Fact]
    public void Validate_AcceptsWellFormedCaptureStart()
    {
        var result = NativeMessageValidator.Validate("""{"type":"capture.start","payload":{"processId":4242,"windowHandle":123456}}""");
        Assert.True(result.IsValid);
        Assert.Equal(NativeMessageType.CaptureStart, result.Type);
        Assert.Equal(4242, result.CaptureStart!.ProcessId);
        Assert.Equal(123456, result.CaptureStart!.WindowHandle);
    }

    [Fact]
    public void Validate_AcceptsNativeReadyWithoutPayload()
    {
        var result = NativeMessageValidator.Validate("""{"type":"native.ready","payload":{}}""");
        Assert.True(result.IsValid);
        Assert.Equal(NativeMessageType.NativeReady, result.Type);
    }

    [Theory]
    [InlineData("""{"type":"capture.start","payload":{}}""")] // sem processId
    [InlineData("""{"type":"capture.start","payload":{"processId":-1}}""")] // negativo
    [InlineData("""{"type":"capture.start","payload":{"processId":"4242"}}""")] // string em vez de número
    [InlineData("""{"type":"capture.start","payload":{"processId":4242,"windowHandle":-5}}""")]
    public void Validate_RejectsInvalidCaptureStartFields(string json) =>
        Assert.Equal(MessageRejectionReason.InvalidField, NativeMessageValidator.Validate(json).Rejection);

    [Fact]
    public void Validate_RejectsMessagesFromNativeToWebDirection()
    {
        // capture.state só deveria sair do native para a web; se chegar do
        // lado web isso é sinal de página comprometida tentando forjar estado.
        var result = NativeMessageValidator.Validate("""{"type":"capture.state","payload":{"state":"Capturing"}}""");
        Assert.Equal(MessageRejectionReason.NotInboundType, result.Rejection);
    }

    [Fact]
    public void Validate_RejectsUnknownType() =>
        Assert.Equal(MessageRejectionReason.UnknownType, NativeMessageValidator.Validate("""{"type":"capture.doAnything","payload":{}}""").Rejection);

    [Fact]
    public void Validate_RejectsMalformedJson() =>
        Assert.Equal(MessageRejectionReason.NotJsonObject, NativeMessageValidator.Validate("not json at all").Rejection);

    [Fact]
    public void Validate_RejectsOversizedMessage()
    {
        var hugePayload = new string('a', NativeMessageValidator.MaxMessageBytes + 1);
        var json = "{\"type\":\"native.ready\",\"payload\":{\"junk\":\"" + hugePayload + "\"}}";
        Assert.Equal(MessageRejectionReason.TooLarge, NativeMessageValidator.Validate(json).Rejection);
    }

    [Fact]
    public void RateLimiter_BlocksBurstsBeyondCapacityWithinTheSameWindow()
    {
        var now = DateTimeOffset.UtcNow;
        var limiter = new NativeMessageRateLimiter(capacityPerWindow: 3, window: TimeSpan.FromSeconds(1), clock: () => now);

        Assert.True(limiter.TryConsume(NativeMessageType.CaptureStart));
        Assert.True(limiter.TryConsume(NativeMessageType.CaptureStart));
        Assert.True(limiter.TryConsume(NativeMessageType.CaptureStart));
        Assert.False(limiter.TryConsume(NativeMessageType.CaptureStart));

        now = now.AddSeconds(1.1);
        Assert.True(limiter.TryConsume(NativeMessageType.CaptureStart));
    }

    [Fact]
    public void RateLimiter_TracksEachMessageTypeIndependently()
    {
        var limiter = new NativeMessageRateLimiter(capacityPerWindow: 1);
        Assert.True(limiter.TryConsume(NativeMessageType.CaptureStart));
        Assert.False(limiter.TryConsume(NativeMessageType.CaptureStart));
        Assert.True(limiter.TryConsume(NativeMessageType.CaptureStop));
    }
}

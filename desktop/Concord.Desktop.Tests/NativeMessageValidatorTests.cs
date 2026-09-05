using Concord.Desktop.Bridge;
using Xunit;

namespace Concord.Desktop.Tests;

public class NativeMessageValidatorTests
{
    [Fact]
    public void Validate_AcceptsWellFormedWindowCaptureStart()
    {
        var result = NativeMessageValidator.Validate("""{"type":"capture.start","payload":{"kind":"window","processId":4242,"windowHandle":123456}}""");
        Assert.True(result.IsValid);
        Assert.Equal(NativeMessageType.CaptureStart, result.Type);
        Assert.Equal("window", result.CaptureStart!.Kind);
        Assert.Equal(4242, result.CaptureStart!.ProcessId);
        Assert.Equal(123456, result.CaptureStart!.WindowHandle);
        Assert.Equal(1080, result.CaptureStart!.Quality); // default quando o payload não escolhe
        Assert.Equal(30, result.CaptureStart!.Fps);
    }

    [Theory]
    [InlineData(480)]
    [InlineData(720)]
    [InlineData(1080)]
    public void Validate_AcceptsOnlyTheQualityOptionsTheModalOffers(int quality)
    {
        var json = """{"type":"capture.start","payload":{"kind":"window","processId":1,"windowHandle":1,"quality":""" + quality + "}}";
        var result = NativeMessageValidator.Validate(json);
        Assert.True(result.IsValid);
        Assert.Equal(quality, result.CaptureStart!.Quality);
    }

    [Fact]
    public void Validate_RejectsArbitraryQualityValue() =>
        Assert.Equal(MessageRejectionReason.InvalidField, NativeMessageValidator.Validate(
            """{"type":"capture.start","payload":{"kind":"window","processId":1,"windowHandle":1,"quality":900}}""").Rejection);

    [Theory]
    [InlineData(15)]
    [InlineData(30)]
    [InlineData(60)]
    public void Validate_AcceptsOnlyTheFpsOptionsTheModalOffers(int fps)
    {
        var json = """{"type":"capture.start","payload":{"kind":"window","processId":1,"windowHandle":1,"fps":""" + fps + "}}";
        var result = NativeMessageValidator.Validate(json);
        Assert.True(result.IsValid);
        Assert.Equal(fps, result.CaptureStart!.Fps);
    }

    [Fact]
    public void Validate_RejectsArbitraryFpsValue() =>
        Assert.Equal(MessageRejectionReason.InvalidField, NativeMessageValidator.Validate(
            """{"type":"capture.start","payload":{"kind":"window","processId":1,"windowHandle":1,"fps":24}}""").Rejection);

    [Fact]
    public void Validate_AcceptsScreenCaptureStartWithoutProcessId()
    {
        var result = NativeMessageValidator.Validate("""{"type":"capture.start","payload":{"kind":"screen","windowHandle":987}}""");
        Assert.True(result.IsValid);
        Assert.Equal("screen", result.CaptureStart!.Kind);
        Assert.Equal(0, result.CaptureStart!.ProcessId);
        Assert.Equal(987, result.CaptureStart!.WindowHandle);
    }

    [Fact]
    public void Validate_RejectsUnknownCaptureKind() =>
        Assert.Equal(MessageRejectionReason.InvalidField, NativeMessageValidator.Validate(
            """{"type":"capture.start","payload":{"kind":"desktop","windowHandle":1}}""").Rejection);

    [Fact]
    public void Validate_AcceptsNativeReadyWithoutPayload()
    {
        var result = NativeMessageValidator.Validate("""{"type":"native.ready","payload":{}}""");
        Assert.True(result.IsValid);
        Assert.Equal(NativeMessageType.NativeReady, result.Type);
    }

    [Theory]
    [InlineData("""{"type":"capture.start","payload":{}}""")] // sem kind
    [InlineData("""{"type":"capture.start","payload":{"kind":"window","windowHandle":1}}""")] // window sem processId
    [InlineData("""{"type":"capture.start","payload":{"kind":"window","processId":-1,"windowHandle":1}}""")] // negativo
    [InlineData("""{"type":"capture.start","payload":{"kind":"window","processId":"4242","windowHandle":1}}""")] // string em vez de número
    [InlineData("""{"type":"capture.start","payload":{"kind":"window","processId":4242,"windowHandle":-5}}""")] // handle negativo
    [InlineData("""{"type":"capture.start","payload":{"kind":"screen"}}""")] // screen sem windowHandle (aqui é o HMONITOR)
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

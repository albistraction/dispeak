using System.IO;
using Concord.Desktop.Encoding;
using Xunit;

namespace Concord.Desktop.Tests;

public sealed class EncoderProbeCacheTests : IDisposable
{
    private readonly string _folder = Path.Combine(Path.GetTempPath(), "dispeak-probe-" + Guid.NewGuid().ToString("N"));
    private string CachePath => Path.Combine(_folder, "encoder-probe.json");

    private static AdapterIdentity Adapter(string driver = "32.0.15.6094", long luid = 0x1234) =>
        new(luid, 0x10DE, 0x1F82, 0x13F11043, 0xA1, driver, "NVIDIA GeForce GTX 1650");

    private static EncoderProbeResult Ok() => new()
    {
        Ok = true,
        MftName = "NVIDIA H.264 Encoder MFT",
        Vendor = "VEN_10DE",
        AdapterLuid = 0x1234,
        Profiles = ["constrained-baseline", "main", "high"],
        FramesEncoded = 90,
        ProbedAt = new DateTimeOffset(2026, 11, 9, 12, 0, 0, TimeSpan.Zero),
    };

    public void Dispose()
    {
        if (Directory.Exists(_folder)) Directory.Delete(_folder, recursive: true);
    }

    [Fact]
    public void Key_UsesHardwareAndDriverButNotTheLuid()
    {
        // O LUID muda a cada boot; o cache precisa sobreviver a ele e cair com driver novo.
        Assert.Equal("10DE:1F82:13F11043:A1:32.0.15.6094", Adapter().CacheKey);
        Assert.Equal(Adapter(luid: 1).CacheKey, Adapter(luid: 2).CacheKey);
        Assert.NotEqual(Adapter("32.0.15.6094").CacheKey, Adapter("32.0.15.6590").CacheKey);
    }

    [Fact]
    public void FormatDriverVersion_SplitsFourSixteenBitFields()
    {
        var umd = (32L << 48) | (0L << 32) | (15L << 16) | 6094L;
        Assert.Equal("32.0.15.6094", EncoderProbeCache.FormatDriverVersion(umd));
    }

    [Fact]
    public void Serialize_RoundTripsAsOneCamelCaseJsonLine()
    {
        var json = EncoderProbeCache.Serialize(Ok());

        Assert.DoesNotContain('\n', json);
        Assert.Contains("\"mftName\":\"NVIDIA H.264 Encoder MFT\"", json);
        Assert.DoesNotContain("\"error\"", json); // null fica de fora
        var back = EncoderProbeCache.Deserialize(json)!;
        Assert.True(back.Ok);
        Assert.Equal(["constrained-baseline", "main", "high"], back.Profiles);
        Assert.Equal(EncoderProbeCache.ProbeVersion, back.ProbeVersion);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("isto não é json")]
    public void Deserialize_GarbageIsNull(string? text)
    {
        Assert.Null(EncoderProbeCache.Deserialize(text));
    }

    [Fact]
    public void StoreThenLoad_KeepsOneEntryPerAdapterAndDriver()
    {
        EncoderProbeCache.Store(CachePath, Adapter(), Ok());
        EncoderProbeCache.Store(CachePath, Adapter("33.0.0.1"), new EncoderProbeResult { Error = "a sonda não respondeu em 10 s" });

        var entries = EncoderProbeCache.Load(CachePath);

        Assert.Equal(2, entries.Count);
        Assert.True(EncoderProbeCache.TryGet(entries, Adapter(luid: 999))!.Ok); // outro boot, mesmo hardware e driver
        Assert.False(EncoderProbeCache.TryGet(entries, Adapter("33.0.0.1"))!.Ok); // falha também fica em cache
        Assert.Null(EncoderProbeCache.TryGet(entries, Adapter("34.0.0.0")));      // driver novo: sondar de novo
        Assert.False(File.Exists(CachePath + ".tmp"));
    }

    [Fact]
    public void TryGet_IgnoresResultFromAnOlderProbeVersion()
    {
        EncoderProbeCache.Store(CachePath, Adapter(), Ok() with { ProbeVersion = EncoderProbeCache.ProbeVersion - 1 });

        Assert.Null(EncoderProbeCache.TryGet(EncoderProbeCache.Load(CachePath), Adapter()));
    }

    [Fact]
    public void Load_MissingOrCorruptFileIsEmpty()
    {
        Assert.Empty(EncoderProbeCache.Load(CachePath));
        Directory.CreateDirectory(_folder);
        File.WriteAllText(CachePath, "{ quebrado");
        Assert.Empty(EncoderProbeCache.Load(CachePath));
    }

    [Fact]
    public async Task GetOrProbe_CachedResultIsReturnedWithoutRunningTheChild()
    {
        EncoderProbeCache.Store(CachePath, Adapter(), Ok());

        var result = await EncoderProbe.GetOrProbeAsync(Adapter(luid: 77), CachePath, executable: null, TimeSpan.FromSeconds(1));

        Assert.True(result.Ok);
        Assert.Equal("NVIDIA H.264 Encoder MFT", result.MftName);
    }

    [Fact]
    public async Task GetOrProbe_ChildThatCannotStart_IsReportedButNotCached()
    {
        var missing = Path.Combine(_folder, "nao-existe.exe");

        var result = await EncoderProbe.GetOrProbeAsync(Adapter(), CachePath, missing, TimeSpan.FromSeconds(1));

        Assert.False(result.Ok);
        Assert.StartsWith("não foi possível iniciar a sonda", result.Error);
        Assert.Null(EncoderProbeCache.TryGet(EncoderProbeCache.Load(CachePath), Adapter())); // não é veredito sobre o driver
    }

    [Fact]
    public void ProbeInvocation_IsRecognizedOnlyAsTheFirstArgument()
    {
        Assert.True(EncoderProbe.IsProbeInvocation(["Concord.Desktop.exe", "--probe-encoder"]));
        Assert.False(EncoderProbe.IsProbeInvocation(["Concord.Desktop.exe"]));
        Assert.False(EncoderProbe.IsProbeInvocation(["Concord.Desktop.exe", "--outra", "--probe-encoder"]));
        Assert.Equal(123456789L, EncoderProbe.ParseLuidArgument(["x", "--probe-encoder", "123456789"]));
        Assert.Null(EncoderProbe.ParseLuidArgument(["x", "--probe-encoder"]));
        Assert.Null(EncoderProbe.ParseLuidArgument(["x", "--probe-encoder", "abc"]));
    }
}

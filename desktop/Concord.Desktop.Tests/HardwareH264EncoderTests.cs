using Concord.Desktop.Encoding;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Xunit;
using Xunit.Abstractions;

namespace Concord.Desktop.Tests;

/// <summary>
/// Codifica de verdade no MFT de hardware de cada adaptador da máquina (como o
/// <c>GpuFrameProcessorTests</c>): primeiro quadro IDR com SPS/PPS, horários preservados,
/// IDR sob pedido e troca de bitrate em execução. Adaptador sem encoder H.264 de hardware
/// (ou máquina sem GPU, como o CI) só registra "NÃO VERIFICADO" na saída — o encoder é
/// opcional por desenho e o fallback é de quem chama.
/// </summary>
public class HardwareH264EncoderTests(ITestOutputHelper output)
{
    private const int Width = 640;
    private const int Height = 360;
    private static readonly FeatureLevel[] FeatureLevels = [FeatureLevel.Level_11_1, FeatureLevel.Level_11_0];

    [Fact]
    public void EncodesAnnexBWithIdrOnDemand_OnEveryHardwareAdapter()
    {
        var verified = 0;
        foreach (var device in HardwareVideoDevices())
        {
            using (device)
            {
                HardwareH264Encoder encoder;
                try { encoder = HardwareH264Encoder.Create(device, new H264EncoderSettings(Width, Height, 30, 2_000_000, H264Profile.ConstrainedBaseline), output.WriteLine); }
                catch (NotSupportedException ex) { output.WriteLine($"NÃO VERIFICADO neste adaptador: {ex.Message}"); continue; }
                using (encoder) AssertEncodes(device, encoder);
                verified++;
            }
        }
        if (verified == 0) output.WriteLine("NÃO VERIFICADO: nenhum adaptador com encoder H.264 de hardware nesta máquina.");
    }

    /// <summary>A sonda de verdade: o executável do app em modo <c>--probe-encoder</c>, num
    /// processo filho, com o resultado em cache.</summary>
    [Fact]
    public async Task ProbeChildProcess_ReportsAndCachesTheResult()
    {
        var executable = Path.ChangeExtension(typeof(EncoderProbe).Assembly.Location, ".exe");
        if (!File.Exists(executable)) { output.WriteLine($"NÃO VERIFICADO: {executable} não está na saída do teste."); return; }
        AdapterIdentity adapter;
        using (var device = HardwareVideoDevices().FirstOrDefault())
        {
            if (device is null) { output.WriteLine("NÃO VERIFICADO: sem adaptador de hardware."); return; }
            adapter = EncoderProbe.IdentityOf(device);
        }
        var folder = Path.Combine(Path.GetTempPath(), "dispeak-probe-" + Guid.NewGuid().ToString("N"));
        var cache = Path.Combine(folder, "encoder-probe.json");
        try
        {
            var result = await EncoderProbe.GetOrProbeAsync(adapter, cache, executable, TimeSpan.FromSeconds(15));

            output.WriteLine(EncoderProbeCache.Serialize(result));
            Assert.Equal(adapter.Luid, result.AdapterLuid);
            Assert.Equal(result.Ok, result.Profiles.Count > 0);
            Assert.Equal(EncoderProbeCache.Serialize(result), EncoderProbeCache.Serialize(EncoderProbeCache.TryGet(EncoderProbeCache.Load(cache), adapter)!));
        }
        finally { if (Directory.Exists(folder)) Directory.Delete(folder, recursive: true); }
    }

    private void AssertEncodes(ID3D11Device device, HardwareH264Encoder encoder)
    {
        var units = new List<EncodedAccessUnit>();
        using var source = CreateFrame(device);
        encoder.AccessUnitEncoded += unit => { lock (units) units.Add(unit); };
        Exception? failure = null;
        encoder.Failed += ex => failure = ex;

        var frameMicros = 1_000_000L / 30;
        var timestamps = new List<long>();
        for (var frame = 0; frame < 60 && failure is null; frame++)
        {
            if (frame == 30) encoder.RequestKeyframe();
            if (frame == 40) encoder.SetBitrate(3_000_000);
            var timestamp = 1_000_000 + frame * frameMicros;
            if (WaitUntil(() => encoder.Encode(source, timestamp), TimeSpan.FromSeconds(1))) timestamps.Add(timestamp);
            Thread.Sleep(5);
        }
        WaitUntil(() => { lock (units) return units.Count >= timestamps.Count - 2; }, TimeSpan.FromSeconds(3));

        Assert.Null(failure);
        EncodedAccessUnit[] got;
        lock (units) got = [.. units];
        output.WriteLine($"{encoder.MftName}: {timestamps.Count} quadros entregues, {got.Length} codificados, {got.Count(unit => unit.IsIdr)} IDR, {got.Sum(unit => unit.Data.Length) / 1024} KiB.");
        Assert.True(got.Length >= timestamps.Count / 2, "o encoder devolveu poucos quadros");
        Assert.True(got[0].IsIdr, "o primeiro quadro precisa ser IDR");
        Assert.True(H264AnnexB.HasParameterSets(got[0].Data), "o primeiro IDR precisa trazer SPS e PPS");
        Assert.All(got, unit => Assert.NotEmpty(H264AnnexB.ParseNals(unit.Data)));
        Assert.All(got, unit => Assert.Contains(unit.CaptureTimestampMicros, timestamps));
        Assert.Equal(got.Select(unit => unit.Sequence).Order(), got.Select(unit => unit.Sequence));
        // Saída na ordem de captura = sem quadros B (o WebRTC não aceita reordenação).
        Assert.Equal(got.Select(unit => unit.CaptureTimestampMicros).Order(), got.Select(unit => unit.CaptureTimestampMicros));
        Assert.All(got, unit => Assert.Equal((Width, Height), (unit.Width, unit.Height)));
        // GOP infinito: além do primeiro, só o IDR pedido no quadro 30 (com folga de alguns quadros).
        Assert.Contains(got, unit => unit.IsIdr && unit.CaptureTimestampMicros >= 1_000_000 + 30 * frameMicros);
        if (H264AnnexB.ReadSpsProfile(got[0].Data) is { } sps) output.WriteLine($"SPS: profile_idc {sps.ProfileIdc}, flags 0x{sps.ConstraintFlags:X2}, level_idc {sps.LevelIdc}.");
    }

    private static bool WaitUntil(Func<bool> condition, TimeSpan timeout)
    {
        var deadline = DateTime.UtcNow + timeout;
        while (!condition())
        {
            if (DateTime.UtcNow > deadline) return false;
            Thread.Sleep(2);
        }
        return true;
    }

    private static unsafe ID3D11Texture2D CreateFrame(ID3D11Device device)
    {
        var pixels = new byte[Width * Height * 3 / 2];
        for (var y = 0; y < Height; y++)
            for (var x = 0; x < Width; x++)
                pixels[y * Width + x] = (byte)(16 + (x * 3 + y) % 220);
        Array.Fill(pixels, (byte)128, Width * Height, Width * Height / 2);
        fixed (byte* data = pixels)
        {
            return device.CreateTexture2D(new Texture2DDescription
            {
                Width = Width,
                Height = Height,
                MipLevels = 1,
                ArraySize = 1,
                Format = Format.NV12,
                SampleDescription = new SampleDescription(1, 0),
                Usage = ResourceUsage.Default,
                BindFlags = BindFlags.ShaderResource,
            }, new SubresourceData(data, Width));
        }
    }

    private IEnumerable<ID3D11Device> HardwareVideoDevices()
    {
        using var factory = DXGI.CreateDXGIFactory1<IDXGIFactory1>();
        for (uint index = 0; factory.EnumAdapters1(index, out var adapter).Success; index++)
        {
            using (adapter)
            {
                if ((adapter.Description1.Flags & AdapterFlags.Software) != 0 || adapter.Description1.VendorId == 0x1414) continue;
                if (D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport | DeviceCreationFlags.VideoSupport, FeatureLevels, out ID3D11Device? device).Failure) continue;
                output.WriteLine($"Adaptador: {adapter.Description1.Description}");
                yield return device!;
            }
        }
    }
}

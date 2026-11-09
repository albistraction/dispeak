using System.Diagnostics;
using System.IO;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;

namespace Concord.Desktop.Encoding;

/// <summary>
/// Sonda do encoder de hardware (ADR 0005). O próprio executável roda com
/// <c>--probe-encoder [luid]</c> num processo filho, sem janela: cria um device no
/// adaptador, ativa o MFT em cada perfil, codifica ~30 quadros NV12 sintéticos e imprime
/// uma linha de JSON (<see cref="EncoderProbeResult"/>). Driver que trava ou derruba o
/// processo leva só o filho; o pai (<see cref="GetOrProbeAsync"/>) espera com tempo
/// limite e guarda o resultado em cache por adaptador e versão de driver.
/// </summary>
public static class EncoderProbe
{
    public const string Argument = "--probe-encoder";
    public static readonly TimeSpan ChildTimeout = TimeSpan.FromSeconds(10);
    private const int ProbeFrames = 30;
    // Teto por perfil (3 perfis cabem nos 10 s do filho com folga para criar o device).
    private static readonly TimeSpan ProfileTimeout = TimeSpan.FromSeconds(2.5);

    private static TimeSpan Remaining(Stopwatch deadline) => ProfileTimeout - deadline.Elapsed is { Ticks: > 0 } left ? left : TimeSpan.Zero;

    public static bool IsProbeInvocation(IReadOnlyList<string> args) => args.Count > 1 && args[1] == Argument;

    /// <summary>LUID pedido na linha de comando (decimal), ou null para o primeiro adaptador de hardware.</summary>
    internal static long? ParseLuidArgument(IReadOnlyList<string> args) =>
        args.Count > 2 && long.TryParse(args[2], System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out var luid) ? luid : null;

    // ---------------------------------------------------------------- processo filho

    /// <summary>Corpo do processo filho. Roda numa thread MTA própria (o MFT assíncrono
    /// dispara eventos de outras threads; a thread principal do WPF é STA). Devolve o
    /// código de saída: 0 sonda ok, 1 sonda sem encoder utilizável.</summary>
    public static int RunChild(IReadOnlyList<string> args, TextWriter output)
    {
        EncoderProbeResult result = new() { Error = "a sonda não rodou", ProbedAt = DateTimeOffset.UtcNow };
        var thread = new Thread(() =>
        {
            try { result = Probe(ParseLuidArgument(args)); }
            catch (Exception ex) { result = new EncoderProbeResult { Error = $"{ex.GetType().Name}: {ex.Message}", ProbedAt = DateTimeOffset.UtcNow }; }
        })
        { IsBackground = true, Name = "Dispeak: sonda do encoder" };
        thread.SetApartmentState(ApartmentState.MTA);
        thread.Start();
        thread.Join();
        output.WriteLine(EncoderProbeCache.Serialize(result));
        output.Flush();
        return result.Ok ? 0 : 1;
    }

    private static EncoderProbeResult Probe(long? luid)
    {
        using var factory = DXGI.CreateDXGIFactory1<IDXGIFactory1>();
        using var adapter = FindAdapter(factory, luid) ?? throw new NotSupportedException(luid is null ? "nenhum adaptador de vídeo de hardware." : $"adaptador {luid} não encontrado.");
        var identity = IdentityOf(adapter);
        var levels = new[] { FeatureLevel.Level_11_1, FeatureLevel.Level_11_0 };
        // Mesmas flags do device da captura (Direct3D11Interop): é nele que o encoder vai rodar.
        D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport | DeviceCreationFlags.VideoSupport, levels, out ID3D11Device? device).CheckError();
        using (device)
        {
            var profiles = new List<string>();
            var frames = 0;
            string? mftName = null, vendor = null, lastError = null;
            using var source = CreateSyntheticNv12(device!, 1280, 720);
            foreach (var profile in H264Profiles.All)
            {
                try
                {
                    var (encoded, name, vendorId, matched) = EncodeProfile(device!, source, profile);
                    frames += encoded;
                    mftName ??= name;
                    vendor ??= string.IsNullOrEmpty(vendorId) ? $"VEN_{identity.VendorId:X4}" : vendorId;
                    if (matched) profiles.Add(H264Profiles.Name(profile));
                    else lastError = $"perfil {H264Profiles.Name(profile)}: SPS não confere com o pedido";
                }
                catch (Exception ex) { lastError = $"perfil {H264Profiles.Name(profile)}: {ex.Message}"; }
            }
            return new EncoderProbeResult
            {
                Ok = profiles.Count > 0,
                MftName = mftName,
                Vendor = vendor ?? $"VEN_{identity.VendorId:X4}",
                AdapterLuid = identity.Luid,
                AdapterDescription = identity.Description,
                DriverVersion = identity.DriverVersion,
                Profiles = profiles,
                FramesEncoded = frames,
                Error = profiles.Count > 0 ? null : lastError,
                ProbedAt = DateTimeOffset.UtcNow,
            };
        }
    }

    private static (int Frames, string Name, string VendorId, bool ProfileMatched) EncodeProfile(ID3D11Device device, ID3D11Texture2D source, H264Profile profile)
    {
        var settings = new H264EncoderSettings(1280, 720, 30, 4_000_000, profile);
        using var encoder = HardwareH264Encoder.Create(device, settings);
        var frames = 0;
        (int ProfileIdc, int Constraints, int Level)? sps = null;
        Exception? failure = null;
        using var gotIdr = new ManualResetEventSlim(false);
        encoder.AccessUnitEncoded += unit =>
        {
            Interlocked.Increment(ref frames);
            if (unit.IsIdr && sps is null) { sps = H264AnnexB.ReadSpsProfile(unit.Data); gotIdr.Set(); }
        };
        encoder.Failed += ex => { failure = ex; gotIdr.Set(); };
        var deadline = Stopwatch.StartNew();
        var submitted = 0;
        while (submitted < ProbeFrames && deadline.Elapsed < ProfileTimeout && failure is null)
        {
            // Pausa curta entre quadros: o encoder guarda só o quadro mais novo na fila, então
            // empurrar sem pausa substituiria a maioria antes de o MFT pedir entrada.
            if (encoder.Encode(source, submitted * settings.FrameDurationHns / 10)) submitted++;
            Thread.Sleep(5);
        }
        gotIdr.Wait(Remaining(deadline));
        while (Volatile.Read(ref frames) < submitted - 2 && deadline.Elapsed < ProfileTimeout && failure is null) Thread.Sleep(5);
        if (failure is not null) throw failure;
        if (sps is not { } read) throw new NotSupportedException("nenhum IDR com SPS saiu do encoder.");
        return (frames, encoder.MftName, encoder.HardwareVendorId, H264Profiles.SpsMatches(profile, read.ProfileIdc, read.Constraints));
    }

    /// <summary>Quadro NV12 com degradê no Y e croma neutro — conteúdo suficiente para o
    /// encoder não otimizar tudo para um bloco só.</summary>
    private static ID3D11Texture2D CreateSyntheticNv12(ID3D11Device device, int width, int height)
    {
        var pixels = new byte[width * height * 3 / 2];
        for (var y = 0; y < height; y++)
            for (var x = 0; x < width; x++)
                pixels[y * width + x] = (byte)(16 + (x + y) % 220);
        Array.Fill(pixels, (byte)128, width * height, width * height / 2);
        unsafe
        {
            fixed (byte* data = pixels)
            {
                return device.CreateTexture2D(new Texture2DDescription
                {
                    Width = (uint)width,
                    Height = (uint)height,
                    MipLevels = 1,
                    ArraySize = 1,
                    Format = Format.NV12,
                    SampleDescription = new SampleDescription(1, 0),
                    Usage = ResourceUsage.Default,
                    BindFlags = BindFlags.ShaderResource,
                }, new SubresourceData(data, (uint)width));
            }
        }
    }

    private static IDXGIAdapter1? FindAdapter(IDXGIFactory1 factory, long? luid)
    {
        for (var index = 0u; factory.EnumAdapters1(index, out var adapter).Success; index++)
        {
            var description = adapter.Description1;
            var software = (description.Flags & AdapterFlags.Software) != 0;
            if (luid is { } wanted ? HardwareH264Encoder.LuidToInt64(description.Luid) == wanted : !software) return adapter;
            adapter.Dispose();
        }
        return null;
    }

    public static AdapterIdentity IdentityOf(IDXGIAdapter adapter)
    {
        var description = adapter.Description;
        var driver = adapter.CheckInterfaceSupport(typeof(IDXGIDevice), out long userModeVersion) ? EncoderProbeCache.FormatDriverVersion(userModeVersion) : "desconhecida";
        return new AdapterIdentity(HardwareH264Encoder.LuidToInt64(description.Luid), description.VendorId, description.DeviceId, description.SubsystemId, description.Revision, driver, description.Description);
    }

    public static AdapterIdentity IdentityOf(ID3D11Device device)
    {
        using var dxgiDevice = device.QueryInterface<IDXGIDevice>();
        using var adapter = dxgiDevice.GetAdapter();
        return IdentityOf(adapter);
    }

    // ---------------------------------------------------------------- processo pai

    /// <summary>
    /// Resultado da sonda para o adaptador: do cache (<paramref name="cachePath"/>) se já
    /// sondado com este driver, senão roda o filho com <see cref="ChildTimeout"/> e guarda.
    /// Nunca lança: falha vira <see cref="EncoderProbeResult.Ok"/> = false com o motivo.
    /// </summary>
    public static Task<EncoderProbeResult> GetOrProbeAsync(AdapterIdentity adapter, string cachePath, CancellationToken cancellationToken = default) =>
        GetOrProbeAsync(adapter, cachePath, Environment.ProcessPath, ChildTimeout, cancellationToken);

    internal static async Task<EncoderProbeResult> GetOrProbeAsync(AdapterIdentity adapter, string cachePath, string? executable, TimeSpan timeout, CancellationToken cancellationToken = default)
    {
        if (EncoderProbeCache.TryGet(EncoderProbeCache.Load(cachePath), adapter) is { } cached) return cached;
        var (result, ran) = await RunChildProcessAsync(adapter, executable, timeout, cancellationToken).ConfigureAwait(false);
        // Só o que o filho rodou é veredito sobre o driver: sem executável ou interrompido por nós, sonda de novo da próxima vez.
        if (!ran || cancellationToken.IsCancellationRequested) return result;
        try { EncoderProbeCache.Store(cachePath, adapter, result); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        return result;
    }

    private static async Task<(EncoderProbeResult Result, bool Ran)> RunChildProcessAsync(AdapterIdentity adapter, string? executable, TimeSpan timeout, CancellationToken cancellationToken)
    {
        EncoderProbeResult Failure(string error) => new() { Error = error, AdapterLuid = adapter.Luid, AdapterDescription = adapter.Description, DriverVersion = adapter.DriverVersion, ProbedAt = DateTimeOffset.UtcNow };
        if (string.IsNullOrEmpty(executable)) return (Failure("caminho do executável desconhecido"), false);
        var start = new ProcessStartInfo(executable)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        start.ArgumentList.Add(Argument);
        start.ArgumentList.Add(adapter.Luid.ToString(System.Globalization.CultureInfo.InvariantCulture));
        Process? started;
        try { started = Process.Start(start); }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException) { return (Failure($"não foi possível iniciar a sonda ({ex.Message})"), false); }
        if (started is null) return (Failure("não foi possível iniciar a sonda"), false);
        using var process = started;
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(timeout);
        var stdout = process.StandardOutput.ReadToEndAsync(limit.Token);
        _ = process.StandardError.ReadToEndAsync(limit.Token);
        try { await process.WaitForExitAsync(limit.Token).ConfigureAwait(false); }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch { }
            return (Failure($"a sonda não respondeu em {timeout.TotalSeconds:0} s"), true);
        }
        string text;
        try { text = await stdout.ConfigureAwait(false); } catch (OperationCanceledException) { text = ""; }
        var lastLine = text.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).LastOrDefault();
        return (EncoderProbeCache.Deserialize(lastLine) ?? Failure($"a sonda terminou com código 0x{process.ExitCode:X8} sem resultado"), true);
    }
}

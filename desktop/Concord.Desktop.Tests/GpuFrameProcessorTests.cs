using System.Runtime.InteropServices;
using Concord.Desktop.Bridge;
using Concord.Desktop.Capture;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Xunit;
using Xunit.Abstractions;

namespace Concord.Desktop.Tests;

/// <summary>
/// Converte um quadro BGRA conhecido (blocos branco, preto, vermelho, verde e
/// azul) para NV12 no video processor e confere Y/U/V contra BT.709 de faixa
/// limitada. Pega o erro de cor clássico: matriz BT.601 (o padrão do video
/// processor para saída YCbCr) ou faixa completa (imagem lavada/estourada).
/// O WARP (rasterizador por software) não tem video processor: o
/// <c>ID3D11VideoDevice</c> dá E_NOINTERFACE e ele recusa até a flag
/// <c>VideoSupport</c>. Então a conversão roda no adaptador de hardware padrão
/// da máquina de quem testa; sem um, o teste registra isso na saída e não
/// confere nada. No WARP fica só o que não depende do video processor: o
/// fallback (o <c>Ensure</c> lança e o engine volta para BGRA).
/// </summary>
public class GpuFrameProcessorTests(ITestOutputHelper output)
{
    private const int Block = 16;
    private const int Width = Block * 5;
    private const int Height = Block;

    // (B, G, R) da entrada e (Y, Cb, Cr) esperados, BT.709 faixa limitada:
    // Y = 16 + 219·(0,2126 R + 0,7152 G + 0,0722 B); Cb/Cr = 128 + 224·(…)/1,8556 ou /1,5748.
    private static readonly (byte B, byte G, byte R, int Y, int U, int V)[] Blocks =
    [
        (255, 255, 255, 235, 128, 128), // branco
        (0, 0, 0, 16, 128, 128),        // preto
        (0, 0, 255, 63, 102, 240),      // vermelho
        (0, 255, 0, 173, 42, 26),       // verde
        (255, 0, 0, 32, 240, 118),      // azul
    ];

    private const int Tolerance = 3;

    [Fact]
    public void Nv12OnHardware_MatchesBt709LimitedRange()
    {
        // Cada adaptador tem o próprio driver de video processor (GPU híbrida:
        // a captura usa o adaptador do monitor, que pode ser a integrada).
        var adapters = 0;
        foreach (var device in HardwareVideoDevices())
            using (device) { AssertBt709LimitedRange(device); adapters++; }
        if (adapters == 0) output.WriteLine("NÃO VERIFICADO: sem adaptador de hardware com video processor nesta máquina.");
    }

    private void AssertBt709LimitedRange(ID3D11Device device)
    {
        var context = device.ImmediateContext;
        using var source = CreateSourceTexture(device);
        using var processor = new GpuFrameProcessor(device, context);

        Assert.True(processor.Ensure(source.Description, Width, Height, Format.NV12, 30));
        Assert.False(processor.Ensure(source.Description, Width, Height, Format.NV12, 30)); // mesmo tamanho: reaproveita
        processor.Process(source, 0, 0, Width, Height);

        var (y, uv, stride) = ReadNv12(device, context, processor.OutputTexture!);
        Assert.True(stride >= Width);
        for (var block = 0; block < Blocks.Length; block++)
        {
            var expected = Blocks[block];
            var x = block * Block + Block / 2; // centro do bloco, longe da borda de crominância
            var row = Height / 2;
            Assert.InRange(y[row * stride + x], expected.Y - Tolerance, expected.Y + Tolerance);
            var chroma = row / 2 * stride + x / 2 * 2;
            Assert.InRange(uv[chroma], expected.U - Tolerance, expected.U + Tolerance);
            Assert.InRange(uv[chroma + 1], expected.V - Tolerance, expected.V + Tolerance);
        }
    }

    [Fact]
    public void Nv12OnHardware_CropsTheSourceRect()
    {
        // Recorte de janela: só os blocos vermelho e verde (x de 32 a 64) viram o quadro inteiro.
        using var device = HardwareVideoDeviceOrNull();
        if (device is null) return;
        var context = device.ImmediateContext;
        using var source = CreateSourceTexture(device);
        using var processor = new GpuFrameProcessor(device, context);

        processor.Ensure(source.Description, Block * 2, Height, Format.NV12, 30);
        processor.Process(source, Block * 2, 0, Block * 2, Height);

        var (y, _, stride) = ReadNv12(device, context, processor.OutputTexture!);
        Assert.InRange(y[Height / 2 * stride + Block / 2], 63 - Tolerance, 63 + Tolerance);
        Assert.InRange(y[Height / 2 * stride + Block + Block / 2], 173 - Tolerance, 173 + Tolerance);
    }

    [Fact]
    public void Ensure_RejectsOddNv12Dimensions()
    {
        using var device = CreateWarpDevice();
        using var source = CreateSourceTexture(device);
        using var processor = new GpuFrameProcessor(device, device.ImmediateContext);
        Assert.Throws<ArgumentException>(() => processor.Ensure(source.Description, Width - 1, Height, Format.NV12, 30));
    }

    [Fact]
    public void Ensure_ThrowsOnDeviceWithoutVideoProcessor_SoTheEngineFallsBackToBgra()
    {
        using var device = CreateWarpDevice();
        using (var probe = device.QueryInterfaceOrNull<ID3D11VideoDevice>())
            if (probe is not null) { output.WriteLine("Este WARP tem video processor; nada a conferir aqui."); return; }
        using var source = CreateSourceTexture(device);
        using var processor = new GpuFrameProcessor(device, device.ImmediateContext);
        // O engine trata qualquer exceção do caminho NV12 como "indisponível" e segue em BGRA.
        Assert.ThrowsAny<Exception>(() => processor.Ensure(source.Description, Width, Height, Format.NV12, 30));
    }

    [Fact]
    public void Nv12FromProcessor_FitsTheSharedBufferLayout()
    {
        // O que o engine publica (pitch do Map, altura·3/2 linhas) precisa
        // passar pelo StrideOf da ponte com o mesmo pitch.
        using var device = HardwareVideoDeviceOrNull();
        if (device is null) return;
        var context = device.ImmediateContext;
        using var source = CreateSourceTexture(device);
        using var processor = new GpuFrameProcessor(device, context);
        processor.Ensure(source.Description, Width, Height, Format.NV12, 30);
        processor.Process(source, 0, 0, Width, Height);

        var (y, uv, stride) = ReadNv12(device, context, processor.OutputTexture!);
        Assert.Equal(stride, VideoSharedBufferLayout.StrideOf(Width, Height, y.Length + uv.Length, CapturedPixelFormat.Nv12));
        Assert.Equal(y.Length, VideoSharedBufferLayout.UvPlaneOffset(stride, Height));
    }

    private static readonly FeatureLevel[] FeatureLevels = [FeatureLevel.Level_11_1, FeatureLevel.Level_11_0];

    private static ID3D11Device CreateWarpDevice()
    {
        // WARP recusa VideoSupport (DXGI_ERROR_UNSUPPORTED).
        D3D11.D3D11CreateDevice(null, DriverType.Warp, DeviceCreationFlags.BgraSupport, FeatureLevels, out ID3D11Device? device).CheckError();
        return device!;
    }

    /// <summary>Device do adaptador padrão criado como o da captura
    /// (<c>Direct3D11Interop.CreateDesktopDuplication</c>), ou null quando a
    /// máquina não tem GPU com video processor (VM, servidor).</summary>
    private ID3D11Device? HardwareVideoDeviceOrNull()
    {
        if (D3D11.D3D11CreateDevice(null, DriverType.Hardware, DeviceCreationFlags.BgraSupport | DeviceCreationFlags.VideoSupport, FeatureLevels, out ID3D11Device? device).Failure)
        {
            output.WriteLine("NÃO VERIFICADO: sem adaptador de hardware com VideoSupport nesta máquina.");
            return null;
        }
        using var dxgi = device!.QueryInterface<IDXGIDevice>();
        using var adapter = dxgi.GetAdapter();
        if (IsMicrosoftRenderer(adapter.Description.VendorId))
        {
            // Runner do GitHub/VM: o adaptador padrão é o Basic Render Driver, que aceita
            // VideoSupport mas não tem video processor de verdade.
            output.WriteLine($"NÃO VERIFICADO: o adaptador padrão é {adapter.Description.Description} (sem GPU).");
            device.Dispose();
            return null;
        }
        output.WriteLine($"Adaptador: {adapter.Description.Description}");
        return device;
    }

    /// <summary>0x1414 = Microsoft (Basic Render Driver / WARP): não é GPU.</summary>
    private static bool IsMicrosoftRenderer(uint vendorId) => vendorId == 0x1414;

    private IEnumerable<ID3D11Device> HardwareVideoDevices()
    {
        using var factory = DXGI.CreateDXGIFactory1<IDXGIFactory1>();
        for (uint index = 0; factory.EnumAdapters1(index, out var adapter).Success; index++)
        {
            using (adapter)
            {
                if ((adapter.Description1.Flags & AdapterFlags.Software) != 0 || IsMicrosoftRenderer(adapter.Description1.VendorId)) continue;
                if (D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport | DeviceCreationFlags.VideoSupport, FeatureLevels, out ID3D11Device? device).Failure) continue;
                output.WriteLine($"Adaptador: {adapter.Description1.Description}");
                yield return device!;
            }
        }
    }

    private static unsafe ID3D11Texture2D CreateSourceTexture(ID3D11Device device)
    {
        var pixels = new byte[Width * Height * 4];
        for (var row = 0; row < Height; row++)
            for (var x = 0; x < Width; x++)
            {
                var (b, g, r, _, _, _) = Blocks[x / Block];
                var i = (row * Width + x) * 4;
                (pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]) = (b, g, r, 0); // alfa zerado, como o DXGI entrega
            }
        fixed (byte* data = pixels)
        {
            // Mesmos bind flags da textura do Desktop Duplication.
            return device.CreateTexture2D(new Texture2DDescription
            {
                Width = Width,
                Height = Height,
                MipLevels = 1,
                ArraySize = 1,
                Format = Format.B8G8R8A8_UNorm,
                SampleDescription = new SampleDescription(1, 0),
                Usage = ResourceUsage.Default,
                BindFlags = BindFlags.RenderTarget | BindFlags.ShaderResource,
            }, new SubresourceData(data, Width * 4));
        }
    }

    /// <summary>Lê como o engine: staging NV12, Map, Y em [0, pitch·altura) e UV logo depois.</summary>
    private static (byte[] Y, byte[] Uv, int Stride) ReadNv12(ID3D11Device device, ID3D11DeviceContext context, ID3D11Texture2D output)
    {
        var description = output.Description;
        description.Usage = ResourceUsage.Staging;
        description.CPUAccessFlags = CpuAccessFlags.Read;
        description.BindFlags = BindFlags.None;
        using var staging = device.CreateTexture2D(description);
        context.CopyResource(staging, output);
        context.Map(staging, 0, MapMode.Read, Vortice.Direct3D11.MapFlags.None, out var mapped).CheckError();
        try
        {
            var stride = (int)mapped.RowPitch;
            var y = new byte[stride * Height];
            var uv = new byte[stride * Height / 2];
            Marshal.Copy(mapped.DataPointer, y, 0, y.Length);
            Marshal.Copy(mapped.DataPointer + y.Length, uv, 0, uv.Length);
            return (y, uv, stride);
        }
        finally { context.Unmap(staging, 0); }
    }
}

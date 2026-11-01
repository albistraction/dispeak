using Vortice.Direct3D11;
using Vortice.DXGI;

namespace Concord.Desktop.Capture;

/// <summary>
/// Video processor D3D11 da captura: recorta, reduz e (com saída
/// <see cref="Format.NV12"/>) converte BGRA→NV12 na GPU, antes da leitura
/// GPU→CPU. Sem isto, o quadro cruzava a ponte em BGRA (4 B/px) e o Chromium
/// convertia para NV12 na CPU antes de entregar ao encoder de hardware — com o
/// jogo disputando a CPU, era ali o gargalo, e o WebRTC cortava a resolução.
/// Cor do NV12: entrada RGB de faixa completa, saída BT.709 de faixa limitada
/// (16–235), a mesma que o encoder declara no VUI; errar aqui deixa a imagem
/// lavada ou estourada. Lança <see cref="NotSupportedException"/> quando o
/// driver não aceita o formato ou a conversão — quem chama volta para BGRA.
/// Testado com WARP em <c>GpuFrameProcessorTests</c>.
/// </summary>
internal sealed class GpuFrameProcessor : IDisposable
{
    private readonly ID3D11Device _device;
    private readonly ID3D11DeviceContext _context;
    private ID3D11VideoDevice? _videoDevice;
    private ID3D11VideoContext? _videoContext;
    private ID3D11VideoProcessorEnumerator? _enumerator;
    private ID3D11VideoProcessor? _processor;
    private ID3D11VideoProcessorOutputView? _outputView;
    private int _inputWidth, _inputHeight, _outputWidth, _outputHeight;
    private Format _inputFormat, _outputFormat;

    public GpuFrameProcessor(ID3D11Device device, ID3D11DeviceContext context) => (_device, _context) = (device, context);

    public ID3D11Texture2D? OutputTexture { get; private set; }

    /// <summary>Recria o processor só quando entrada, saída ou formato mudam.
    /// Devolve true quando recriou (para o diagnóstico registrar uma vez).</summary>
    public bool Ensure(Texture2DDescription source, int outputWidth, int outputHeight, Format outputFormat, int fps)
    {
        var inputWidth = (int)source.Width;
        var inputHeight = (int)source.Height;
        if (_processor is not null && _inputWidth == inputWidth && _inputHeight == inputHeight && _inputFormat == source.Format &&
            _outputWidth == outputWidth && _outputHeight == outputHeight && _outputFormat == outputFormat)
            return false;

        DisposeProcessor();
        if (outputFormat == Format.NV12 && ((outputWidth & 1) != 0 || (outputHeight & 1) != 0))
            throw new ArgumentException("NV12 exige largura e altura pares.");
        _videoDevice ??= _device.QueryInterface<ID3D11VideoDevice>();
        _videoContext ??= _context.QueryInterface<ID3D11VideoContext>();
        var rate = (uint)Math.Clamp(fps, 1, 60);
        _enumerator = _videoDevice.CreateVideoProcessorEnumerator(new VideoProcessorContentDescription
        {
            InputFrameFormat = VideoFrameFormat.Progressive,
            InputFrameRate = new Rational(rate, 1),
            InputWidth = (uint)inputWidth,
            InputHeight = (uint)inputHeight,
            OutputFrameRate = new Rational(rate, 1),
            OutputWidth = (uint)outputWidth,
            OutputHeight = (uint)outputHeight,
            // PlaybackNormal mantém o redimensionamento no video processor
            // da GPU sem pedir o caminho de qualidade mínima do driver.
            Usage = VideoUsage.PlaybackNormal,
        });
        if (outputFormat != source.Format) EnsureConversionSupported(source.Format, outputFormat);
        _processor = _videoDevice.CreateVideoProcessor(_enumerator, 0);

        OutputTexture = _device.CreateTexture2D(new Texture2DDescription
        {
            Width = (uint)outputWidth,
            Height = (uint)outputHeight,
            MipLevels = 1,
            ArraySize = 1,
            Format = outputFormat,
            SampleDescription = new SampleDescription(1, 0),
            Usage = ResourceUsage.Default,
            BindFlags = BindFlags.RenderTarget,
            CPUAccessFlags = CpuAccessFlags.None,
            MiscFlags = ResourceOptionFlags.None,
        });
        _outputView = _videoDevice.CreateVideoProcessorOutputView(OutputTexture, _enumerator, new VideoProcessorOutputViewDescription
        {
            ViewDimension = VideoProcessorOutputViewDimension.Texture2D,
            Texture2D = new Texture2DVideoProcessorOutputView { MipSlice = 0 },
        });
        if (outputFormat == Format.NV12) SetBt709LimitedColorSpaces();
        _videoContext.VideoProcessorSetStreamFrameFormat(_processor, 0, VideoFrameFormat.Progressive);
        _videoContext.VideoProcessorSetStreamAutoProcessingMode(_processor, 0, false);
        (_inputWidth, _inputHeight, _inputFormat, _outputWidth, _outputHeight, _outputFormat) = (inputWidth, inputHeight, source.Format, outputWidth, outputHeight, outputFormat);
        return true;
    }

    /// <summary>Leva o retângulo de origem para o tamanho de saída inteiro em <see cref="OutputTexture"/>.</summary>
    public void Process(ID3D11Texture2D source, int left, int top, int width, int height)
    {
        using var inputView = _videoDevice!.CreateVideoProcessorInputView(source, _enumerator!, new VideoProcessorInputViewDescription
        {
            ViewDimension = VideoProcessorInputViewDimension.Texture2D,
            Texture2D = new Texture2DVideoProcessorInputView { MipSlice = 0, ArraySlice = 0 },
        });
        _videoContext!.VideoProcessorSetStreamSourceRect(_processor!, 0, true, new Vortice.RawRect(left, top, left + width, top + height));
        _videoContext.VideoProcessorSetStreamDestRect(_processor!, 0, true, new Vortice.RawRect(0, 0, _outputWidth, _outputHeight));
        _videoContext.VideoProcessorSetOutputTargetRect(_processor!, true, new Vortice.RawRect(0, 0, _outputWidth, _outputHeight));
        _videoContext.VideoProcessorBlt(_processor!, _outputView!, 0, 1, [new VideoProcessorStream { Enable = true, InputSurface = inputView }]);
    }

    private void EnsureConversionSupported(Format input, Format output)
    {
        _enumerator!.CheckVideoProcessorFormat(input, out var inputSupport);
        _enumerator.CheckVideoProcessorFormat(output, out var outputSupport);
        if ((inputSupport & VideoProcessorFormatSupport.Input) == 0 || (outputSupport & VideoProcessorFormatSupport.Output) == 0)
            throw new NotSupportedException($"O video processor do driver não converte {input} para {output}.");
        if ((_device.CheckFormatSupport(output) & (FormatSupport.RenderTarget | FormatSupport.VideoProcessorOutput)) == 0)
            throw new NotSupportedException($"O driver não aceita {output} como saída do video processor.");
        using var enumerator1 = _enumerator.QueryInterfaceOrNull<ID3D11VideoProcessorEnumerator1>();
        if (enumerator1 is not null && output == Format.NV12 &&
            !enumerator1.CheckVideoProcessorFormatConversion(input, ColorSpaceType.RgbFullG22NoneP709, output, ColorSpaceType.YcbcrStudioG22LeftP709))
            throw new NotSupportedException("O video processor do driver não converte RGB completo para BT.709 de faixa limitada.");
    }

    /// <summary>Sem isto o padrão do video processor para saída YCbCr é BT.601:
    /// cor deslocada em todo espectador (vermelho e verde puxam para laranja).</summary>
    private void SetBt709LimitedColorSpaces()
    {
        using var context1 = _videoContext!.QueryInterfaceOrNull<ID3D11VideoContext1>();
        if (context1 is not null)
        {
            context1.VideoProcessorSetStreamColorSpace1(_processor!, 0, ColorSpaceType.RgbFullG22NoneP709);
            context1.VideoProcessorSetOutputColorSpace1(_processor!, ColorSpaceType.YcbcrStudioG22LeftP709);
            return;
        }
        // Windows sem ID3D11VideoContext1 (anterior ao 8.1): campos legados.
        // RGB_Range 0 = 0–255; YCbCr_Matrix 1 = BT.709; Nominal_Range 16–235.
        _videoContext.VideoProcessorSetStreamColorSpace(_processor!, 0, new VideoProcessorColorSpace { RGB_Range = 0 });
        _videoContext.VideoProcessorSetOutputColorSpace(_processor!, new VideoProcessorColorSpace { YCbCr_Matrix = 1, Nominal_Range = (uint)VideoProcessorNominalRange.Range_16_235 });
    }

    private void DisposeProcessor()
    {
        _outputView?.Dispose();
        OutputTexture?.Dispose();
        _processor?.Dispose();
        _enumerator?.Dispose();
        _outputView = null;
        OutputTexture = null;
        _processor = null;
        _enumerator = null;
        _inputWidth = _inputHeight = _outputWidth = _outputHeight = 0;
    }

    public void Dispose()
    {
        DisposeProcessor();
        _videoContext?.Dispose();
        _videoDevice?.Dispose();
        _videoContext = null;
        _videoDevice = null;
    }
}

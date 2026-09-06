using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Diagnostics;
using Concord.Desktop.Capture.Interop;
using Vortice.Direct3D11;
using Vortice.DXGI;

namespace Concord.Desktop.Capture;

/// <summary>
/// Captura tela inteira OU uma janela específica, sempre via DXGI Desktop
/// Duplication — nunca Windows Graphics Capture (WGC), de propósito: o WGC
/// desenha um contorno amarelo em volta do alvo (<c>GraphicsCaptureSession</c>
/// não deixa desativar isso pra apps normais) e força a troca do modo de
/// composição do cursor do monitor inteiro pra software enquanto captura,
/// travando o ponteiro de quem está transmitindo. A Desktop Duplication não
/// sabe mirar uma janela específica (só monitor inteiro), então pra janela
/// capturamos o monitor onde ela está e recortamos pro retângulo dela a cada
/// quadro (<see cref="TryCropToWindow"/>) — o preço é que, ao contrário do
/// WGC, isto mostra o que estiver por CIMA da janela se algo sobrepor ela
/// (a Desktop Duplication entrega o desktop já composto, não o conteúdo
/// isolado da janela), e a janela precisa ficar no mesmo monitor onde estava
/// quando a captura começou. Lança <see cref="NotSupportedException"/> antes
/// de começar quando a janela já não existe ou está minimizada; durante a
/// captura, encerra sozinha (e avisa via <see cref="StoppedUnexpectedly"/>)
/// se a janela fechar, minimizar, ou parecer protegida (jogos com DRM/
/// anti-cheat que pedem exclusão de captura ao Windows fazem a sessão
/// continuar "funcionando" mas só entregando quadros pretos/em branco — não
/// há evento de erro para isso, então detectamos pelo conteúdo do quadro).
/// </summary>
public sealed class WgcWindowVideoCaptureEngine : IWindowVideoCaptureEngine
{
    private const int BlankFrameThresholdToFlagProtected = 15; // ~0.5s a 30fps

    private CaptureQualityOptions _quality = CaptureQualityOptions.Default;

    public event EventHandler<VideoFrameCaptured>? FrameCaptured;
    public event EventHandler<WindowCaptureStopReason>? StoppedUnexpectedly;
    public event EventHandler<string>? Diagnostic;

    private ID3D11Device? _device;
    private ID3D11DeviceContext? _context;
    private long _lastEmittedTimestampMicros = long.MinValue;
    private int _consecutiveBlankFrames;
    private volatile bool _isCapturing;

    /// <summary>Zero = capturando tela inteira, sem recorte. Não-zero = HWND
    /// da janela a recortar do monitor capturado a cada quadro.</summary>
    private IntPtr _hwnd;
    private IntPtr _captureMonitorHandle;

    private IDXGIOutputDuplication? _duplication;
    private CancellationTokenSource? _duplicationCts;
    private Task? _duplicationLoopTask;

    // Textura de staging (GPU→CPU) reutilizada entre quadros. Recriar uma
    // textura a cada quadro (30x/s) é o tipo de alocação que sobrecarrega o
    // driver de GPU sem necessidade — só recria quando o tamanho do monitor
    // capturado realmente muda.
    private readonly object _disposeLock = new();
    private ID3D11Texture2D? _stagingTexture;
    private int _stagingWidth;
    private int _stagingHeight;
    private Format _stagingFormat;
    private byte[]? _managedFrameBuffer;

    // O frame só cruza GPU→CPU depois de já estar no tamanho solicitado.
    // Em monitor 4K isso reduz a leitura por quadro de ~32 MiB para ~8 MiB
    // em 1080p e elimina o redimensionamento pixel a pixel em C#.
    private ID3D11VideoDevice? _videoDevice;
    private ID3D11VideoContext? _videoContext;
    private ID3D11VideoProcessorEnumerator? _videoProcessorEnumerator;
    private ID3D11VideoProcessor? _videoProcessor;
    private ID3D11Texture2D? _processorOutputTexture;
    private ID3D11VideoProcessorOutputView? _processorOutputView;
    private int _processorInputWidth;
    private int _processorInputHeight;
    private int _processorOutputWidth;
    private int _processorOutputHeight;
    private Format _processorFormat;
    private bool _gpuDownscaleUnavailable;

    public bool IsCapturing => _isCapturing;

    // Desktop Duplication existe desde o Windows 8 e não depende de nenhuma
    // capacidade opcional — ao contrário do WGC, não há um "IsSupported()"
    // real pra checar aqui.
    public static bool IsSupportedByOs() => true;

    [SupportedOSPlatform("windows10.0.19041.0")]
    public Task StartAsync(long handle, CaptureTargetKind kind, CaptureQualityOptions quality, CancellationToken cancellationToken)
    {
        if (_isCapturing) throw new InvalidOperationException("Esta instância já está capturando.");
        _quality = quality;
        var nativeHandle = new IntPtr(handle);

        if (kind == CaptureTargetKind.Window)
        {
            if (!NativeMethods.IsWindow(nativeHandle))
                throw new NotSupportedException("A janela selecionada não existe mais.");
            if (NativeMethods.IsIconic(nativeHandle))
                throw new NotSupportedException("A janela está minimizada. Restaure-a antes de capturar.");
        }

        // Tela inteira: nativeHandle já É o HMONITOR (ver ProcessEnumerator.
        // ListScreenTargets). Janela: descobre o monitor onde ela está agora
        // — se ela se mover pra outro monitor durante a captura, o recorte
        // (TryCropToWindow) vai ficar incorreto até a captura ser reiniciada.
        var targetMonitor = kind == CaptureTargetKind.Screen
            ? nativeHandle
            : NativeMethods.MonitorFromWindow(nativeHandle, NativeMethods.MONITOR_DEFAULTTONEAREST);
        var cropWindowHandle = kind == CaptureTargetKind.Window ? nativeHandle : IntPtr.Zero;

        Diagnostic?.Invoke(this, $"StartAsync: kind={kind} hwnd={nativeHandle} targetMonitor={targetMonitor}, chamando StartDesktopDuplication");
        StartDesktopDuplication(targetMonitor, cropWindowHandle);
        Diagnostic?.Invoke(this, "StartAsync: StartDesktopDuplication retornou ok");
        _isCapturing = true;
        return Task.CompletedTask;
    }

    private void StartDesktopDuplication(IntPtr hMonitor, IntPtr cropWindowHandle)
    {
        var (device, duplication) = Direct3D11Interop.CreateDesktopDuplication(hMonitor, msg => Diagnostic?.Invoke(this, msg));
        _device = device;
        _context = device.ImmediateContext;
        _duplication = duplication;
        _hwnd = cropWindowHandle;
        _captureMonitorHandle = hMonitor;
        _lastEmittedTimestampMicros = long.MinValue;
        _consecutiveBlankFrames = 0;

        _duplicationCts = new CancellationTokenSource();
        var token = _duplicationCts.Token;
        _duplicationLoopTask = Task.Run(() =>
        {
            try
            {
                DuplicationLoop(token);
            }
            catch (Exception ex)
            {
                Diagnostic?.Invoke(this, $"A captura DXGI foi interrompida: {ex.GetType().Name} — {ex.Message}");
            }
        }, CancellationToken.None);
    }

    /// <summary>
    /// AcquireNextFrame é uma API de "puxar" (pull), não um callback — precisa
    /// de uma thread própria pra ficar pedindo o próximo quadro com um
    /// timeout curto, checando cancelamento entre tentativas.
    /// </summary>
    private void DuplicationLoop(CancellationToken token)
    {
        var frameIndex = 0;
        while (!token.IsCancellationRequested)
        {
            if (_hwnd != IntPtr.Zero)
            {
                var isWindow = NativeMethods.IsWindow(_hwnd);
                var isIconic = isWindow && NativeMethods.IsIconic(_hwnd);
                if (!isWindow)
                {
                    StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.WindowClosed);
                    return;
                }
                if (isIconic)
                {
                    StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.WindowMinimized);
                    return;
                }
            }

            IDXGIResource? desktopResource = null;
            try
            {
                var result = _duplication!.AcquireNextFrame(500, out var frameInfo, out desktopResource);
                if (result == Vortice.DXGI.ResultCode.WaitTimeout) continue;
                if (result.Failure)
                {
                    StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.Error);
                    return;
                }
                if (frameInfo.LastPresentTime == 0) continue; // sem quadro novo desde o último acquire (finally já libera)

                frameIndex++;
                // LastPresentTime é QueryPerformanceCounter, não DateTime ticks.
                // Tratar QPC como 100 ns só funciona por acaso em algumas máquinas
                // e produz pacing irregular nas demais.
                var timestampMicros = QpcToMicroseconds(frameInfo.LastPresentTime);
                if (_lastEmittedTimestampMicros != long.MinValue && timestampMicros - _lastEmittedTimestampMicros < _quality.FrameIntervalMicros) continue;
                _lastEmittedTimestampMicros = timestampMicros;

                using var sourceTexture = desktopResource.QueryInterface<ID3D11Texture2D>();
                ProcessCapturedTexture(sourceTexture, timestampMicros, frameIndex);
            }
            catch (Exception ex)
            {
                Diagnostic?.Invoke(this, $"DuplicationLoop #{frameIndex} EXCEÇÃO: {ex.GetType().Name} - {ex.Message}");
                StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.Error);
                return;
            }
            finally
            {
                desktopResource?.Dispose();
                try { _duplication?.ReleaseFrame(); } catch { }
            }
        }
    }

    public async Task StopAsync()
    {
        if (!_isCapturing) return;
        _isCapturing = false;

        if (_duplicationCts is not null)
        {
            _duplicationCts.Cancel();
            if (_duplicationLoopTask is not null) { try { await _duplicationLoopTask.ConfigureAwait(false); } catch { } }
            _duplicationCts.Dispose();
            _duplicationCts = null;
            _duplicationLoopTask = null;
        }

        // O await acima já garante que a DuplicationLoop não está mais
        // rodando antes de chegar aqui, mas o lock continua protegendo contra
        // um StopAsync concorrente (chamado de outro lugar) descartar
        // _device/_stagingTexture no meio de um ProcessCapturedTexture ainda
        // em andamento.
        lock (_disposeLock)
        {
            _duplication?.Dispose();
            DisposeVideoProcessor();
            _stagingTexture?.Dispose();
            _context?.Dispose();
            _device?.Dispose();

            _duplication = null;
            _context = null;
            _device = null;
            _stagingTexture = null;
            _stagingWidth = 0;
            _stagingHeight = 0;
            _managedFrameBuffer = null;
        }
        _hwnd = IntPtr.Zero;
    }

    public async ValueTask DisposeAsync() => await StopAsync().ConfigureAwait(false);

    /// <summary>
    /// Copia SÓ a região que interessa (o retângulo da janela recortado do
    /// monitor, ou o monitor inteiro pra tela cheia) direto na GPU via
    /// <c>CopySubresourceRegion</c> pra uma textura de staging já do tamanho
    /// certo — nunca lê o monitor inteiro pra CPU só pra descartar a maior
    /// parte depois. Copiar e mapear um monitor 1080p/4K inteiro a cada
    /// quadro só pra recortar uma janela pequena era o tipo de trabalho de
    /// GPU→CPU (bandwidth, não CPU) que sozinho já causava engasgo/instabilidade
    /// pra quem assistia, ainda mais em taxas de quadro mais altas. Depois de
    /// ler os bytes, reduz se necessário, checa quadro em branco e dispara
    /// <see cref="FrameCaptured"/>. Não descarta <paramref name="sourceTexture"/>
    /// — isso é responsabilidade de quem chamou.
    /// </summary>
    private void ProcessCapturedTexture(ID3D11Texture2D sourceTexture, long timestampMicros, int diagnosticIndex)
    {
        try
        {
            int width, height;
            ReadOnlyMemory<byte> packed;
            // StopAsync (chamado da UI) pode disposar _device/_context/
            // _stagingTexture bem no meio de um quadro em voo — o lock evita
            // usar objeto COM já descartado.
            lock (_disposeLock)
            {
                if (_device is null || _context is null || !_isCapturing)
                {
                    if (diagnosticIndex <= 8) Diagnostic?.Invoke(this, $"#{diagnosticIndex} saiu dentro do lock: device={_device is not null} context={_context is not null} isCapturing={_isCapturing}");
                    return;
                }
                var description = sourceTexture.Description;
                var monitorWidth = (int)description.Width;
                var monitorHeight = (int)description.Height;
                if (diagnosticIndex <= 8) Diagnostic?.Invoke(this, $"#{diagnosticIndex} textura obtida {monitorWidth}x{monitorHeight} formato={description.Format}");

                int copyLeft = 0, copyTop = 0, copyWidth = monitorWidth, copyHeight = monitorHeight;
                if (_hwnd != IntPtr.Zero)
                {
                    var cropRect = TryGetWindowCropRect(monitorWidth, monitorHeight);
                    if (cropRect is null)
                    {
                        if (diagnosticIndex <= 8) Diagnostic?.Invoke(this, $"#{diagnosticIndex} recorte da janela falhou, pulando quadro");
                        return;
                    }
                    (copyLeft, copyTop, copyWidth, copyHeight) = cropRect.Value;
                    if (diagnosticIndex <= 8) Diagnostic?.Invoke(this, $"#{diagnosticIndex} recorte da janela {copyWidth}x{copyHeight} em ({copyLeft},{copyTop})");
                }

                var (outputWidth, outputHeight) = OutputDimensions(copyWidth, copyHeight, _quality.MaxLongestDimension);
                if ((outputWidth != copyWidth || outputHeight != copyHeight) && !_gpuDownscaleUnavailable)
                {
                    try
                    {
                        ScaleOnGpu(sourceTexture, description, copyLeft, copyTop, copyWidth, copyHeight, outputWidth, outputHeight);
                    }
                    catch (Exception ex)
                    {
                        _gpuDownscaleUnavailable = true;
                        Diagnostic?.Invoke(this, $"Redução na GPU indisponível ({ex.GetType().Name}); usando compatibilidade por CPU.");
                    }
                }

                if ((outputWidth != copyWidth || outputHeight != copyHeight) && _gpuDownscaleUnavailable)
                {
                    EnsureStagingTexture(description, copyWidth, copyHeight);
                    CopyRegionToStaging(sourceTexture, copyLeft, copyTop, copyWidth, copyHeight);
                    var original = ReadStagingTexture(copyWidth, copyHeight);
                    var resized = DownscaleIfNeeded(copyWidth, copyHeight, original.ToArray(), _quality.MaxLongestDimension);
                    width = resized.Width;
                    height = resized.Height;
                    packed = resized.Bgra;
                }
                else
                {
                    if (outputWidth == copyWidth && outputHeight == copyHeight)
                    {
                        EnsureStagingTexture(description, copyWidth, copyHeight);
                        CopyRegionToStaging(sourceTexture, copyLeft, copyTop, copyWidth, copyHeight);
                    }
                    width = outputWidth;
                    height = outputHeight;
                    packed = ReadStagingTexture(width, height);
                }
            }

            if (IsLikelyBlankFrame(packed.Span)) { _consecutiveBlankFrames++; } else { _consecutiveBlankFrames = 0; }
            if (_consecutiveBlankFrames == BlankFrameThresholdToFlagProtected)
            {
                StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.ProtectedContent);
                return;
            }

            FrameCaptured?.Invoke(this, new VideoFrameCaptured(width, height, packed, timestampMicros));
        }
        catch (Exception ex)
        {
            Diagnostic?.Invoke(this, $"#{diagnosticIndex} EXCEÇÃO: {ex.GetType().Name} - {ex.Message}");
        }
    }

    /// <summary>Lê o retângulo real (sem a borda de redimensionamento
    /// invisível) da janela via DWM e converte de coordenadas de tela pra
    /// coordenadas relativas ao monitor capturado, prontas pra virar a caixa
    /// de origem de um <c>CopySubresourceRegion</c>. Retorna null (pula o
    /// quadro, tenta de novo no próximo) se não conseguir ler o retângulo
    /// agora — mais seguro que arriscar recortar com dados errados.</summary>
    private (int Left, int Top, int Width, int Height)? TryGetWindowCropRect(int monitorWidth, int monitorHeight)
    {
        if (NativeMethods.DwmGetWindowAttribute(_hwnd, NativeMethods.DWMWA_EXTENDED_FRAME_BOUNDS, out var windowRect, Marshal.SizeOf<NativeMethods.RECT>()) != 0)
            return null;

        var monitorInfo = new NativeMethods.MONITORINFO { cbSize = Marshal.SizeOf<NativeMethods.MONITORINFO>() };
        if (!NativeMethods.GetMonitorInfo(_captureMonitorHandle, ref monitorInfo)) return null;

        var left = windowRect.Left - monitorInfo.rcMonitor.Left;
        var top = windowRect.Top - monitorInfo.rcMonitor.Top;
        var width = windowRect.Right - windowRect.Left;
        var height = windowRect.Bottom - windowRect.Top;
        return ClampAndEvenRect(monitorWidth, monitorHeight, left, top, width, height);
    }

    /// <summary>Fixa (clamp) um retângulo contra os limites do quadro de
    /// origem — o retângulo da janela (lido via DWM num instante) pode
    /// extrapolar levemente o monitor (janela parcialmente fora da tela) ou já
    /// estar desatualizado em relação ao quadro que acabamos de capturar (a
    /// janela pode ter se movido/redimensionado entre os dois) — e força
    /// largura/altura pares: subamostragem de crominância 4:2:0 (todo codec de
    /// vídeo usado aqui) espera dimensões pares, e um decoder de hardware que
    /// tolera mal isso decodifica os planos U/V errado (aparece verde) quando
    /// não é — só "alguns" espectadores viam, porque cada um usa um decoder de
    /// hardware diferente. Prefere encolher 1px (sempre cabe); só empurra a
    /// origem 1px pra trás no raríssimo caso em que já clampou pra largura/
    /// altura 1 bem na borda — nunca cresce pra fora dos limites de origem.</summary>
    internal static (int Left, int Top, int Width, int Height) ClampAndEvenRect(int srcWidth, int srcHeight, int left, int top, int width, int height)
    {
        left = Math.Clamp(left, 0, Math.Max(0, srcWidth - 1));
        top = Math.Clamp(top, 0, Math.Max(0, srcHeight - 1));
        width = Math.Clamp(width, 1, srcWidth - left);
        height = Math.Clamp(height, 1, srcHeight - top);

        if (width > 1 && (width & 1) != 0) width -= 1;
        else if (width == 1 && left > 0) { left -= 1; width = 2; }
        if (height > 1 && (height & 1) != 0) height -= 1;
        else if (height == 1 && top > 0) { top -= 1; height = 2; }

        return (left, top, width, height);
    }

    private void EnsureStagingTexture(Texture2DDescription sourceDescription, int width, int height)
    {
        if (_stagingTexture is not null && _stagingWidth == width && _stagingHeight == height && _stagingFormat == sourceDescription.Format) return;

        _stagingTexture?.Dispose();
        var description = sourceDescription;
        description.Width = (uint)width;
        description.Height = (uint)height;
        description.Usage = ResourceUsage.Staging;
        description.CPUAccessFlags = CpuAccessFlags.Read;
        description.BindFlags = BindFlags.None;
        description.MiscFlags = ResourceOptionFlags.None;
        _stagingTexture = _device!.CreateTexture2D(description);
        _stagingWidth = width;
        _stagingHeight = height;
        _stagingFormat = sourceDescription.Format;
        _managedFrameBuffer = new byte[checked(width * height * 4)];
    }

    private void CopyRegionToStaging(ID3D11Texture2D sourceTexture, int left, int top, int width, int height)
    {
        if (left == 0 && top == 0 && width == (int)sourceTexture.Description.Width && height == (int)sourceTexture.Description.Height)
            _context!.CopyResource(_stagingTexture!, sourceTexture);
        else
            _context!.CopySubresourceRegion(_stagingTexture!, 0, 0, 0, 0, sourceTexture, 0,
                new Vortice.Mathematics.Box(left, top, 0, left + width, top + height, 1));
    }

    private unsafe ReadOnlyMemory<byte> ReadStagingTexture(int width, int height)
    {
        var needed = checked(width * height * 4);
        if (_managedFrameBuffer is null || _managedFrameBuffer.Length != needed) _managedFrameBuffer = new byte[needed];
        var mapped = _context!.Map(_stagingTexture!, 0, MapMode.Read, Vortice.Direct3D11.MapFlags.None);
        try
        {
            fixed (byte* destination = _managedFrameBuffer)
            {
                var source = (byte*)mapped.DataPointer;
                var rowBytes = width * 4;
                for (var row = 0; row < height; row++)
                    Buffer.MemoryCopy(source + row * mapped.RowPitch, destination + row * rowBytes, rowBytes, rowBytes);
            }
        }
        finally { _context.Unmap(_stagingTexture!, 0); }
        return _managedFrameBuffer;
    }

    internal static (int Width, int Height) OutputDimensions(int width, int height, int maxLongestDimension)
    {
        var longest = Math.Max(width, height);
        if (longest <= maxLongestDimension) return (width, height);
        var scale = (double)maxLongestDimension / longest;
        return (Math.Max(2, (int)(width * scale) & ~1), Math.Max(2, (int)(height * scale) & ~1));
    }

    internal static long QpcToMicroseconds(long counter) =>
        (long)(counter * (1_000_000d / Stopwatch.Frequency));

    private void ScaleOnGpu(ID3D11Texture2D sourceTexture, Texture2DDescription sourceDescription, int left, int top, int width, int height, int outputWidth, int outputHeight)
    {
        EnsureVideoProcessor(sourceDescription, outputWidth, outputHeight);
        var inputDescription = new VideoProcessorInputViewDescription
        {
            ViewDimension = VideoProcessorInputViewDimension.Texture2D,
            Texture2D = new Texture2DVideoProcessorInputView { MipSlice = 0, ArraySlice = 0 },
        };
        using var inputView = _videoDevice!.CreateVideoProcessorInputView(sourceTexture, _videoProcessorEnumerator!, inputDescription);
        _videoContext!.VideoProcessorSetStreamFrameFormat(_videoProcessor!, 0, VideoFrameFormat.Progressive);
        _videoContext.VideoProcessorSetStreamAutoProcessingMode(_videoProcessor!, 0, false);
        _videoContext.VideoProcessorSetStreamSourceRect(_videoProcessor!, 0, true, new Vortice.RawRect(left, top, left + width, top + height));
        _videoContext.VideoProcessorSetStreamDestRect(_videoProcessor!, 0, true, new Vortice.RawRect(0, 0, outputWidth, outputHeight));
        _videoContext.VideoProcessorSetOutputTargetRect(_videoProcessor!, true, new Vortice.RawRect(0, 0, outputWidth, outputHeight));
        _videoContext.VideoProcessorBlt(_videoProcessor!, _processorOutputView!, 0, 1,
            [new VideoProcessorStream { Enable = true, InputSurface = inputView }]);
        _context!.CopyResource(_stagingTexture!, _processorOutputTexture!);
    }

    private void EnsureVideoProcessor(Texture2DDescription sourceDescription, int outputWidth, int outputHeight)
    {
        var inputWidth = (int)sourceDescription.Width;
        var inputHeight = (int)sourceDescription.Height;
        if (_videoProcessor is not null && _processorInputWidth == inputWidth && _processorInputHeight == inputHeight &&
            _processorOutputWidth == outputWidth && _processorOutputHeight == outputHeight && _processorFormat == sourceDescription.Format)
            return;

        DisposeVideoProcessor();
        _videoDevice = _device!.QueryInterface<ID3D11VideoDevice>();
        _videoContext = _context!.QueryInterface<ID3D11VideoContext>();
        var fps = (uint)Math.Clamp(_quality.TargetFps, 1, 60);
        var content = new VideoProcessorContentDescription
        {
            InputFrameFormat = VideoFrameFormat.Progressive,
            InputFrameRate = new Rational(fps, 1),
            InputWidth = (uint)inputWidth,
            InputHeight = (uint)inputHeight,
            OutputFrameRate = new Rational(fps, 1),
            OutputWidth = (uint)outputWidth,
            OutputHeight = (uint)outputHeight,
            // PlaybackNormal mantém o redimensionamento no video processor
            // da GPU sem pedir o caminho de qualidade mínima do driver.
            Usage = VideoUsage.PlaybackNormal,
        };
        _videoProcessorEnumerator = _videoDevice.CreateVideoProcessorEnumerator(content);
        _videoProcessor = _videoDevice.CreateVideoProcessor(_videoProcessorEnumerator, 0);

        var outputDescription = sourceDescription;
        outputDescription.Width = (uint)outputWidth;
        outputDescription.Height = (uint)outputHeight;
        outputDescription.Usage = ResourceUsage.Default;
        outputDescription.CPUAccessFlags = CpuAccessFlags.None;
        outputDescription.BindFlags = BindFlags.RenderTarget;
        outputDescription.MiscFlags = ResourceOptionFlags.None;
        _processorOutputTexture = _device.CreateTexture2D(outputDescription);
        _processorOutputView = _videoDevice.CreateVideoProcessorOutputView(_processorOutputTexture, _videoProcessorEnumerator,
            new VideoProcessorOutputViewDescription
            {
                ViewDimension = VideoProcessorOutputViewDimension.Texture2D,
                Texture2D = new Texture2DVideoProcessorOutputView { MipSlice = 0 },
            });
        EnsureStagingTexture(sourceDescription, outputWidth, outputHeight);
        _processorInputWidth = inputWidth;
        _processorInputHeight = inputHeight;
        _processorOutputWidth = outputWidth;
        _processorOutputHeight = outputHeight;
        _processorFormat = sourceDescription.Format;
    }

    private void DisposeVideoProcessor()
    {
        _processorOutputView?.Dispose();
        _processorOutputTexture?.Dispose();
        _videoProcessor?.Dispose();
        _videoProcessorEnumerator?.Dispose();
        _videoContext?.Dispose();
        _videoDevice?.Dispose();
        _processorOutputView = null;
        _processorOutputTexture = null;
        _videoProcessor = null;
        _videoProcessorEnumerator = null;
        _videoContext = null;
        _videoDevice = null;
        _processorInputWidth = _processorInputHeight = _processorOutputWidth = _processorOutputHeight = 0;
    }

    /// <summary>Reamostragem por vizinho mais próximo — barata de propósito (O(pixels de saída),
    /// não de entrada), porque o objetivo aqui é tirar carga do encoder de vídeo a jusante, não
    /// ganhar qualidade de imagem.</summary>
    internal static (int Width, int Height, byte[] Bgra) DownscaleIfNeeded(int width, int height, byte[] packed, int maxLongestDimension)
    {
        var (newWidth, newHeight) = OutputDimensions(width, height, maxLongestDimension);
        if (newWidth == width && newHeight == height) return (width, height, packed);
        var scale = (double)newWidth / width;
        var resized = new byte[newWidth * newHeight * 4];

        for (var y = 0; y < newHeight; y++)
        {
            var srcY = Math.Min(height - 1, (int)(y / scale));
            var srcRowStart = srcY * width * 4;
            var dstRowStart = y * newWidth * 4;
            for (var x = 0; x < newWidth; x++)
            {
                var srcIndex = srcRowStart + Math.Min(width - 1, (int)(x / scale)) * 4;
                var dstIndex = dstRowStart + x * 4;
                resized[dstIndex] = packed[srcIndex];
                resized[dstIndex + 1] = packed[srcIndex + 1];
                resized[dstIndex + 2] = packed[srcIndex + 2];
                resized[dstIndex + 3] = packed[srcIndex + 3];
            }
        }

        return (newWidth, newHeight, resized);
    }

    /// <summary>Heurística: um quadro onde todo pixel é idêntico ao primeiro por vários quadros seguidos
    /// normalmente significa que o Windows está entregando preto/branco de propósito (conteúdo protegido),
    /// não que o jogo realmente está exibindo uma cor sólida por meio segundo inteiro.</summary>
    internal static bool IsLikelyBlankFrame(ReadOnlySpan<byte> bgra)
    {
        if (bgra.Length < 4) return true;
        byte b = bgra[0], g = bgra[1], r = bgra[2];
        var pixelCount = bgra.Length / 4;
        // Amostra ~2000 pixels espalhados pelo quadro em vez de todos — ainda
        // detecta com sobra um quadro genuinamente sólido (é isso que a
        // heurística procura), sem custar 1 comparação por pixel a cada
        // quadro (em 1080p+ isso sozinho já competia com o resto do trabalho
        // por quadro). Em quadros pequenos (inclusive os de teste), o passo
        // mínimo de 1 pixel preserva a checagem exata de sempre.
        var strideInPixels = Math.Max(1, pixelCount / 2000);
        var stride = strideInPixels * 4;
        for (var i = stride; i < bgra.Length; i += stride)
            if (bgra[i] != b || bgra[i + 1] != g || bgra[i + 2] != r) return false;
        return true;
    }

    private static class NativeMethods
    {
        public const uint MONITOR_DEFAULTTONEAREST = 2;
        public const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left, Top, Right, Bottom;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct MONITORINFO
        {
            public int cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
        }
    }
}

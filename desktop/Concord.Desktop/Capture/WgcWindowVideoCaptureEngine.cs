using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Diagnostics;
using Concord.Desktop.Capture.Interop;
using Concord.Desktop.Encoding;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Windows.Foundation.Metadata;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;

namespace Concord.Desktop.Capture;

/// <summary>
/// Captura janela isolada via Windows Graphics Capture e monitor inteiro via
/// DXGI Desktop Duplication. Assim uma janela sobreposta nunca aparece na
/// transmissão do aplicativo, enquanto a captura de monitor preserva o
/// caminho de alta performance sem borda do WGC. Lança <see cref="NotSupportedException"/> antes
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
    public event EventHandler<CaptureRate>? RateMeasured;

    private ID3D11Device? _device;
    private ID3D11DeviceContext? _context;
    private FramePacer _pacer = new(CaptureQualityOptions.Default.FrameIntervalMicros);
    private long _lastPresentMicros = long.MinValue;
    private int _consecutiveBlankFrames;
    private volatile bool _isCapturing;

    /// <summary>Zero = capturando tela inteira, sem recorte. Não-zero = HWND
    /// da janela a recortar do monitor capturado a cada quadro.</summary>
    private IntPtr _hwnd;
    private IntPtr _targetWindow;
    private IntPtr _captureMonitorHandle;

    private GraphicsCaptureItem? _captureItem;
    private Direct3D11CaptureFramePool? _framePool;
    private GraphicsCaptureSession? _captureSession;
    private IDirect3DDevice? _winrtDevice;
    private Windows.Graphics.SizeInt32 _framePoolSize;
    private int _frameArrivedCalls;
    // Windows 11 24H2+: o WGC informa as regiões sujas de cada quadro (ver WgcDirtyRegionGate).
    private bool _dirtyRegionsReported;
    private readonly WgcDirtyRegionGate _dirtyGate = new();
    // Validação offline do encoder nativo (CONCORD_ENCODER_DUMP, ADR 0005 F0); null = desligado.
    private EncoderDump? _encoderDump;

    private IDXGIOutputDuplication? _duplication;
    private CancellationTokenSource? _duplicationCts;
    private Task? _duplicationLoopTask;
    private int? _previousProcessGpuPriority;

    // Anel de texturas de staging (GPU→CPU), ver StagingRing: copiar o quadro
    // N enquanto o N-1 ainda está na fila da GPU, sem a thread de captura
    // parar num Map síncrono a cada quadro. Três slots cobrem a latência de
    // GPU de um jogo pesado (~2 quadros) sem acumular atraso. As texturas são
    // reutilizadas entre quadros e só recriadas quando o tamanho capturado
    // muda — recriar textura a cada quadro sobrecarrega o driver.
    private const int StagingSlotCount = 3;
    // Com cópia pendente na GPU, o AcquireNextFrame espera no máximo isto antes
    // de voltar e conferir se algum slot já ficou legível.
    private const uint PendingPollTimeoutMs = 1;
    private const uint IdleAcquireTimeoutMs = 500;
    private readonly object _disposeLock = new();
    private readonly ID3D11Texture2D?[] _stagingTextures = new ID3D11Texture2D?[StagingSlotCount];
    private readonly StagingRing _ring = new(StagingSlotCount);
    private readonly MappedMemory _mappedMemory = new();
    private readonly Func<int, StagedFrame, bool> _tryReadReadySlot;
    private CapturePipelineStats _stats = new(Stopwatch.Frequency);
    // Fecha a janela de 1 s dos contadores mesmo sem quadro nenhum (WGC parado não chama
    // FrameArrived): é o que deixa a página saber que a fonte está parada, não engasgando.
    private System.Threading.Timer? _rateTimer;
    private int _stagingWidth;
    private int _stagingHeight;
    private Format _stagingFormat;
    private byte[]? _managedFrameBuffer;

    // O frame só cruza GPU→CPU depois de já estar no tamanho solicitado e,
    // quando o driver aceita, já em NV12 (1,5 B/px): em 1080p a leitura cai
    // de ~8 MiB para ~3 MiB por quadro e o Chromium deixa de converter
    // BGRA→NV12 na CPU antes do encoder de hardware. Ver GpuFrameProcessor.
    private GpuFrameProcessor? _processor;
    private bool _gpuDownscaleUnavailable;
    private bool _nv12Unavailable;

    public WgcWindowVideoCaptureEngine() => _tryReadReadySlot = (slot, frame) => TryReadSlot(slot, frame, wait: false);

    public bool IsCapturing => _isCapturing;

    private void Diag(string message)
    {
        Diagnostic?.Invoke(this, message);
        CaptureTrace.Write(message);
    }

    public static bool IsSupportedByOs() => GraphicsCaptureSession.IsSupported();

    [SupportedOSPlatform("windows10.0.19041.0")]
    public async Task StartAsync(long handle, CaptureTargetKind kind, CaptureQualityOptions quality, CancellationToken cancellationToken)
    {
        if (_isCapturing) throw new InvalidOperationException("Esta instância já está capturando.");
        _quality = quality;
        var nativeHandle = new IntPtr(handle);

        if (kind == CaptureTargetKind.Window)
        {
            if (!NativeMethods.IsWindow(nativeHandle))
                throw new NotSupportedException("A janela selecionada não existe mais.");
            // Minimizada não entrega quadro: quem a escolheu quer transmiti-la, então ela volta como estava antes de minimizar.
            var restored = await MinimizedWindowRestore.EnsureRestoredAsync(
                () => NativeMethods.IsIconic(nativeHandle),
                () => { NativeMethods.ShowWindow(nativeHandle, NativeMethods.SW_RESTORE); Diag("Janela minimizada restaurada para a captura."); },
                Task.Delay, MinimizedWindowRestore.DefaultTimeout, cancellationToken).ConfigureAwait(true);
            if (!restored) throw new NotSupportedException(MinimizedWindowRestore.StillMinimizedMessage);
            if (!NativeMethods.IsWindow(nativeHandle))
                throw new NotSupportedException("A janela selecionada não existe mais.");
            if (!IsSupportedByOs())
            {
                Diag("Windows Graphics Capture indisponível nesta versão do Windows.");
                StartFallbackWindowCapture(nativeHandle);
                return;
            }
            StartWindowCapture(nativeHandle);
            return;
        }

        // Tela inteira: nativeHandle já É o HMONITOR (ver ProcessEnumerator.
        // ListScreenTargets). Janela: descobre o monitor onde ela está agora
        // — se ela se mover pra outro monitor durante a captura, o recorte
        // (TryCropToWindow) vai ficar incorreto até a captura ser reiniciada.
        var targetMonitor = nativeHandle;

        Diag($"StartAsync: kind={kind} hwnd={nativeHandle} targetMonitor={targetMonitor}, chamando StartDesktopDuplication");
        StartDesktopDuplication(targetMonitor, IntPtr.Zero);
        Diag("StartAsync: StartDesktopDuplication retornou ok");
        _isCapturing = true;
        return;
    }

    /// <summary>Janela sem WGC. Em tela cheia (cobre o monitor), DXGI Desktop Duplication do
    /// monitor recortado na janela: <c>PrintWindow</c> a cada quadro tiraria o jogo da tela
    /// cheia e o minimizaria (ver <see cref="ProcessEnumerator.ChooseWindowThumbnail"/>).
    /// Fora disso, <c>PrintWindow</c> (GDI), que isola a janela de sobreposições.</summary>
    private void StartFallbackWindowCapture(IntPtr windowHandle)
    {
        if (ProcessEnumerator.CoversItsMonitor(windowHandle))
        {
            var monitor = NativeMethods.MonitorFromWindow(windowHandle, NativeMethods.MONITOR_DEFAULTTONEAREST);
            Diag($"Janela hwnd={windowHandle} em tela cheia: capturando o monitor por DXGI, recortado na janela.");
            StartDesktopDuplication(monitor, windowHandle);
            _isCapturing = true;
            return;
        }
        Diag($"Capturando a janela hwnd={windowHandle} por PrintWindow (GDI).");
        StartGdiWindowCapture(windowHandle);
    }

    [SupportedOSPlatform("windows10.0.19041.0")]
    private void StartWindowCapture(IntPtr windowHandle)
    {
        GraphicsCaptureItem item;
        try { item = GraphicsCaptureItemInterop.CreateForWindow(windowHandle); }
        catch (COMException ex)
        {
            // O WGC recusou a janela (algumas janelas antigas/de sistema). PrintWindow ainda
            // costuma conseguir; se o conteúdo for protegido, sai preto e a detecção de quadro
            // em branco encerra com "conteúdo protegido", como no WGC.
            Diag($"O WGC recusou a janela hwnd={windowHandle} (0x{ex.HResult:X8}).");
            StartFallbackWindowCapture(windowHandle);
            return;
        }

        var monitor = NativeMethods.MonitorFromWindow(windowHandle, NativeMethods.MONITOR_DEFAULTTONEAREST);
        var (device, winrtDevice) = Direct3D11Interop.CreateCaptureDevice(monitor);
        _device = device;
        _winrtDevice = winrtDevice;
        _context = device.ImmediateContext;
        _targetWindow = windowHandle;
        _hwnd = IntPtr.Zero; // a textura WGC já contém somente a janela; nunca recortar o desktop.
        _captureMonitorHandle = monitor;
        _pacer = new FramePacer(_quality.FrameIntervalMicros);
        _lastPresentMicros = long.MinValue;
        _consecutiveBlankFrames = 0;
        _nv12Unavailable = !Configuration.DesktopEnvironment.CaptureNv12Enabled;
        _encoderDump = EncoderDump.FromEnvironment(Diag);
        _ring.Clear();
        _stats = new CapturePipelineStats(Stopwatch.Frequency);
        CapturePriority.RaiseDeviceGpuThreadPriority(device, Diag);
        _previousProcessGpuPriority = CapturePriority.RaiseProcessGpuPriority(Diag);

        _framePoolSize = item.Size;
        var framePool = Direct3D11CaptureFramePool.CreateFreeThreaded(
            winrtDevice, DirectXPixelFormat.B8G8R8A8UIntNormalized, numberOfBuffers: 3, _framePoolSize);
        var session = framePool.CreateCaptureSession(item);
        item.Closed += OnCaptureItemClosed;
        framePool.FrameArrived += OnWindowFrameArrived;
        _captureItem = item;
        _framePool = framePool;
        _captureSession = session;
        _frameArrivedCalls = 0;
        // Sem o contorno amarelo do WGC (Windows 11). Não muda o que é capturado:
        // a textura continua sendo só a janela, isolada de sobreposições.
        var borderless = GraphicsCaptureItemInterop.TryDisableCaptureBorder(session, Diag);
        Diag($"Borda do WGC {(borderless ? "desligada" : "mantida")} para hwnd={windowHandle}.");
        _dirtyGate.Reset();
        _dirtyRegionsReported = TryLimitUpdatesAndReportDirtyRegions(session);
        _isCapturing = true;
        try { session.StartCapture(); }
        catch
        {
            _isCapturing = false;
            throw;
        }
        StartRateTimer();
        Diag($"Captura WGC isolada iniciada para hwnd={windowHandle}.");
    }

    /// <summary>
    /// Compatibilidade: janela que o WGC recusa (ou Windows sem WGC) é capturada com
    /// <c>PrintWindow(PW_RENDERFULLCONTENT)</c> num DIB BGRA, no ritmo do <see cref="FramePacer"/>,
    /// publicando pelo mesmo <see cref="FrameCaptured"/>. É CPU e mais lento que o WGC, mas
    /// ainda isola a janela de sobreposições. Thread própria (MMCSS "Capture"), controlada
    /// pelos mesmos <c>_duplicationCts</c>/<c>_duplicationLoopTask</c> do laço DXGI — os dois
    /// nunca rodam juntos numa instância.
    /// </summary>
    private void StartGdiWindowCapture(IntPtr windowHandle)
    {
        _targetWindow = windowHandle;
        _hwnd = IntPtr.Zero;
        _pacer = new FramePacer(_quality.FrameIntervalMicros);
        _consecutiveBlankFrames = 0;
        _stats = new CapturePipelineStats(Stopwatch.Frequency);
        _duplicationCts = new CancellationTokenSource();
        var token = _duplicationCts.Token;
        var loopExited = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _duplicationLoopTask = loopExited.Task;
        var thread = new Thread(() =>
        {
            try
            {
                using var priority = CapturePriority.EnterCaptureThread(Diag);
                GdiCaptureLoop(windowHandle, token);
            }
            catch (Exception ex)
            {
                Diag($"A captura por PrintWindow foi interrompida: {ex.GetType().Name} — {ex.Message}");
                if (!token.IsCancellationRequested) StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.Error);
            }
            finally { loopExited.TrySetResult(); }
        })
        { IsBackground = true, Name = "Dispeak: captura GDI" };
        _isCapturing = true;
        thread.Start();
        StartRateTimer();
        Diag($"Captura por PrintWindow iniciada para hwnd={windowHandle}.");
    }

    private void GdiCaptureLoop(IntPtr window, CancellationToken token)
    {
        // Timer de alta resolução (Windows 10 1803+): o Sleep/WaitOne comum anda em degraus de
        // ~15,6 ms e transformava 30 fps em ~21 (medido: 86 quadros em 4 s). Sem ele, WaitOne.
        using var timer = HighResolutionTimer.TryCreate();
        var intervalTicks = _quality.FrameIntervalMicros * Stopwatch.Frequency / 1_000_000;
        var nextDue = Stopwatch.GetTimestamp();
        var screenDc = NativeMethods.GetDC(IntPtr.Zero);
        var memoryDc = NativeMethods.CreateCompatibleDC(screenDc);
        IntPtr bitmap = IntPtr.Zero, previousBitmap = IntPtr.Zero, bits = IntPtr.Zero;
        int bitmapWidth = 0, bitmapHeight = 0, failures = 0;
        try
        {
            while (!token.IsCancellationRequested)
            {
                var started = Stopwatch.GetTimestamp();
                if (!NativeMethods.IsWindow(window))
                {
                    StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.WindowClosed);
                    return;
                }
                // Minimizada: espera restaurar, como o WGC (que só drena o frame pool).
                if (!NativeMethods.IsIconic(window) && NativeMethods.GetWindowRect(window, out var windowRect) &&
                    GdiCaptureRect(windowRect, TryGetExtendedFrameBounds(window)) is { } crop)
                {
                    var (fullWidth, fullHeight) = (windowRect.Right - windowRect.Left, windowRect.Bottom - windowRect.Top);
                    if (bitmap == IntPtr.Zero || fullWidth != bitmapWidth || fullHeight != bitmapHeight)
                    {
                        if (bitmap != IntPtr.Zero) { NativeMethods.SelectObject(memoryDc, previousBitmap); NativeMethods.DeleteObject(bitmap); }
                        var info = new NativeMethods.BITMAPINFOHEADER
                        {
                            biSize = Marshal.SizeOf<NativeMethods.BITMAPINFOHEADER>(),
                            biWidth = fullWidth,
                            biHeight = -fullHeight, // negativo = de cima para baixo, como a textura
                            biPlanes = 1,
                            biBitCount = 32,
                        };
                        bitmap = NativeMethods.CreateDIBSection(memoryDc, ref info, 0, out bits, IntPtr.Zero, 0);
                        if (bitmap == IntPtr.Zero) throw new InvalidOperationException($"CreateDIBSection {fullWidth}x{fullHeight} falhou.");
                        previousBitmap = NativeMethods.SelectObject(memoryDc, bitmap);
                        (bitmapWidth, bitmapHeight) = (fullWidth, fullHeight);
                    }
                    _stats.FrameAcquired();
                    var timestampMicros = QpcToMicroseconds(Stopwatch.GetTimestamp());
                    if (!_pacer.ShouldPublish(timestampMicros)) _stats.FrameSkippedByFps();
                    else if (NativeMethods.PrintWindow(window, memoryDc, NativeMethods.PW_RENDERFULLCONTENT))
                    {
                        NativeMethods.GdiFlush();
                        failures = 0;
                        DeliverGdiFrame(bits, bitmapWidth * 4, bitmapHeight, crop, timestampMicros, Stopwatch.GetTimestamp() - started);
                    }
                    else if (++failures == 15)
                    {
                        Diag($"PrintWindow falhou 15 vezes seguidas para hwnd={window}; encerrando a captura.");
                        StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.Error);
                        return;
                    }
                }
                // Agenda pelo horário absoluto do próximo quadro; atrasado demais, recomeça de agora.
                nextDue += intervalTicks;
                var now = Stopwatch.GetTimestamp();
                if (nextDue < now - intervalTicks) nextDue = now;
                var waitMicros = Math.Max(500, (nextDue - now) * 1_000_000 / Stopwatch.Frequency);
                if (timer is not null) timer.Wait(waitMicros, token);
                else token.WaitHandle.WaitOne((int)Math.Max(1, waitMicros / 1000));
            }
        }
        finally
        {
            if (bitmap != IntPtr.Zero) { NativeMethods.SelectObject(memoryDc, previousBitmap); NativeMethods.DeleteObject(bitmap); }
            NativeMethods.DeleteDC(memoryDc);
            NativeMethods.ReleaseDC(IntPtr.Zero, screenDc);
        }
    }

    private NativeMethods.RECT? TryGetExtendedFrameBounds(IntPtr window) =>
        NativeMethods.DwmGetWindowAttribute(window, NativeMethods.DWMWA_EXTENDED_FRAME_BOUNDS, out var bounds, Marshal.SizeOf<NativeMethods.RECT>()) == 0 ? bounds : null;

    /// <summary>Retângulo a publicar dentro do DIB do <c>PrintWindow</c> (que cobre o
    /// <c>GetWindowRect</c> inteiro, com a borda invisível de redimensionamento do Windows 10/11):
    /// só a parte visível da janela (<c>DWMWA_EXTENDED_FRAME_BOUNDS</c>), com lados pares.
    /// Null quando a janela tem menos de 2×2 px.</summary>
    private static (int Left, int Top, int Width, int Height)? GdiCaptureRect(NativeMethods.RECT window, NativeMethods.RECT? visible) =>
        GdiCaptureRect(window.Left, window.Top, window.Right, window.Bottom,
            visible is { } v ? (v.Left, v.Top, v.Right, v.Bottom) : null);

    internal static (int Left, int Top, int Width, int Height)? GdiCaptureRect(int left, int top, int right, int bottom, (int Left, int Top, int Right, int Bottom)? visible)
    {
        var (width, height) = (right - left, bottom - top);
        if (width < 2 || height < 2) return null;
        var (cropLeft, cropTop, cropWidth, cropHeight) = visible is { } v
            ? (v.Left - left, v.Top - top, v.Right - v.Left, v.Bottom - v.Top)
            : (0, 0, width, height);
        if (cropWidth < 2 || cropHeight < 2) (cropLeft, cropTop, cropWidth, cropHeight) = (0, 0, width, height);
        return ClampAndEvenRect(width, height, cropLeft, cropTop, cropWidth, cropHeight);
    }

    /// <summary>Mesma entrega do caminho de GPU (<see cref="Deliver"/>), a partir do DIB:
    /// redução por CPU se passar do limite, detecção de quadro protegido e publicação.</summary>
    private void DeliverGdiFrame(IntPtr bits, int pitch, int bitmapHeight, (int Left, int Top, int Width, int Height) crop, long timestampMicros, long captureTicks)
    {
        var (left, top, width, height) = crop;
        var start = bits + top * pitch + left * 4;
        var source = new MappedSubresource { DataPointer = start, RowPitch = (uint)pitch };
        ReadOnlyMemory<byte> pixels;
        var (outputWidth, outputHeight) = OutputDimensions(width, height, _quality.MaxLongestDimension);
        if (outputWidth != width || outputHeight != height)
        {
            var resized = DownscaleIfNeeded(width, height, CopyTight(source, width * 4, height), _quality.MaxLongestDimension);
            (width, height, pixels) = (resized.Width, resized.Height, resized.Bgra);
        }
        else if ((long)(top + height) * pitch <= (long)bitmapHeight * pitch - left * 4)
        {
            // As linhas do recorte com o pitch do DIB inteiro cabem no DIB: sem cópia.
            pixels = _mappedMemory.Wrap(start, checked(pitch * height));
        }
        else pixels = CopyTight(source, width * 4, height);
        var stride = pixels.Length / height;

        if (IsLikelyBlankFrame(pixels.Span, width, height, stride)) _consecutiveBlankFrames++; else _consecutiveBlankFrames = 0;
        if (BlankStreakMeansProtected())
        {
            StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.ProtectedContent);
            return;
        }
        var publishStarted = Stopwatch.GetTimestamp();
        FrameCaptured?.Invoke(this, new VideoFrameCaptured(width, height, pixels, timestampMicros, CapturedPixelFormat.Bgra));
        _stats.FramePublished(captureTicks, Stopwatch.GetTimestamp() - publishStarted);
    }

    private void OnCaptureItemClosed(GraphicsCaptureItem sender, object args)
    {
        if (_isCapturing) StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.WindowClosed);
    }

    private void OnWindowFrameArrived(Direct3D11CaptureFramePool sender, object args)
    {
        if (!_isCapturing || _targetWindow == IntPtr.Zero) return;
        lock (_disposeLock)
        {
            if (_device is not null && _ring.HasPending) _ring.Drain(_tryReadReadySlot);
            if (_device is not null && _ring.IsFull) CompleteOldestBlocking();
        }
        Windows.Graphics.SizeInt32? resizedTo = null;
        var frameIndex = 0;
        try
        {
            using (var frame = sender.TryGetNextFrame())
            {
                if (frame is null) return;
                // Drena o frame pool enquanto minimizada, mas não encerra a
                // sessão. Ao restaurar a janela, os próximos quadros voltam
                // pela mesma publicação, sem o ciclo para/inicia/fantasma.
                if (NativeMethods.IsIconic(_targetWindow)) return;
                // Conteúdo idêntico ao quadro anterior do WGC: não conta como quadro da fonte
                // (é a janela parada) e não vai para a GPU nem para a ponte.
                if (!_dirtyGate.ShouldConsider(_dirtyRegionsReported ? DirtyRegionCount(frame) : null)) return;
                _stats.FrameAcquired();
                var timestampMicros = frame.SystemRelativeTime.Ticks / 10;
                if (!_pacer.ShouldPublish(timestampMicros)) { _stats.FrameSkippedByFps(); return; }
                frameIndex = Interlocked.Increment(ref _frameArrivedCalls);
                using var texture = Direct3D11Interop.GetTextureFromSurface(frame.Surface);
                SubmitCapturedTexture(texture, timestampMicros, frameIndex);
                _dirtyGate.Published();
                if (frame.ContentSize.Width > 0 && frame.ContentSize.Height > 0 &&
                    (frame.ContentSize.Width != _framePoolSize.Width || frame.ContentSize.Height != _framePoolSize.Height))
                    resizedTo = frame.ContentSize;
            }
            if (resizedTo is { } size)
            {
                _framePoolSize = size;
                sender.Recreate(_winrtDevice!, DirectXPixelFormat.B8G8R8A8UIntNormalized, 3, size);
                _dirtyGate.Reset();
            }
            lock (_disposeLock)
            {
                if (_device is not null && _ring.HasPending) _ring.Drain(_tryReadReadySlot);
            }
        }
        catch (Exception ex)
        {
            Diag($"Quadro WGC #{frameIndex} falhou: {ex.GetType().Name} — {ex.Message}");
        }
    }

    /// <summary>
    /// Windows 11 24H2+ (build 26100): <c>MinUpdateInterval</c> no intervalo do fps alvo, para
    /// o WGC não compor quadros que o <see cref="FramePacer"/> jogaria fora (o jogo a 144 Hz
    /// fazia o DWM copiar 144 quadros/s para publicarmos 60), e regiões sujas em modo
    /// <c>ReportOnly</c>, para descartar quadro idêntico (<see cref="WgcDirtyRegionGate"/>).
    /// Sem a API, nada muda. Devolve se as regiões sujas passaram a ser informadas.
    /// </summary>
    private bool TryLimitUpdatesAndReportDirtyRegions(GraphicsCaptureSession session)
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 26100)) return false;
        const string sessionClass = "Windows.Graphics.Capture.GraphicsCaptureSession";
        var dirtyRegions = false;
        try
        {
            if (ApiInformation.IsPropertyPresent(sessionClass, nameof(GraphicsCaptureSession.MinUpdateInterval)))
            {
                session.MinUpdateInterval = TimeSpan.FromTicks(_quality.FrameIntervalMicros * 10);
                Diag($"WGC: intervalo mínimo entre quadros {_quality.FrameIntervalMicros / 1000.0:0.0} ms ({_quality.TargetFps} fps).");
            }
            if (ApiInformation.IsPropertyPresent(sessionClass, nameof(GraphicsCaptureSession.DirtyRegionMode)))
            {
                session.DirtyRegionMode = GraphicsCaptureDirtyRegionMode.ReportOnly;
                dirtyRegions = true;
                Diag("WGC: regiões sujas informadas; quadro sem mudança não é publicado.");
            }
        }
        catch (Exception ex)
        {
            Diag($"WGC: intervalo mínimo/regiões sujas recusados ({ex.GetType().Name}: {ex.Message}); segue como antes.");
            return false;
        }
        return dirtyRegions;
    }

    private static int? DirtyRegionCount(Direct3D11CaptureFrame frame)
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 26100)) return null;
        try { return frame.DirtyRegions.Count; }
        catch { return null; } // sem informação: o quadro segue, como antes
    }

    private void StartDesktopDuplication(IntPtr hMonitor, IntPtr cropWindowHandle)
    {
        var (device, duplication) = Direct3D11Interop.CreateDesktopDuplication(hMonitor, Diag);
        _device = device;
        _context = device.ImmediateContext;
        _duplication = duplication;
        _hwnd = cropWindowHandle;
        _captureMonitorHandle = hMonitor;
        _pacer = new FramePacer(_quality.FrameIntervalMicros);
        _lastPresentMicros = long.MinValue;
        _consecutiveBlankFrames = 0;
        _nv12Unavailable = !Configuration.DesktopEnvironment.CaptureNv12Enabled;
        if (_nv12Unavailable) Diag("CONCORD_CAPTURE_NV12=0: quadros em BGRA, conversão para NV12 fica com o Chromium.");
        _encoderDump = EncoderDump.FromEnvironment(Diag);
        _ring.Clear();
        _stats = new CapturePipelineStats(Stopwatch.Frequency);

        // Com o jogo saturando a GPU, a cópia da tela entrava na fila do
        // escalonador de GPU atrás do quadro inteiro do jogo. Ver CapturePriority.
        CapturePriority.RaiseDeviceGpuThreadPriority(device, Diag);
        _previousProcessGpuPriority = CapturePriority.RaiseProcessGpuPriority(Diag);

        _duplicationCts = new CancellationTokenSource();
        var token = _duplicationCts.Token;
        var loopExited = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _duplicationLoopTask = loopExited.Task;
        // Thread própria, não o pool: o loop é longo e bloqueante por natureza
        // (AcquireNextFrame), e com a CPU perto de 100% uma thread de pool em
        // prioridade normal era preterida pelas threads do jogo — o quadro
        // ficava pronto e ninguém o buscava. A prioridade (MMCSS "Capture") é
        // da thread, então precisa ser uma thread que é só nossa.
        var thread = new Thread(() =>
        {
            try
            {
                using var priority = CapturePriority.EnterCaptureThread(Diag);
                DuplicationLoop(token);
            }
            catch (Exception ex)
            {
                Diag($"A captura DXGI foi interrompida: {ex.GetType().Name} — {ex.Message}");
            }
            finally { loopExited.TrySetResult(); }
        })
        { IsBackground = true, Name = "Dispeak: captura DXGI" };
        thread.Start();
        StartRateTimer();
    }

    /// <summary>Taxa da fonte e da publicação a cada ~1 s (e o resumo do trace, se ligado),
    /// nos dois caminhos — fora da thread de captura, então nunca a atrasa.</summary>
    private bool TargetWindowMinimized()
    {
        var window = _targetWindow != IntPtr.Zero ? _targetWindow : _hwnd;
        return window != IntPtr.Zero && NativeMethods.IsIconic(window);
    }

    private void StartRateTimer()
    {
        _rateTimer?.Dispose();
        _rateTimer = new System.Threading.Timer(_ =>
        {
            if (!_isCapturing || _stats.TryCloseWindow(Stopwatch.GetTimestamp(), out var rate) is not { } summary) return;
            if (CaptureTrace.Enabled) CaptureTrace.Write(summary);
            RateMeasured?.Invoke(this, rate with { SourceMinimized = TargetWindowMinimized() });
        }, null, TimeSpan.FromMilliseconds(250), TimeSpan.FromMilliseconds(250));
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

            // Anel cheio: a GPU está 3 quadros atrás. Espera o mais antigo AQUI,
            // antes de pegar o próximo quadro do DXGI — nunca com um quadro
            // adquirido na mão (segurá-lo atrasa a composição do DWM).
            lock (_disposeLock)
            {
                if (_device is not null && _ring.IsFull) CompleteOldestBlocking();
            }

            IDXGIResource? desktopResource = null;
            var acquired = false;
            try
            {
                var result = _duplication!.AcquireNextFrame(_ring.HasPending ? PendingPollTimeoutMs : IdleAcquireTimeoutMs, out var frameInfo, out desktopResource);
                if (result != Vortice.DXGI.ResultCode.WaitTimeout)
                {
                    if (result.Failure)
                    {
                        StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.Error);
                        return;
                    }
                    acquired = true;
                    // LastPresentTime == 0: só o ponteiro mudou, sem quadro novo.
                    if (frameInfo.LastPresentTime != 0)
                    {
                        frameIndex++;
                        _stats.FrameAcquired();
                        // LastPresentTime é QueryPerformanceCounter, não DateTime ticks.
                        // Tratar QPC como 100 ns só funciona por acaso em algumas máquinas
                        // e produz pacing irregular nas demais.
                        // Ritmo e carimbo pelo relógio monotônico NA AQUISIÇÃO, não pelo
                        // LastPresentTime do DXGI: ele não avança a cada aquisição (outras
                        // janelas atualizando, apresentação repetida). Com ele, o filtro de fps
                        // ficava sem fichas e descartava tudo (trace da 1.0.7: 45 do DXGI → 12,5
                        // publicados) e a página empilhava quadros com o mesmo horário, o que
                        // trava a reprodução de quem assiste.
                        var presentMicros = QpcToMicroseconds(frameInfo.LastPresentTime);
                        if (presentMicros <= _lastPresentMicros) _stats.PresentTimeNotAdvancing();
                        _lastPresentMicros = presentMicros;
                        var timestampMicros = QpcToMicroseconds(Stopwatch.GetTimestamp());
                        if (!_pacer.ShouldPublish(timestampMicros))
                        {
                            _stats.FrameSkippedByFps();
                        }
                        else
                        {
                            using var sourceTexture = desktopResource.QueryInterface<ID3D11Texture2D>();
                            SubmitCapturedTexture(sourceTexture, timestampMicros, frameIndex);
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Diag($"DuplicationLoop #{frameIndex} EXCEÇÃO: {ex.GetType().Name} - {ex.Message}");
                StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.Error);
                return;
            }
            finally
            {
                desktopResource?.Dispose();
                // A cópia já foi enviada à GPU (e o Flush a submeteu): o quadro
                // do DXGI volta para o DWM agora, sem esperar a cópia terminar
                // — a ordem na fila da GPU garante que ela lê o quadro certo.
                if (acquired) { try { _duplication?.ReleaseFrame(); } catch { } }
            }

            // Só agora, com o quadro do DXGI já devolvido, lê o que a GPU já
            // terminou de copiar — sem bloquear (DoNotWait).
            lock (_disposeLock)
            {
                if (_device is not null && _ring.HasPending) _ring.Drain(_tryReadReadySlot);
            }
        }
    }

    /// <summary>Lê o slot mais antigo esperando a GPU (Map síncrono). Só usado
    /// com o anel cheio — o caso normal é <see cref="TryReadSlot"/> sem espera.</summary>
    private void CompleteOldestBlocking()
    {
        if (!_ring.TryPeekOldest(out var slot, out var frame)) return;
        var started = Stopwatch.GetTimestamp();
        TryReadSlot(slot, frame, wait: true);
        _ring.CompleteOldest();
        _stats.BlockedOnFullRing(Stopwatch.GetTimestamp() - started);
    }

    private void CompleteAllPendingBlocking()
    {
        while (_ring.HasPending) CompleteOldestBlocking();
    }

    public async Task StopAsync()
    {
        if (!_isCapturing && _device is null && _duplication is null && _captureSession is null && _framePool is null) return;
        _isCapturing = false;
        _rateTimer?.Dispose();
        _rateTimer = null;

        if (_captureItem is not null) _captureItem.Closed -= OnCaptureItemClosed;
        if (_framePool is not null) _framePool.FrameArrived -= OnWindowFrameArrived;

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
        // _device/as texturas de staging no meio de um SubmitCapturedTexture ainda
        // em andamento.
        lock (_disposeLock)
        {
            try { _captureSession?.Dispose(); } catch (ObjectDisposedException) { }
            try { _framePool?.Dispose(); } catch (ObjectDisposedException) { }
            _duplication?.Dispose();
            _encoderDump?.Dispose(); // antes do device: o encoder usa o device da captura
            _encoderDump = null;
            DisposeVideoProcessor();
            DisposeStagingTextures();
            _ring.Clear();
            _context?.Dispose();
            _device?.Dispose();

            _duplication = null;
            _captureSession = null;
            _framePool = null;
            _captureItem = null;
            _winrtDevice = null;
            _context = null;
            _device = null;
            _managedFrameBuffer = null;
        }
        CapturePriority.RestoreProcessGpuPriority(_previousProcessGpuPriority);
        _previousProcessGpuPriority = null;
        _hwnd = IntPtr.Zero;
        _targetWindow = IntPtr.Zero;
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
    /// pra quem assistia, ainda mais em taxas de quadro mais altas. Só ENVIA a
    /// cópia (e a redução na GPU, quando precisa) para o próximo slot do anel e
    /// a submete com <c>Flush</c> — a leitura acontece depois, em
    /// <see cref="TryReadSlot"/>, quando a GPU já terminou. Não descarta
    /// <paramref name="sourceTexture"/> — isso é responsabilidade de quem chamou.
    /// </summary>
    private void SubmitCapturedTexture(ID3D11Texture2D sourceTexture, long timestampMicros, int diagnosticIndex)
    {
        try
        {
            // StopAsync (chamado da UI) pode disposar _device/_context/
            // texturas bem no meio de um quadro em voo — o lock evita usar
            // objeto COM já descartado.
            lock (_disposeLock)
            {
                if (_device is null || _context is null || !_isCapturing)
                {
                    if (diagnosticIndex <= 8) Diag($"#{diagnosticIndex} saiu dentro do lock: device={_device is not null} context={_context is not null} isCapturing={_isCapturing}");
                    return;
                }
                var description = sourceTexture.Description;
                var monitorWidth = (int)description.Width;
                var monitorHeight = (int)description.Height;
                if (diagnosticIndex <= 8) Diag($"#{diagnosticIndex} textura obtida {monitorWidth}x{monitorHeight} formato={description.Format}");

                int copyLeft = 0, copyTop = 0, copyWidth = monitorWidth, copyHeight = monitorHeight;
                if (_hwnd != IntPtr.Zero)
                {
                    var cropRect = TryGetWindowCropRect(monitorWidth, monitorHeight);
                    if (cropRect is null)
                    {
                        if (diagnosticIndex <= 8) Diag($"#{diagnosticIndex} recorte da janela falhou, pulando quadro");
                        return;
                    }
                    (copyLeft, copyTop, copyWidth, copyHeight) = cropRect.Value;
                    if (diagnosticIndex <= 8) Diag($"#{diagnosticIndex} recorte da janela {copyWidth}x{copyHeight} em ({copyLeft},{copyTop})");
                }

                if (!_nv12Unavailable && copyWidth >= 2 && copyHeight >= 2)
                {
                    // NV12 é 4:2:0: o retângulo precisa de lados pares. A janela
                    // já vem par (ClampAndEvenRect); só um monitor de lado ímpar
                    // perde a última coluna/linha, que o encoder cortaria igual.
                    var (evenWidth, evenHeight) = (copyWidth & ~1, copyHeight & ~1);
                    var (nv12Width, nv12Height) = OutputDimensions(evenWidth, evenHeight, _quality.MaxLongestDimension);
                    try
                    {
                        ProcessOnGpu(sourceTexture, description, copyLeft, copyTop, evenWidth, evenHeight, nv12Width, nv12Height, Format.NV12);
                        // Só com CONCORD_ENCODER_DUMP: cópia GPU→GPU da mesma saída NV12 para o
                        // encoder nativo, ao lado do caminho de sempre (que segue igual abaixo).
                        _encoderDump?.Submit(_device, _processor!.OutputTexture!, nv12Width, nv12Height, _quality.TargetFps, timestampMicros);
                        Commit(nv12Width, nv12Height, timestampMicros, CapturedPixelFormat.Nv12);
                        return;
                    }
                    catch (Exception ex)
                    {
                        _nv12Unavailable = true;
                        DisposeVideoProcessor();
                        Diag($"Conversão para NV12 na GPU indisponível ({ex.GetType().Name}: {ex.Message}); quadros seguem em BGRA.");
                    }
                }

                var (outputWidth, outputHeight) = OutputDimensions(copyWidth, copyHeight, _quality.MaxLongestDimension);
                var needsDownscale = outputWidth != copyWidth || outputHeight != copyHeight;
                if (needsDownscale && !_gpuDownscaleUnavailable)
                {
                    try
                    {
                        ProcessOnGpu(sourceTexture, description, copyLeft, copyTop, copyWidth, copyHeight, outputWidth, outputHeight, description.Format);
                        Commit(outputWidth, outputHeight, timestampMicros, CapturedPixelFormat.Bgra);
                        return;
                    }
                    catch (Exception ex)
                    {
                        _gpuDownscaleUnavailable = true;
                        Diag($"Redução na GPU indisponível ({ex.GetType().Name}); usando compatibilidade por CPU.");
                    }
                }

                // Sem redução, ou redução por CPU (na leitura, ver Deliver): o
                // slot recebe o recorte no tamanho original.
                EnsureStagingTextures(description, description.Format, copyWidth, copyHeight);
                CopyRegionToStaging(_stagingTextures[_ring.NextWriteSlot]!, sourceTexture, copyLeft, copyTop, copyWidth, copyHeight);
                Commit(copyWidth, copyHeight, timestampMicros, CapturedPixelFormat.Bgra);
            }
        }
        catch (Exception ex)
        {
            Diag($"#{diagnosticIndex} EXCEÇÃO: {ex.GetType().Name} - {ex.Message}");
        }
    }

    private void Commit(int width, int height, long timestampMicros, CapturedPixelFormat format)
    {
        // Sem Flush, a cópia ficaria no buffer de comandos do driver até a
        // próxima chamada que force a submissão — com o Map sem espera, isso
        // podia ser só no quadro seguinte.
        _context!.Flush();
        _ring.Commit(new StagedFrame(width, height, timestampMicros, Stopwatch.GetTimestamp(), format));
    }

    /// <summary>Mapeia o slot e entrega o quadro. Com <paramref name="wait"/>
    /// falso usa <c>DoNotWait</c>: se a GPU ainda não terminou a cópia, devolve
    /// false na hora em vez de parar a thread de captura.</summary>
    private bool TryReadSlot(int slot, StagedFrame frame, bool wait)
    {
        var texture = _stagingTextures[slot]!;
        var result = _context!.Map(texture, 0, MapMode.Read, wait ? Vortice.Direct3D11.MapFlags.None : Vortice.Direct3D11.MapFlags.DoNotWait, out var mapped);
        if (result == Vortice.DXGI.ResultCode.WasStillDrawing) return false;
        if (result.Failure)
        {
            Diag($"Leitura do slot {slot} falhou (0x{result.Code:X8}); quadro descartado.");
            return true; // descarta o quadro: tentar de novo o mesmo slot travaria o anel
        }
        var gpuTicks = Stopwatch.GetTimestamp() - frame.SubmittedAtTicks;
        try { Deliver(mapped, frame, gpuTicks); }
        catch (Exception ex) { Diag($"Entrega do quadro falhou: {ex.GetType().Name} - {ex.Message}"); }
        finally { _context.Unmap(texture, 0); }
        return true;
    }

    /// <summary>Entrega o quadro DIRETO da memória mapeada (sem o <c>byte[]</c>
    /// intermediário de antes — eram ~8 MB copiados à toa por quadro em 1080p,
    /// com a CPU já disputada pelo jogo). As linhas vão com o pitch da textura;
    /// ver <see cref="VideoFrameCaptured"/>.</summary>
    private void Deliver(MappedSubresource mapped, StagedFrame frame, long gpuTicks)
    {
        var width = frame.Width;
        var height = frame.Height;
        var rowPitch = (int)mapped.RowPitch;
        ReadOnlyMemory<byte> pixels;
        int stride;
        var (outputWidth, outputHeight) = OutputDimensions(width, height, _quality.MaxLongestDimension);
        if (frame.Format == CapturedPixelFormat.Nv12)
        {
            // Já no tamanho de saída (o video processor reduziu). Subresource
            // mapeado de NV12: plano Y com `rowPitch` por linha e, logo depois
            // (em rowPitch·altura), o plano UV com metade das linhas e o mesmo
            // pitch — contrato do Map de formato planar no D3D11. O DepthPitch
            // não entra na conta: há driver que informa só o plano Y nele.
            if (rowPitch >= width)
            {
                pixels = _mappedMemory.Wrap(mapped.DataPointer, checked(rowPitch * height * 3 / 2));
                stride = rowPitch;
            }
            else
            {
                pixels = CopyTight(mapped, width, height * 3 / 2); // pitch menor que a largura: não acontece, mas não lê fora da linha
                stride = width;
            }
        }
        else if (outputWidth != width || outputHeight != height)
        {
            // Compatibilidade: driver sem video processor. Reduz na CPU.
            var resized = DownscaleIfNeeded(width, height, CopyTight(mapped, width * 4, height), _quality.MaxLongestDimension);
            (width, height, pixels, stride) = (resized.Width, resized.Height, resized.Bgra, resized.Width * 4);
        }
        else if (rowPitch >= width * 4 && (long)mapped.DepthPitch >= (long)rowPitch * height)
        {
            pixels = _mappedMemory.Wrap(mapped.DataPointer, checked(rowPitch * height));
            stride = rowPitch;
        }
        else
        {
            pixels = CopyTight(mapped, width * 4, height);
            stride = width * 4;
        }

        var blank = frame.Format == CapturedPixelFormat.Nv12 ? IsLikelyBlankLuma(pixels.Span, width, height, stride) : IsLikelyBlankFrame(pixels.Span, width, height, stride);
        if (blank) { _consecutiveBlankFrames++; } else { _consecutiveBlankFrames = 0; }
        if (BlankStreakMeansProtected())
        {
            StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.ProtectedContent);
            return;
        }

        var publishStarted = Stopwatch.GetTimestamp();
        FrameCaptured?.Invoke(this, new VideoFrameCaptured(width, height, pixels, frame.TimestampMicros, frame.Format));
        _stats.FramePublished(gpuTicks, Stopwatch.GetTimestamp() - publishStarted);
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

    private void EnsureStagingTextures(Texture2DDescription sourceDescription, Format format, int width, int height)
    {
        if (_stagingTextures[0] is not null && _stagingWidth == width && _stagingHeight == height && _stagingFormat == format) return;

        // Mudou o tamanho (janela redimensionada) ou o formato (NV12 caiu para
        // BGRA): entrega o que ainda está na fila nas texturas antigas antes de
        // trocá-las. É raro, então o Map síncrono aqui não pesa.
        CompleteAllPendingBlocking();
        DisposeStagingTextures();
        var description = sourceDescription;
        description.Format = format;
        description.MipLevels = 1;
        description.ArraySize = 1;
        description.Width = (uint)width;
        description.Height = (uint)height;
        description.Usage = ResourceUsage.Staging;
        description.CPUAccessFlags = CpuAccessFlags.Read;
        description.BindFlags = BindFlags.None;
        description.MiscFlags = ResourceOptionFlags.None;
        for (var slot = 0; slot < _stagingTextures.Length; slot++) _stagingTextures[slot] = _device!.CreateTexture2D(description);
        _stagingWidth = width;
        _stagingHeight = height;
        _stagingFormat = format;
    }

    private void DisposeStagingTextures()
    {
        for (var slot = 0; slot < _stagingTextures.Length; slot++)
        {
            _stagingTextures[slot]?.Dispose();
            _stagingTextures[slot] = null;
        }
        _stagingWidth = 0;
        _stagingHeight = 0;
    }

    private void CopyRegionToStaging(ID3D11Texture2D staging, ID3D11Texture2D sourceTexture, int left, int top, int width, int height)
    {
        if (left == 0 && top == 0 && width == (int)sourceTexture.Description.Width && height == (int)sourceTexture.Description.Height)
            _context!.CopyResource(staging, sourceTexture);
        else
            _context!.CopySubresourceRegion(staging, 0, 0, 0, 0, sourceTexture, 0,
                new Vortice.Mathematics.Box(left, top, 0, left + width, top + height, 1));
    }

    /// <summary>Cópia compacta (sem o pitch) para o <c>byte[]</c> reutilizado —
    /// só no caminho de compatibilidade (redução por CPU ou pitch inesperado).</summary>
    private unsafe byte[] CopyTight(MappedSubresource mapped, int rowBytes, int rows)
    {
        var needed = checked(rowBytes * rows);
        if (_managedFrameBuffer is null || _managedFrameBuffer.Length != needed) _managedFrameBuffer = new byte[needed];
        fixed (byte* destination = _managedFrameBuffer)
        {
            var source = (byte*)mapped.DataPointer;
            for (var row = 0; row < rows; row++)
                Buffer.MemoryCopy(source + row * mapped.RowPitch, destination + row * rowBytes, rowBytes, rowBytes);
        }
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

    /// <summary>Recorte + redução (e conversão para NV12, quando
    /// <paramref name="outputFormat"/> pede) no video processor, direto para o
    /// próximo slot de staging.</summary>
    private void ProcessOnGpu(ID3D11Texture2D sourceTexture, Texture2DDescription sourceDescription, int left, int top, int width, int height, int outputWidth, int outputHeight, Format outputFormat)
    {
        _processor ??= new GpuFrameProcessor(_device!, _context!);
        if (_processor.Ensure(sourceDescription, outputWidth, outputHeight, outputFormat, _quality.TargetFps))
            Diag($"Video processor: {sourceDescription.Width}x{sourceDescription.Height} {sourceDescription.Format} → {outputWidth}x{outputHeight} {outputFormat}" +
                (outputFormat == Format.NV12 ? " (conversão na GPU, BT.709 faixa limitada)" : ""));
        EnsureStagingTextures(sourceDescription, outputFormat, outputWidth, outputHeight);
        _processor.Process(sourceTexture, left, top, width, height);
        _context!.CopyResource(_stagingTextures[_ring.NextWriteSlot]!, _processor.OutputTexture!);
    }

    private void DisposeVideoProcessor()
    {
        _processor?.Dispose();
        _processor = null;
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

    /// <summary>Chegou a ~0,5 s de quadros de cor sólida: só encerra como "conteúdo protegido" se o Windows confirma
    /// que a janela pediu exclusão da captura (<c>GetWindowDisplayAffinity</c>). Quadro preto sozinho não prova
    /// nada: cena escura, fade ou pausa no preto de um filme no VLC em tela cheia dão exatamente isso, e
    /// derrubavam a transmissão com "o conteúdo está protegido". Sem a confirmação, segue transmitindo o preto
    /// (é o que está na tela) e só registra no diagnóstico.</summary>
    private bool BlankStreakMeansProtected()
    {
        if (_consecutiveBlankFrames != BlankFrameThresholdToFlagProtected) return false;
        var window = _targetWindow != IntPtr.Zero ? _targetWindow : _hwnd;
        uint? affinity = window != IntPtr.Zero && NativeMethods.GetWindowDisplayAffinity(window, out var value) ? value : null;
        if (IsCaptureExcludedAffinity(affinity)) return true;
        Diagnostic?.Invoke(this, $"quadros de cor sólida por ~0,5 s sem exclusão de captura (afinidade={affinity?.ToString() ?? "?"}): segue transmitindo");
        return false;
    }

    /// <summary>A janela pediu ao Windows para sair preta na captura: WDA_MONITOR (1) ou WDA_EXCLUDEFROMCAPTURE (0x11).</summary>
    internal static bool IsCaptureExcludedAffinity(uint? affinity) => affinity is 0x1 or 0x11;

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

    /// <summary>Mesma heurística para um quadro com pitch (<paramref name="rowStride"/>
    /// bytes por linha, ≥ largura·4): amostra só pixels de verdade, nunca o
    /// preenchimento do fim da linha — o driver não garante o conteúdo dele.</summary>
    internal static bool IsLikelyBlankFrame(ReadOnlySpan<byte> bgra, int width, int height, int rowStride)
    {
        if (width <= 0 || height <= 0 || bgra.Length < 4) return true;
        if (rowStride == width * 4) return IsLikelyBlankFrame(bgra[..(width * height * 4)]);
        byte b = bgra[0], g = bgra[1], r = bgra[2];
        var step = Math.Max(1, width * height / 2000);
        for (long pixel = step; pixel < (long)width * height; pixel += step)
        {
            var i = (int)(pixel / width) * rowStride + (int)(pixel % width) * 4;
            if (bgra[i] != b || bgra[i + 1] != g || bgra[i + 2] != r) return false;
        }
        return true;
    }

    /// <summary>Mesma heurística para NV12: olha só o plano Y (as primeiras
    /// <paramref name="height"/> linhas de <paramref name="rowStride"/> bytes,
    /// um byte por pixel). O quadro protegido sai preto ou branco sólido, então
    /// o brilho uniforme basta; o plano UV fica de fora, como o preenchimento.</summary>
    internal static bool IsLikelyBlankLuma(ReadOnlySpan<byte> nv12, int width, int height, int rowStride)
    {
        if (width <= 0 || height <= 0 || rowStride < width || nv12.Length < (long)rowStride * height) return true;
        var y = nv12[0];
        var step = Math.Max(1, width * height / 2000);
        for (long pixel = step; pixel < (long)width * height; pixel += step)
            if (nv12[(int)(pixel / width) * rowStride + (int)(pixel % width)] != y) return false;
        return true;
    }

    /// <summary>Espera com resolução de sub-milissegundo (<c>CREATE_WAITABLE_TIMER_HIGH_RESOLUTION</c>)
    /// sem mexer na resolução do relógio do sistema inteiro (como faria <c>timeBeginPeriod</c>).</summary>
    private sealed class HighResolutionTimer : WaitHandle
    {
        private const uint CreateWaitableTimerHighResolution = 0x2;
        private const uint TimerAllAccess = 0x1F0003;

        private HighResolutionTimer(Microsoft.Win32.SafeHandles.SafeWaitHandle handle) => SafeWaitHandle = handle;

        public static HighResolutionTimer? TryCreate()
        {
            var handle = CreateWaitableTimerExW(IntPtr.Zero, null, CreateWaitableTimerHighResolution, TimerAllAccess);
            return handle == IntPtr.Zero ? null : new HighResolutionTimer(new Microsoft.Win32.SafeHandles.SafeWaitHandle(handle, ownsHandle: true));
        }

        /// <summary>Espera <paramref name="micros"/> µs ou o cancelamento, o que vier antes.</summary>
        public void Wait(long micros, CancellationToken token)
        {
            var dueTime = -micros * 10; // negativo = relativo, em unidades de 100 ns
            if (!SetWaitableTimer(SafeWaitHandle, ref dueTime, 0, IntPtr.Zero, IntPtr.Zero, false)) { token.WaitHandle.WaitOne((int)Math.Max(1, micros / 1000)); return; }
            WaitAny([this, token.WaitHandle]);
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateWaitableTimerExW(IntPtr attributes, string? name, uint flags, uint desiredAccess);

        [DllImport("kernel32.dll")]
        private static extern bool SetWaitableTimer(Microsoft.Win32.SafeHandles.SafeWaitHandle timer, ref long dueTime, int period, IntPtr completionRoutine, IntPtr argument, bool resume);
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
        public static extern bool GetWindowDisplayAffinity(IntPtr hWnd, out uint pdwAffinity);

        public const int SW_RESTORE = 9; // volta ao tamanho de antes de minimizar (inclusive maximizada)

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

        // Captura de compatibilidade por PrintWindow (StartGdiWindowCapture).
        public const uint PW_RENDERFULLCONTENT = 2;

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);

        [DllImport("user32.dll")]
        public static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        public static extern IntPtr CreateCompatibleDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        public static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        public static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFOHEADER pbmi, uint usage, out IntPtr ppvBits, IntPtr hSection, uint offset);

        [DllImport("gdi32.dll")]
        public static extern IntPtr SelectObject(IntPtr hdc, IntPtr h);

        [DllImport("gdi32.dll")]
        public static extern bool DeleteObject(IntPtr ho);

        [DllImport("gdi32.dll")]
        public static extern bool GdiFlush();

        /// <summary>Basta o cabeçalho: BI_RGB de 32 bits não tem tabela de cores.</summary>
        [StructLayout(LayoutKind.Sequential)]
        public struct BITMAPINFOHEADER
        {
            public int biSize;
            public int biWidth;
            public int biHeight;
            public ushort biPlanes;
            public ushort biBitCount;
            public uint biCompression;
            public uint biSizeImage;
            public int biXPelsPerMeter;
            public int biYPelsPerMeter;
            public uint biClrUsed;
            public uint biClrImportant;
        }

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

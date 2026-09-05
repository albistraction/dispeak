using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Concord.Desktop.Capture.Interop;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;

namespace Concord.Desktop.Capture;

/// <summary>
/// Captura só a janela escolhida via Windows Graphics Capture — nunca a área
/// de trabalho inteira. Lança <see cref="NotSupportedException"/> antes de
/// começar quando a API não está disponível, a janela já não existe ou está
/// minimizada; durante a captura, encerra sozinha (e avisa via
/// <see cref="StoppedUnexpectedly"/>) se a janela fechar, minimizar, ou parecer
/// protegida (jogos com DRM/anti-cheat que pedem exclusão de captura ao
/// Windows fazem a sessão continuar "funcionando" mas só entregando quadros
/// pretos/em branco — não há evento de erro para isso, então detectamos pelo
/// conteúdo do quadro).
/// </summary>
public sealed class WgcWindowVideoCaptureEngine : IWindowVideoCaptureEngine
{
    private const int BlankFrameThresholdToFlagProtected = 15; // ~0.5s a 30fps

    private CaptureQualityOptions _quality = CaptureQualityOptions.Default;

    public event EventHandler<VideoFrameCaptured>? FrameCaptured;
    public event EventHandler<WindowCaptureStopReason>? StoppedUnexpectedly;
    public event EventHandler<string>? Diagnostic;
    private int _frameArrivedCalls;

    private GraphicsCaptureItem? _item;
    private Direct3D11CaptureFramePool? _framePool;
    private GraphicsCaptureSession? _session;
    private ID3D11Device? _device;
    private ID3D11DeviceContext? _context;
    private long _lastEmittedTimestampMs = long.MinValue;
    private int _consecutiveBlankFrames;
    private volatile bool _isCapturing;
    private IntPtr _hwnd;

    // Captura de tela inteira usa DXGI Desktop Duplication (não WGC) — ver
    // Direct3D11Interop.CreateDesktopDuplication. Sem indicador visual de
    // captura e sem o travamento de cursor que o WGC força em captura de
    // monitor inteiro (ver TrySetCursorAndBorderHints).
    private IDXGIOutputDuplication? _duplication;
    private CancellationTokenSource? _duplicationCts;
    private Task? _duplicationLoopTask;

    // Textura de staging (GPU→CPU) reutilizada entre quadros. Recriar uma
    // textura a cada quadro (30x/s) é o tipo de alocação que sobrecarrega o
    // driver de GPU sem necessidade — só recria quando o tamanho da janela
    // capturada realmente muda.
    private readonly object _disposeLock = new();
    private ID3D11Texture2D? _stagingTexture;
    private int _stagingWidth;
    private int _stagingHeight;

    public bool IsCapturing => _isCapturing;

    public static bool IsSupportedByOs() => GraphicsCaptureSession.IsSupported();

    [SupportedOSPlatform("windows10.0.19041.0")]
    public Task StartAsync(long handle, CaptureTargetKind kind, CaptureQualityOptions quality, CancellationToken cancellationToken)
    {
        if (_isCapturing) throw new InvalidOperationException("Esta instância já está capturando.");
        _quality = quality;
        var nativeHandle = new IntPtr(handle);

        // Tela inteira: DXGI Desktop Duplication, não WGC — evita o contorno
        // amarelo (feature exclusiva do WGC) e o travamento de cursor que o
        // WGC força ao capturar um monitor inteiro (precisa compor tudo numa
        // única textura, o que desliga overlay de hardware do monitor
        // inteiro enquanto a sessão dura). É a mesma abordagem que o Discord
        // usa pra compartilhar tela.
        if (kind == CaptureTargetKind.Screen)
        {
            StartDesktopDuplication(nativeHandle);
            _isCapturing = true;
            return Task.CompletedTask;
        }

        if (!IsSupportedByOs())
            throw new NotSupportedException("Windows Graphics Capture não está disponível nesta versão do Windows.");
        if (!NativeMethods.IsWindow(nativeHandle))
            throw new NotSupportedException("A janela selecionada não existe mais.");
        if (NativeMethods.IsIconic(nativeHandle))
            throw new NotSupportedException("A janela está minimizada. Restaure-a antes de capturar.");

        GraphicsCaptureItem item;
        try
        {
            item = GraphicsCaptureItemInterop.CreateForWindow(nativeHandle);
        }
        catch (COMException ex)
        {
            throw new NotSupportedException("O Windows recusou capturar este alvo (jogo em tela cheia exclusiva ou proteção de conteúdo).", ex);
        }

        // Cria o device no MESMO adaptador DXGI que desenha o monitor onde a
        // janela está agora — em GPU híbrida (notebook com integrada +
        // dedicada), usar o adaptador "padrão" errado não dá erro, entrega
        // quadro preto sólido pro monitor errado.
        var targetMonitor = NativeMethods.MonitorFromWindow(nativeHandle, NativeMethods.MONITOR_DEFAULTTONEAREST);
        var (device, winrtDevice) = Direct3D11Interop.CreateDevice(targetMonitor);
        _device = device;
        _context = device.ImmediateContext;

        var framePool = Direct3D11CaptureFramePool.Create(
            winrtDevice, DirectXPixelFormat.B8G8R8A8UIntNormalized, numberOfBuffers: 2, item.Size);
        var session = framePool.CreateCaptureSession(item);
        TrySetCursorAndBorderHints(session);

        item.Closed += OnItemClosed;
        framePool.FrameArrived += OnFrameArrived;

        _item = item;
        _framePool = framePool;
        _session = session;
        _hwnd = nativeHandle;
        _lastEmittedTimestampMs = long.MinValue;
        _consecutiveBlankFrames = 0;

        session.StartCapture();
        _isCapturing = true;
        return Task.CompletedTask;
    }

    private void StartDesktopDuplication(IntPtr hMonitor)
    {
        var (device, duplication) = Direct3D11Interop.CreateDesktopDuplication(hMonitor);
        _device = device;
        _context = device.ImmediateContext;
        _duplication = duplication;
        _hwnd = IntPtr.Zero;
        _lastEmittedTimestampMs = long.MinValue;
        _consecutiveBlankFrames = 0;

        _duplicationCts = new CancellationTokenSource();
        var token = _duplicationCts.Token;
        _duplicationLoopTask = Task.Run(() => DuplicationLoop(token), CancellationToken.None);
    }

    /// <summary>
    /// AcquireNextFrame é uma API de "puxar" (pull), não um callback como o
    /// FrameArrived do WGC — precisa de uma thread própria pra ficar pedindo
    /// o próximo quadro com um timeout curto, checando cancelamento entre
    /// tentativas.
    /// </summary>
    private void DuplicationLoop(CancellationToken token)
    {
        var frameIndex = 0;
        while (!token.IsCancellationRequested)
        {
            IDXGIResource? desktopResource = null;
            try
            {
                var result = _duplication!.AcquireNextFrame(500, out var frameInfo, out desktopResource);
                if (result == Vortice.DXGI.ResultCode.WaitTimeout) continue;
                if (result.Failure)
                {
                    if (frameIndex <= 5) Diagnostic?.Invoke(this, $"AcquireNextFrame falhou: {result}");
                    _ = StopAsync();
                    StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.Error);
                    return;
                }
                if (frameInfo.LastPresentTime == 0) continue; // sem quadro novo desde o último acquire (finally já libera)

                frameIndex++;
                var nowMs = frameInfo.LastPresentTime / TimeSpan.TicksPerMillisecond;
                if (_lastEmittedTimestampMs != long.MinValue && nowMs - _lastEmittedTimestampMs < _quality.FrameIntervalMs) continue;
                _lastEmittedTimestampMs = nowMs;

                using var sourceTexture = desktopResource.QueryInterface<ID3D11Texture2D>();
                ProcessCapturedTexture(sourceTexture, nowMs, frameIndex);
            }
            catch (Exception ex)
            {
                Diagnostic?.Invoke(this, $"DuplicationLoop #{frameIndex} EXCEÇÃO: {ex.GetType().Name} - {ex.Message}");
                _ = StopAsync();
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

        if (_item is not null) _item.Closed -= OnItemClosed;
        if (_framePool is not null) _framePool.FrameArrived -= OnFrameArrived;

        if (_duplicationCts is not null)
        {
            _duplicationCts.Cancel();
            if (_duplicationLoopTask is not null) { try { await _duplicationLoopTask.ConfigureAwait(false); } catch { } }
            _duplicationCts.Dispose();
            _duplicationCts = null;
            _duplicationLoopTask = null;
        }

        // OnFrameArrived (janela, WGC) pode estar em andamento bem quando
        // StopAsync roda — o lock evita descartar _device/_stagingTexture
        // enquanto um quadro em voo ainda os está usando. Pra tela inteira
        // (DuplicationLoop), o await acima já garante que a própria loop não
        // está mais rodando antes de chegar aqui.
        lock (_disposeLock)
        {
            try { _session?.Dispose(); } catch (ObjectDisposedException) { }
            try { _framePool?.Dispose(); } catch (ObjectDisposedException) { }
            _duplication?.Dispose();
            _stagingTexture?.Dispose();
            _context?.Dispose();
            _device?.Dispose();

            _session = null;
            _framePool = null;
            _item = null;
            _duplication = null;
            _context = null;
            _device = null;
            _stagingTexture = null;
            _stagingWidth = 0;
            _stagingHeight = 0;
        }
        _hwnd = IntPtr.Zero;
    }

    public async ValueTask DisposeAsync() => await StopAsync().ConfigureAwait(false);

    private void OnItemClosed(GraphicsCaptureItem sender, object args)
    {
        _ = StopAsync();
        StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.WindowClosed);
    }

    private void OnFrameArrived(Direct3D11CaptureFramePool sender, object args)
    {
        _frameArrivedCalls++;
        // DIAGNÓSTICO TEMPORÁRIO — a primeira linha de tudo, antes de
        // qualquer outra lógica: prova se o WGC está chamando este callback
        // depois da troca pra CreateFreeThreaded (o diagnóstico anterior, em
        // NativeVideoBridge.PublishFrame, nunca apareceu — precisa saber se
        // o problema é aqui em cima ou mais embaixo).
        if (_frameArrivedCalls <= 3) Diagnostic?.Invoke(this, $"OnFrameArrived #{_frameArrivedCalls} chamado, device={_device is not null} context={_context is not null}");

        using var frame = sender.TryGetNextFrame();
        if (frame is null || _device is null || _context is null)
        {
            if (_frameArrivedCalls <= 3) Diagnostic?.Invoke(this, $"OnFrameArrived #{_frameArrivedCalls} saiu cedo: frame={frame is not null} device={_device is not null} context={_context is not null}");
            return;
        }

        if (_hwnd != IntPtr.Zero && NativeMethods.IsIconic(_hwnd))
        {
            _ = StopAsync();
            StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.WindowMinimized);
            return;
        }

        var nowMs = frame.SystemRelativeTime.Ticks / TimeSpan.TicksPerMillisecond;
        if (_lastEmittedTimestampMs != long.MinValue && nowMs - _lastEmittedTimestampMs < _quality.FrameIntervalMs)
        {
            if (_frameArrivedCalls <= 8) Diagnostic?.Invoke(this, $"#{_frameArrivedCalls} saiu no throttle: nowMs={nowMs} last={_lastEmittedTimestampMs} intervalo={_quality.FrameIntervalMs}");
            return;
        }
        _lastEmittedTimestampMs = nowMs;

        ID3D11Texture2D? sourceTexture = null;
        try
        {
            sourceTexture = Direct3D11Interop.GetTextureFromSurface(frame.Surface);
            ProcessCapturedTexture(sourceTexture, nowMs, _frameArrivedCalls);
        }
        catch (Exception ex)
        {
            // FALTAVA ISTO: sem catch aqui, qualquer exceção nesse bloco
            // (GetTextureFromSurface, plausível) simplesmente sumia — um
            // callback de evento WinRT engole exceção não tratada sem
            // crashar nada e sem deixar rastro nenhum.
            Diagnostic?.Invoke(this, $"#{_frameArrivedCalls} EXCEÇÃO: {ex.GetType().Name} - {ex.Message}");
        }
        finally
        {
            sourceTexture?.Dispose();
        }
    }

    /// <summary>
    /// Núcleo comum às duas fontes de captura (janela via WGC, tela inteira
    /// via Desktop Duplication): copia a textura de origem pra uma textura de
    /// staging (GPU→CPU), lê os bytes, reduz se necessário, checa quadro em
    /// branco e dispara <see cref="FrameCaptured"/>. Não descarta
    /// <paramref name="sourceTexture"/> — isso é responsabilidade de quem
    /// chamou.
    /// </summary>
    private void ProcessCapturedTexture(ID3D11Texture2D sourceTexture, long nowMs, int diagnosticIndex)
    {
        try
        {
            int width, height;
            byte[] packed;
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
                width = (int)description.Width;
                height = (int)description.Height;
                if (diagnosticIndex <= 8) Diagnostic?.Invoke(this, $"#{diagnosticIndex} textura obtida {width}x{height} formato={description.Format}");

                EnsureStagingTexture(description);
                _context.CopyResource(_stagingTexture!, sourceTexture);

                var mapped = _context.Map(_stagingTexture!, 0, MapMode.Read, Vortice.Direct3D11.MapFlags.None);
                packed = new byte[width * height * 4];
                unsafe
                {
                    var srcPtr = (byte*)mapped.DataPointer;
                    for (var row = 0; row < height; row++)
                        Marshal.Copy((IntPtr)(srcPtr + row * mapped.RowPitch), packed, row * width * 4, width * 4);
                }
                _context.Unmap(_stagingTexture!, 0);
                if (diagnosticIndex <= 8)
                {
                    var b0 = packed.Length > 0 ? packed[0] : (byte)0;
                    var g0 = packed.Length > 1 ? packed[1] : (byte)0;
                    var r0 = packed.Length > 2 ? packed[2] : (byte)0;
                    var a0 = packed.Length > 3 ? packed[3] : (byte)0;
                    Diagnostic?.Invoke(this, $"#{diagnosticIndex} lido do GPU {packed.Length}b primeiroPixelBGRA=({b0},{g0},{r0},{a0})");
                }
            }

            // Reduz ANTES de checar quadro em branco: a checagem varre pixel a
            // pixel, então rodá-la na resolução nativa de um monitor 1440p/4K
            // (milhões de pixels, 30x/s) é o tipo de custo que sozinho já
            // derruba a taxa de quadros — a checagem só precisa da imagem que
            // vai ser enviada mesmo, não da original.
            (width, height, packed) = DownscaleIfNeeded(width, height, packed, _quality.MaxLongestDimension);

            if (IsLikelyBlankFrame(packed)) { _consecutiveBlankFrames++; } else { _consecutiveBlankFrames = 0; }
            if (_consecutiveBlankFrames == BlankFrameThresholdToFlagProtected)
            {
                _ = StopAsync();
                StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.ProtectedContent);
                return;
            }

            if (diagnosticIndex <= 8) Diagnostic?.Invoke(this, $"#{diagnosticIndex} disparando FrameCaptured {width}x{height} blank={_consecutiveBlankFrames} inscritos={FrameCaptured?.GetInvocationList().Length ?? 0}");
            FrameCaptured?.Invoke(this, new VideoFrameCaptured(width, height, packed, nowMs * 1000));
        }
        catch (Exception ex)
        {
            Diagnostic?.Invoke(this, $"#{diagnosticIndex} EXCEÇÃO: {ex.GetType().Name} - {ex.Message}");
        }
    }

    private void EnsureStagingTexture(Texture2DDescription sourceDescription)
    {
        var width = (int)sourceDescription.Width;
        var height = (int)sourceDescription.Height;
        if (_stagingTexture is not null && _stagingWidth == width && _stagingHeight == height) return;

        _stagingTexture?.Dispose();
        var description = sourceDescription;
        description.Usage = ResourceUsage.Staging;
        description.CPUAccessFlags = CpuAccessFlags.Read;
        description.BindFlags = BindFlags.None;
        description.MiscFlags = ResourceOptionFlags.None;
        _stagingTexture = _device!.CreateTexture2D(description);
        _stagingWidth = width;
        _stagingHeight = height;
    }

    /// <summary>Reamostragem por vizinho mais próximo — barata de propósito (O(pixels de saída),
    /// não de entrada), porque o objetivo aqui é tirar carga do encoder de vídeo a jusante, não
    /// ganhar qualidade de imagem.</summary>
    internal static (int Width, int Height, byte[] Bgra) DownscaleIfNeeded(int width, int height, byte[] packed, int maxLongestDimension)
    {
        var longest = Math.Max(width, height);
        if (longest <= maxLongestDimension) return (width, height, packed);

        var scale = (double)maxLongestDimension / longest;
        var newWidth = Math.Max(2, (int)(width * scale) & ~1);
        var newHeight = Math.Max(2, (int)(height * scale) & ~1);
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

    private static void TrySetCursorAndBorderHints(GraphicsCaptureSession session)
    {
        // Deixa IsCursorCaptureEnabled no padrão (true) DE PROPÓSITO — jamais
        // desative. Excluir o cursor da captura faz o Windows trocar o cursor
        // do sistema inteiro de composição por hardware (grátis) para
        // composição por software enquanto a sessão está ativa, porque não
        // dá mais pra sobrepor o cursor "de graça" na tela real sem também
        // sobrepor no quadro capturado. Resultado: o ponteiro do mouse trava/
        // engasga na tela real de quem está transmitindo, sem aparecer como
        // uso alto de CPU (é troca de modo de composição, não computação) —
        // foi exatamente esse bug que fazia o app "travar o PC" ao
        // transmitir. Mostrar o cursor de quem compartilha é também o
        // comportamento padrão de qualquer ferramenta de compartilhamento de
        // tela (Zoom/Teams/Discord/OBS).
    }

    private static class NativeMethods
    {
        public const uint MONITOR_DEFAULTTONEAREST = 2;

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
    }
}

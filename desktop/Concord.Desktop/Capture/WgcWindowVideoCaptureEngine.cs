using System.Runtime.InteropServices;
using System.Runtime.Versioning;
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
    private long _lastEmittedTimestampMs = long.MinValue;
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
        _lastEmittedTimestampMs = long.MinValue;
        _consecutiveBlankFrames = 0;

        _duplicationCts = new CancellationTokenSource();
        var token = _duplicationCts.Token;
        DebugLog("StartDesktopDuplication: prestes a chamar Task.Run");
        _duplicationLoopTask = Task.Run(() =>
        {
            DebugLog("Task.Run: delegate comecou a executar");
            try
            {
                DuplicationLoop(token);
            }
            catch (Exception ex)
            {
                DebugLog($"Task.Run: DuplicationLoop lancou sem ser pego: {ex.GetType().FullName} - {ex.Message}\n{ex.StackTrace}");
            }
        }, CancellationToken.None);
        DebugLog("StartDesktopDuplication: Task.Run retornou (so agendou, nao espera terminar)");
    }

    // DIAGNÓSTICO TEMPORÁRIO — canal totalmente independente do evento
    // Diagnostic/WebView2 (arquivo em disco), pra descartar de vez qualquer
    // suspeita na cadeia de eventos: se nem isto aparecer, o problema é
    // anterior a qualquer coisa relacionada a mensagens pro JS.
    private static void DebugLog(string message)
    {
        try
        {
            var path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "concord-capture-debug.log");
            System.IO.File.AppendAllText(path, $"{DateTime.Now:HH:mm:ss.fff} [tid={Environment.CurrentManagedThreadId}] {message}\n");
        }
        catch { }
    }

    /// <summary>
    /// AcquireNextFrame é uma API de "puxar" (pull), não um callback — precisa
    /// de uma thread própria pra ficar pedindo o próximo quadro com um
    /// timeout curto, checando cancelamento entre tentativas.
    /// </summary>
    private void DuplicationLoop(CancellationToken token)
    {
        var frameIndex = 0;
        var loopIteration = 0;
        DebugLog("DuplicationLoop: primeira linha de verdade");
        // DIAGNÓSTICO TEMPORÁRIO: precisa saber, do PONTO DE VISTA desta
        // thread (a do Task.Run), se o campo Diagnostic realmente enxerga o
        // mesmo assinante que a thread de StartAsync via — se
        // GetInvocationList() vier vazio/nulo aqui, é uma questão de
        // visibilidade entre threads, não de lógica de geração/stop.
        DebugLog($"DuplicationLoop: Diagnostic tem {Diagnostic?.GetInvocationList().Length ?? -1} assinante(s) (thread desta loop)");
        // DIAGNÓSTICO TEMPORÁRIO: a checagem de janela fechada/minimizada
        // abaixo dispara StoppedUnexpectedly, que só emite uma mudança de
        // ESTADO de ciclo de vida (Idle) — não um capture.error visível no
        // painel. Se ela disparar errado (falso positivo), a captura de
        // janela para em silêncio total, sem nenhum log — exatamente o que
        // se via antes desta instrumentação.
        Diagnostic?.Invoke(this, $"DuplicationLoop iniciado hwnd={_hwnd} monitor={_captureMonitorHandle}");
        DebugLog("DuplicationLoop: Diagnostic.Invoke('DuplicationLoop iniciado...') retornou sem lancar");
        while (!token.IsCancellationRequested)
        {
            loopIteration++;
            if (_hwnd != IntPtr.Zero)
            {
                var isWindow = NativeMethods.IsWindow(_hwnd);
                var isIconic = isWindow && NativeMethods.IsIconic(_hwnd);
                if (loopIteration <= 3) Diagnostic?.Invoke(this, $"DuplicationLoop #{loopIteration} checagem janela: isWindow={isWindow} isIconic={isIconic}");
                if (!isWindow)
                {
                    Diagnostic?.Invoke(this, $"DuplicationLoop: parando, IsWindow(hwnd={_hwnd})=false");
                    _ = StopAsync();
                    StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.WindowClosed);
                    return;
                }
                if (isIconic)
                {
                    Diagnostic?.Invoke(this, $"DuplicationLoop: parando, IsIconic(hwnd={_hwnd})=true");
                    _ = StopAsync();
                    StoppedUnexpectedly?.Invoke(this, WindowCaptureStopReason.WindowMinimized);
                    return;
                }
            }

            IDXGIResource? desktopResource = null;
            try
            {
                if (loopIteration <= 3) DebugLog($"DuplicationLoop #{loopIteration}: chamando AcquireNextFrame");
                var result = _duplication!.AcquireNextFrame(500, out var frameInfo, out desktopResource);
                if (loopIteration <= 3) DebugLog($"DuplicationLoop #{loopIteration}: AcquireNextFrame retornou {result} lastPresentTime={frameInfo.LastPresentTime}");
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
            _stagingTexture?.Dispose();
            _context?.Dispose();
            _device?.Dispose();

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

                EnsureStagingTexture(description, copyWidth, copyHeight);
                if (_hwnd != IntPtr.Zero)
                {
                    var box = new Vortice.Mathematics.Box(copyLeft, copyTop, 0, copyLeft + copyWidth, copyTop + copyHeight, 1);
                    _context.CopySubresourceRegion(_stagingTexture!, 0, 0, 0, 0, sourceTexture, 0, box);
                }
                else
                {
                    _context.CopyResource(_stagingTexture!, sourceTexture);
                }

                width = copyWidth;
                height = copyHeight;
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
        if (_stagingTexture is not null && _stagingWidth == width && _stagingHeight == height) return;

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

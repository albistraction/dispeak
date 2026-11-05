using System.Globalization;

namespace Concord.Desktop.Capture;

/// <summary>Quadros/s de uma janela de 1 s: quantos o Windows entregou (<see cref="SourceFps"/>,
/// antes do limite de fps) e quantos saíram para a página (<see cref="PublishedFps"/>). A
/// página usa a diferença para separar "a fonte está parada" (jogo em segundo plano, tela
/// sem mudança) de "a captura não está dando conta". <see cref="SourceMinimized"/>: a janela
/// transmitida está minimizada — o Windows não entrega quadro dela, e quem assiste é avisado.</summary>
public readonly record struct CaptureRate(double SourceFps, double PublishedFps, bool SourceMinimized = false);

/// <summary>
/// Contadores da captura nativa, resumidos em janelas de 1 s. A taxa
/// (<see cref="CaptureRate"/>) vai sempre para a página; o resumo em texto só é
/// gravado com <c>CONCORD_CAPTURE_TRACE=1</c> (ver
/// <see cref="Configuration.DesktopEnvironment.CaptureTraceEnabled"/>). Mede
/// cada etapa separadamente para dizer onde o quadro engasga com um jogo
/// pesado aberto:
/// <list type="bullet">
/// <item><c>gpu</c>: do envio da cópia à GPU até o slot de staging ficar legível
/// (com a GPU saturada, é aqui que o tempo aparece).</item>
/// <item><c>espera</c>: tempo que a thread de captura ficou BLOQUEADA num <c>Map</c>
/// (só acontece com o anel cheio — antes da correção era todo quadro).</item>
/// <item><c>publicar</c>: tempo do <c>FrameCaptured</c> (inclui a cópia para o
/// shared buffer do WebView2).</item>
/// </list>
/// Seguro entre threads: a thread de captura conta, o timer da engine fecha a
/// janela. Puro para teste (<c>CapturePipelineStatsTests</c>).
/// </summary>
internal sealed class CapturePipelineStats
{
    private readonly object _lock = new();
    private readonly long _windowTicks;
    private readonly double _ticksPerMillisecond;
    private long _windowStartTicks = long.MinValue;
    private int _acquired, _skippedByFps, _published, _ringFull, _presentNotAdvancing;
    private double _gpuSumMs, _gpuMaxMs, _blockedSumMs, _blockedMaxMs, _publishSumMs, _publishMaxMs;

    public CapturePipelineStats(long ticksPerSecond)
    {
        _windowTicks = ticksPerSecond;
        _ticksPerMillisecond = ticksPerSecond / 1000d;
    }

    /// <summary>O Windows entregou um quadro novo (DXGI ou WGC), antes do limite de fps.</summary>
    public void FrameAcquired() { lock (_lock) _acquired++; }
    public void FrameSkippedByFps() { lock (_lock) _skippedByFps++; }
    /// <summary>O <c>LastPresentTime</c> do DXGI não avançou em relação ao quadro anterior.</summary>
    public void PresentTimeNotAdvancing() { lock (_lock) _presentNotAdvancing++; }

    public void FramePublished(long gpuTicks, long publishTicks)
    {
        lock (_lock)
        {
            _published++;
            Accumulate(gpuTicks, ref _gpuSumMs, ref _gpuMaxMs);
            Accumulate(publishTicks, ref _publishSumMs, ref _publishMaxMs);
        }
    }

    public void BlockedOnFullRing(long blockedTicks)
    {
        lock (_lock)
        {
            _ringFull++;
            Accumulate(blockedTicks, ref _blockedSumMs, ref _blockedMaxMs);
        }
    }

    /// <summary>Fecha a janela de 1 s quando ela já passou e devolve o resumo
    /// em pt-BR; null enquanto a janela ainda está aberta.</summary>
    public string? TryCloseWindow(long nowTicks) => TryCloseWindow(nowTicks, out _);

    /// <inheritdoc cref="TryCloseWindow(long)"/>
    public string? TryCloseWindow(long nowTicks, out CaptureRate rate)
    {
        lock (_lock)
        {
            rate = default;
            if (_windowStartTicks == long.MinValue) { _windowStartTicks = nowTicks; return null; }
            if (nowTicks - _windowStartTicks < _windowTicks) return null;
            var seconds = (nowTicks - _windowStartTicks) / (double)_windowTicks;
            rate = new CaptureRate(_acquired / seconds, _published / seconds);
            var summary = string.Format(CultureInfo.InvariantCulture,
                "captura: {0:0.0} quadros/s publicados ({1} da fonte, {2} acima do fps pedido) · gpu média {3:0.0} ms / máx {4:0.0} ms · publicar média {5:0.0} ms / máx {6:0.0} ms · anel cheio {7}x (bloqueado média {8:0.0} ms / máx {9:0.0} ms) · horário de apresentação parado {10}x",
                _published / seconds, _acquired, _skippedByFps,
                Average(_gpuSumMs, _published), _gpuMaxMs,
                Average(_publishSumMs, _published), _publishMaxMs,
                _ringFull, Average(_blockedSumMs, _ringFull), _blockedMaxMs, _presentNotAdvancing);
            _windowStartTicks = nowTicks;
            _acquired = _skippedByFps = _published = _ringFull = _presentNotAdvancing = 0;
            _gpuSumMs = _gpuMaxMs = _blockedSumMs = _blockedMaxMs = _publishSumMs = _publishMaxMs = 0;
            return summary;
        }
    }

    private void Accumulate(long ticks, ref double sum, ref double max)
    {
        var ms = ticks / _ticksPerMillisecond;
        sum += ms;
        if (ms > max) max = ms;
    }

    private static double Average(double sum, int count) => count == 0 ? 0 : sum / count;
}

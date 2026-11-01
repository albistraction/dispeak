namespace Concord.Desktop.Capture;

/// <summary>
/// Decide quais quadros do DXGI publicar para respeitar o fps pedido: balde de
/// fichas que enche no ritmo do alvo (uma ficha por intervalo) e guarda no máximo
/// <see cref="BurstFrames"/>; cada quadro publicado gasta uma.
/// <list type="bullet">
/// <item>Fonte acima do alvo: a média fica no alvo (CS2 a 94 Hz → 60, não 47 como
/// no filtro original da 1.0.5, que publicava um quadro sim, um não).</item>
/// <item>Fonte abaixo do alvo, mesmo irregular: nada é descartado. O CS2 entrega em
/// rajadas (dois quadros a poucos ms, depois um buraco); a grade de horários da
/// 1.0.6 descartava o segundo de cada par — trace: 49 do DXGI → 34,5 publicados.
/// As fichas acumuladas no buraco pagam a rajada.</item>
/// <item>Tela parada e depois volta: no máximo <see cref="BurstFrames"/> quadros
/// seguidos, nunca uma rajada para "compensar" o tempo parado.</item>
/// </list>
/// </summary>
public sealed class FramePacer
{
    public const double BurstFrames = 2.0;

    private readonly long _intervalMicros;
    private double _tokens = BurstFrames;
    private long _lastMicros = long.MinValue;

    public FramePacer(long intervalMicros) => _intervalMicros = Math.Max(1, intervalMicros);

    public bool ShouldPublish(long timestampMicros)
    {
        if (_lastMicros != long.MinValue && timestampMicros > _lastMicros)
            _tokens = Math.Min(BurstFrames, _tokens + (double)(timestampMicros - _lastMicros) / _intervalMicros);
        if (_lastMicros == long.MinValue || timestampMicros > _lastMicros) _lastMicros = timestampMicros;
        if (_tokens < 1.0) return false;
        _tokens -= 1.0;
        return true;
    }

    public void Reset()
    {
        _tokens = BurstFrames;
        _lastMicros = long.MinValue;
    }
}

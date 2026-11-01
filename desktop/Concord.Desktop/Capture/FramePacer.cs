namespace Concord.Desktop.Capture;

/// <summary>
/// Decide quais quadros do DXGI publicar para respeitar o fps pedido.
/// <para>
/// Antes: descartava todo quadro que chegasse menos de um intervalo depois do
/// último publicado. Isso não limita a N fps, limita a "metade da taxa da fonte"
/// quando ela é maior que N: CS2 a 94 Hz (quadros a cada 10,6 ms) com 60 fps
/// pedidos publicava um sim, um não — ~47 fps; e um jogo a 60 Hz com jitter de
/// apresentação (16,4 ms, 16,9 ms…) perdia todo quadro adiantado. Medido no
/// trace da 1.0.5: 94 do DXGI → 42,8 publicados.
/// </para>
/// <para>
/// Agora: uma grade de horários (um a cada intervalo). Um quadro é publicado se
/// chega até meio intervalo antes do próximo horário; o horário avança um
/// intervalo por quadro publicado, então a média fica em N fps qualquer que seja
/// a taxa da fonte, e o jitter não descarta quadro. Se a fonte parar (tela
/// parada) e voltar, a grade recomeça do quadro novo em vez de "compensar"
/// publicando uma rajada.
/// </para>
/// </summary>
public sealed class FramePacer
{
    private readonly long _intervalMicros;
    private long _nextDueMicros = long.MinValue;

    public FramePacer(long intervalMicros) => _intervalMicros = Math.Max(1, intervalMicros);

    public bool ShouldPublish(long timestampMicros)
    {
        if (_nextDueMicros == long.MinValue)
        {
            _nextDueMicros = timestampMicros + _intervalMicros;
            return true;
        }
        if (timestampMicros < _nextDueMicros - _intervalMicros / 2) return false;
        _nextDueMicros = Math.Max(_nextDueMicros + _intervalMicros, timestampMicros + _intervalMicros);
        return true;
    }

    public void Reset() => _nextDueMicros = long.MinValue;
}

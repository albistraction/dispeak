namespace Concord.Desktop.Encoding;

/// <summary>
/// Controle das texturas NV12 de entrada do encoder, sem COM (testado em
/// <c>EncoderInputPoolTests</c>). O MFT lê a textura de forma assíncrona: se o
/// video processor escrevesse o próximo quadro nela antes de o encoder terminar, o
/// bitstream sairia com pedaços de dois quadros. Cada quadro copia a saída do
/// processor para um slot livre (GPU→GPU) e o slot só volta a ser livre quando o
/// encoder devolve um quadro codificado com horário igual ou posterior — sem quadros B
/// e em baixa latência, a saída de T prova que a entrada de T (e as anteriores) já foi
/// lida. Pool cheio = o quadro é descartado, nunca espera.
/// </summary>
public sealed class EncoderInputPool
{
    private readonly long?[] _inFlight;

    public EncoderInputPool(int slots)
    {
        if (slots < 1) throw new ArgumentOutOfRangeException(nameof(slots));
        _inFlight = new long?[slots];
    }

    public int SlotCount => _inFlight.Length;

    public int InFlightCount => _inFlight.Count(slot => slot is not null);

    /// <summary>Reserva um slot para o quadro de horário <paramref name="timestampMicros"/>;
    /// -1 quando todos estão com o encoder.</summary>
    public int TryAcquire(long timestampMicros)
    {
        for (var slot = 0; slot < _inFlight.Length; slot++)
        {
            if (_inFlight[slot] is not null) continue;
            _inFlight[slot] = timestampMicros;
            return slot;
        }
        return -1;
    }

    /// <summary>Saída com horário <paramref name="timestampMicros"/>: libera esse quadro e
    /// todos os anteriores (o encoder pode ter descartado algum no controle de taxa).</summary>
    public void ReleaseUpTo(long timestampMicros)
    {
        for (var slot = 0; slot < _inFlight.Length; slot++)
            if (_inFlight[slot] is { } held && held <= timestampMicros) _inFlight[slot] = null;
    }

    /// <summary>Devolve um slot que nunca chegou ao encoder (quadro substituído na fila).</summary>
    public void Release(int slot)
    {
        if (slot >= 0 && slot < _inFlight.Length) _inFlight[slot] = null;
    }

    public void Clear() => Array.Clear(_inFlight);
}

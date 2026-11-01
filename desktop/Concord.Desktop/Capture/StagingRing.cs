namespace Concord.Desktop.Capture;

/// <summary>Quadro já copiado para uma textura de staging, esperando a GPU terminar a cópia.</summary>
internal readonly record struct StagedFrame(int Width, int Height, long TimestampMicros, long SubmittedAtTicks, CapturedPixelFormat Format = CapturedPixelFormat.Bgra);

/// <summary>
/// Fila circular (FIFO) das texturas de staging da captura. Antes, cada quadro
/// era copiado para UMA textura e mapeado na hora (<c>Map</c> síncrono): a
/// thread de captura ficava parada até a GPU terminar a cópia — que, com um
/// jogo saturando a GPU, entra na fila atrás do quadro do jogo — segurando o
/// quadro do DXGI (<c>ReleaseFrame</c> só vinha depois) e serializando
/// captura, espera da GPU e as cópias de CPU. Com o anel, o quadro N é copiado
/// para um slot livre, o quadro do DXGI é liberado na hora, e os slots
/// pendentes são lidos (mais antigo primeiro) só quando a GPU já terminou
/// (<c>MapFlags.DoNotWait</c>). A latência da GPU passa a se sobrepor à
/// captura dos próximos quadros em vez de somar a cada um. Só a contabilidade
/// fica aqui (pura, testada em <c>StagingRingTests</c>); as texturas ficam no
/// engine, indexadas pelo slot.
/// </summary>
internal sealed class StagingRing
{
    private readonly StagedFrame[] _frames;
    private int _head;

    public StagingRing(int slotCount)
    {
        if (slotCount < 2) throw new ArgumentOutOfRangeException(nameof(slotCount), "O anel precisa de pelo menos 2 slots para sobrepor cópia e leitura.");
        _frames = new StagedFrame[slotCount];
    }

    public int SlotCount => _frames.Length;
    public int PendingCount { get; private set; }
    public bool HasPending => PendingCount > 0;
    public bool IsFull => PendingCount == _frames.Length;

    /// <summary>Slot onde o próximo quadro deve ser copiado. Com o anel cheio,
    /// é preciso antes concluir o mais antigo (ver <see cref="CompleteOldest"/>).</summary>
    public int NextWriteSlot => IsFull ? throw new InvalidOperationException("Anel de staging cheio.") : (_head + PendingCount) % _frames.Length;

    /// <summary>Marca como pendente o quadro que acabou de ser copiado para <see cref="NextWriteSlot"/>.</summary>
    public int Commit(StagedFrame frame)
    {
        var slot = NextWriteSlot;
        _frames[slot] = frame;
        PendingCount++;
        return slot;
    }

    public bool TryPeekOldest(out int slot, out StagedFrame frame)
    {
        slot = _head;
        frame = _frames[_head];
        return PendingCount > 0;
    }

    public void CompleteOldest()
    {
        if (PendingCount == 0) throw new InvalidOperationException("Nenhum quadro pendente no anel de staging.");
        _head = (_head + 1) % _frames.Length;
        PendingCount--;
    }

    /// <summary>Lê os pendentes em ordem até o primeiro que a GPU ainda não
    /// terminou: as cópias são executadas na ordem em que foram enviadas, então
    /// se o mais antigo não está pronto, nenhum mais novo está. <paramref name="tryRead"/>
    /// devolve false quando o slot ainda está em uso pela GPU. Devolve quantos
    /// quadros foram lidos.</summary>
    public int Drain(Func<int, StagedFrame, bool> tryRead)
    {
        var read = 0;
        while (TryPeekOldest(out var slot, out var frame))
        {
            if (!tryRead(slot, frame)) break;
            CompleteOldest();
            read++;
        }
        return read;
    }

    public void Clear()
    {
        _head = 0;
        PendingCount = 0;
    }
}

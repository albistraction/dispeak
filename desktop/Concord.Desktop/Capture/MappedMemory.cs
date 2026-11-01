using System.Buffers;

namespace Concord.Desktop.Capture;

/// <summary><see cref="Memory{T}"/> sobre a memória de uma textura de staging
/// mapeada, para entregar o quadro ao <see cref="IWindowVideoCaptureEngine.FrameCaptured"/>
/// sem copiá-lo antes para um <c>byte[]</c> (eram ~8 MB por quadro em 1080p).
/// Válido só enquanto o slot está mapeado; o engine reaproveita a instância.</summary>
internal sealed unsafe class MappedMemory : MemoryManager<byte>
{
    private byte* _pointer;
    private int _length;

    public Memory<byte> Wrap(IntPtr pointer, int length)
    {
        _pointer = (byte*)pointer;
        _length = length;
        return Memory;
    }

    public override Span<byte> GetSpan() => new(_pointer, _length);

    public override MemoryHandle Pin(int elementIndex = 0) => new(_pointer + elementIndex);

    public override void Unpin() { }

    protected override void Dispose(bool disposing)
    {
        _pointer = null;
        _length = 0;
    }
}

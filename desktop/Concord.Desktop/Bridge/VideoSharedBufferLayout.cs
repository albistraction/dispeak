using System.Runtime.CompilerServices;

namespace Concord.Desktop.Bridge;

/// <summary>
/// Layout (versão 2) do shared buffer de vídeo nativo→WebView2 — contrato com
/// <c>app/desktop-capture-video.ts</c>; mudou aqui, mude lá e nos testes dos
/// dois (<c>VideoSharedBufferLayoutTests</c>, <c>tests/desktop-capture-video.test.mjs</c>).
/// Tudo little-endian.
/// <code>
/// [0..4)    latestFrame  número do último quadro COMPLETO (1, 2, 3…; 0 = nenhum)
/// [4..8)    version      2
/// [8..12)   slotCount    3
/// [16 + 32·k ..)  metadados do slot k:
///     [0..4) beginFrame  número do quadro sendo/sido escrito (gravado ANTES dos pixels)
///     [4..8) endFrame    número do quadro completo (gravado DEPOIS dos pixels)
///     [8..12) width  [12..16) height  [16..20) stride (bytes por linha)
///     [24..32) timestampMicros (instante real de captura, relógio QPC)
/// [HeaderBytes + k·slotBytes ..)  pixels BGRA do slot k, linhas de `stride` bytes
/// </code>
/// O quadro n vai sempre para o slot <c>n % SlotCount</c>. Por que três slots
/// e não "último quadro vence" num buffer só (versão 1):
/// <list type="bullet">
/// <item>Sem tearing: o JS copia o slot enquanto o C# já escreve o PRÓXIMO
/// quadro em outro slot. O par begin/end é um seq-lock por slot — o JS lê
/// <c>endFrame == n</c>, monta o <c>VideoFrame</c> (que copia os bytes) e
/// confirma <c>beginFrame == n</c>; se mudou, o slot foi sobrescrito durante a
/// leitura e o quadro é descartado em vez de sair rasgado.</item>
/// <item>Sem perder quadro pelo jitter da thread principal da página: o JS faz
/// polling num timer, e um tick atrasado (React, GC) antes perdia todo quadro
/// sobrescrito no meio. Agora ele lê até <c>SlotCount - 1</c> quadros não lidos
/// de uma vez, em ordem.</item>
/// </list>
/// A cópia é de um bloco só (linhas com o pitch da textura mapeada, sem
/// reempacotar): o <c>VideoFrame</c> recebe o <c>stride</c> em <c>layout</c>.
/// </summary>
internal static class VideoSharedBufferLayout
{
    public const int Version = 2;
    public const int SlotCount = 3;
    public const int SlotMetadataOffset = 16;
    public const int SlotMetadataBytes = 32;
    public const int HeaderBytes = 128; // 16 + 3·32 = 112, alinhado a 64
    private const int Alignment = 64;

    /// <summary>Folga de 25% por slot para não recriar o shared buffer a cada
    /// pequena variação de tamanho da janela capturada.</summary>
    public static int SlotBytesFor(int frameBytes) => checked(AlignUp((int)(frameBytes * 1.25)));

    public static int TotalBytesFor(int slotBytes) => checked(HeaderBytes + SlotCount * slotBytes);

    public static int SlotFor(uint frameNumber) => (int)(frameNumber % SlotCount);

    public static int PixelOffset(int slot, int slotBytes) => HeaderBytes + slot * slotBytes;

    /// <summary>O quadro chega como <paramref name="height"/> linhas de mesmo
    /// tamanho (o pitch da textura mapeada, ≥ largura·4) — o stride é o
    /// tamanho total dividido pela altura. Null quando o tamanho não fecha.</summary>
    public static int? StrideOf(int width, int height, int length)
    {
        if (width <= 0 || height <= 0 || length <= 0 || length % height != 0) return null;
        var stride = length / height;
        return stride >= width * 4 ? stride : null;
    }

    public static string AdditionalDataJson(int slotBytes) =>
        // Sem "capacityBytes" de propósito: o consumidor da versão 1 só aceita
        // buffers com esse campo, então uma página antiga ignora este buffer
        // (fica sem vídeo) em vez de interpretar a versão 2 como lixo na tela.
        $$"""{"kind":"video","version":{{Version}},"headerBytes":{{HeaderBytes}},"slotCount":{{SlotCount}},"slotBytes":{{slotBytes}},"totalBytes":{{TotalBytesFor(slotBytes)}}}""";

    public static void Initialize(Span<byte> buffer)
    {
        buffer[..HeaderBytes].Clear();
        WriteInt(buffer, 4, Version);
        WriteInt(buffer, 8, SlotCount);
    }

    public static void WriteFrame(Span<byte> buffer, int slotBytes, uint frameNumber, int width, int height, int stride, long timestampMicros, ReadOnlySpan<byte> pixels)
    {
        var slot = SlotFor(frameNumber);
        var meta = SlotMetadataOffset + slot * SlotMetadataBytes;
        var frameNumberAsInt = unchecked((int)frameNumber);

        // Ordem do seq-lock: begin → (barreira) → pixels/metadados → end → latest.
        // A barreira completa impede que as escritas dos pixels fiquem visíveis
        // antes do begin (x64 já garante; ARM64 não).
        Volatile.Write(ref IntAt(buffer, meta), frameNumberAsInt);
        Interlocked.MemoryBarrier();
        pixels.CopyTo(buffer.Slice(PixelOffset(slot, slotBytes), pixels.Length));
        WriteInt(buffer, meta + 8, width);
        WriteInt(buffer, meta + 12, height);
        WriteInt(buffer, meta + 16, stride);
        Unsafe.As<byte, long>(ref buffer[meta + 24]) = timestampMicros;
        Volatile.Write(ref IntAt(buffer, meta + 4), frameNumberAsInt);
        Volatile.Write(ref IntAt(buffer, 0), frameNumberAsInt);
    }

    private static ref int IntAt(Span<byte> buffer, int offset) => ref Unsafe.As<byte, int>(ref buffer[offset]);

    private static void WriteInt(Span<byte> buffer, int offset, int value) => IntAt(buffer, offset) = value;

    private static int AlignUp(int value) => (value + Alignment - 1) / Alignment * Alignment;
}

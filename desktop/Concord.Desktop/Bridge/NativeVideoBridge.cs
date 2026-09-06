using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.Bridge;

/// <summary>
/// Mesmo mecanismo de <see cref="NativeAudioBridge"/> (CoreWebView2SharedBuffer,
/// sem base64/JSON grande), mas de "quadro mais recente vence" em vez de ring
/// buffer: vídeo tolera perder um quadro atrasado, áudio não. Header: [0..4)
/// frameCounter, [4..8) width, [8..12) height, [12..16) reservado, [16..24)
/// timestampMicros (o instante real de captura do quadro, não de quando o JS
/// checou o buffer — ver comentário em PublishFrame). O JS lê o contador, e se
/// mudou desde a última leitura, copia os bytes BGRA e monta um
/// <c>VideoFrame</c> para um <c>MediaStreamTrackGenerator</c> — ver
/// <c>app/desktop-capture-video.ts</c>.
/// </summary>
public sealed class NativeVideoBridge : IDisposable
{
    private const int HeaderBytes = 24;
    private CoreWebView2SharedBuffer? _sharedBuffer;
    private IntPtr _bufferPointer;
    private int _allocatedCapacityBytes;
    private uint _frameCounter;
    private readonly CoreWebView2 _core;

    public NativeVideoBridge(CoreWebView2 core) => _core = core;

    /// <param name="timestampMicros">Instante real de captura do quadro (de
    /// <see cref="VideoFrameCaptured.TimestampMicros"/>, derivado do timestamp
    /// de apresentação do DXGI) — NÃO o instante em que o JS leu o buffer.
    /// O JS faz polling num timer fixo (16ms) mas quadros novos só chegam
    /// quando a tela realmente muda, em intervalos irregulares; usar
    /// <c>performance.now()</c> no momento da leitura como timestamp do
    /// <c>VideoFrame</c> gerava espaçamento artificial e errático entre
    /// quadros (o polling é regular, a chegada de quadros novos não é),
    /// confundindo o pacer/jitter buffer do WebRTC do lado de quem assiste —
    /// via de fora, isso aparece como "trava e depois pula", exatamente o
    /// sintoma relatado. Gravar o timestamp real de captura aqui deixa o
    /// espaçamento entre quadros no <c>VideoFrame</c> refletir a cadência
    /// real da captura, não a do polling.</param>
    public unsafe void PublishFrame(int width, int height, ReadOnlySpan<byte> bgra, long timestampMicros)
    {
        try
        {
            var neededBytes = HeaderBytes + bgra.Length;
            if (_sharedBuffer is null || neededBytes > _allocatedCapacityBytes)
            {
                // PublishFrame agora é chamado da worker thread free-threaded do
                // DXGI (ver WgcWindowVideoCaptureEngine), não mais da UI — mas
                // CreateSharedBuffer/PostSharedBufferToScript são APIs do
                // CoreWebView2 e exigem rodar na thread que é dona do WebView2.
                // Isso só acontece na primeira publicação e quando o tamanho
                // capturado muda (raro), nunca por quadro.
                var dispatcher = System.Windows.Application.Current?.Dispatcher;
                if (dispatcher is not null && !dispatcher.CheckAccess()) dispatcher.Invoke(() => Allocate(neededBytes));
                else Allocate(neededBytes);
            }

            var destination = new Span<byte>((void*)(_bufferPointer + HeaderBytes), bgra.Length);
            bgra.CopyTo(destination);

            *(int*)(_bufferPointer + 4) = width;
            *(int*)(_bufferPointer + 8) = height;
            *(long*)(_bufferPointer + 16) = timestampMicros;
            _frameCounter++;
            // O contador no próprio shared buffer é a barreira de publicação:
            // dimensões/timestamp/pixels precisam estar visíveis antes de o JS
            // observar que existe um quadro novo.
            Volatile.Write(ref *(int*)_bufferPointer, unchecked((int)_frameCounter));
        }
        catch (Exception)
        {
            return;
        }
    }

    private void Allocate(int minimumBytes)
    {
        // Realoca com folga (25%) para não recriar o shared buffer a cada
        // pequena variação de resolução da janela capturada.
        _sharedBuffer?.Dispose();
        _allocatedCapacityBytes = (int)(minimumBytes * 1.25);
        _sharedBuffer = _core.Environment.CreateSharedBuffer((ulong)_allocatedCapacityBytes);
        _bufferPointer = _sharedBuffer.Buffer;
        var additionalData = $$"""{"headerBytes":{{HeaderBytes}},"capacityBytes":{{_allocatedCapacityBytes}}}""";
        _core.PostSharedBufferToScript(_sharedBuffer, CoreWebView2SharedBufferAccess.ReadOnly, additionalData);
    }

    /// <summary>
    /// Chamar no início de TODA captura nova (não só a primeira do processo).
    /// <see cref="_sharedBuffer"/> só é recriado/repostado quando é nulo — sem
    /// isto, a segunda captura em diante (o objeto <see cref="NativeVideoBridge"/>
    /// vive pelo processo inteiro, uma instância só, reusada sessão após
    /// sessão) nunca gera um novo <c>sharedbufferreceived</c> pro listener novo
    /// que o lado web acabou de registrar — o JS fica esperando pra sempre um
    /// evento que já aconteceu uma única vez, sessões atrás, entregue a um
    /// listener que já nem existe mais. É por isso que só a primeira
    /// transmissão de uma sessão do app funcionava.
    /// </summary>
    public void ResetForNewSession()
    {
        _sharedBuffer?.Dispose();
        _sharedBuffer = null;
        _bufferPointer = IntPtr.Zero;
        _allocatedCapacityBytes = 0;
        _frameCounter = 0;
    }

    public void Dispose()
    {
        _sharedBuffer?.Dispose();
        _sharedBuffer = null;
        _bufferPointer = IntPtr.Zero;
    }
}

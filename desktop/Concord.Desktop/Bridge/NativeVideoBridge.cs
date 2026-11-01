using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.Bridge;

/// <summary>
/// Mesmo mecanismo de <see cref="NativeAudioBridge"/> (CoreWebView2SharedBuffer,
/// sem base64/JSON grande). O layout — três slots com seq-lock por slot, para
/// o JS nunca ler um quadro rasgado nem perder quadro por jitter do timer — está
/// em <see cref="VideoSharedBufferLayout"/>. O JS lê os quadros novos e monta
/// <c>VideoFrame</c>s para um <c>MediaStreamTrackGenerator</c> — ver
/// <c>app/desktop-capture-video.ts</c>.
/// </summary>
public sealed class NativeVideoBridge : IDisposable
{
    private CoreWebView2SharedBuffer? _sharedBuffer;
    private IntPtr _bufferPointer;
    private int _totalBytes;
    private int _slotBytes;
    private uint _frameNumber;
    private readonly CoreWebView2 _core;

    public NativeVideoBridge(CoreWebView2 core) => _core = core;

    /// <param name="pixels">O quadro como linhas de mesmo tamanho (o pitch da
    /// textura): <paramref name="height"/> linhas em BGRA, <c>height·3/2</c> em
    /// NV12 — ver <see cref="Capture.VideoFrameCaptured"/>. Copiado num bloco
    /// só, sem reempacotar as linhas.</param>
    /// <param name="format">Vai no metadado do slot; o JS monta o
    /// <c>VideoFrame</c> no formato certo quadro a quadro.</param>
    /// <param name="timestampMicros">Instante real de captura do quadro (de
    /// <see cref="Capture.VideoFrameCaptured.TimestampMicros"/>, derivado do timestamp
    /// de apresentação do DXGI) — NÃO o instante em que o JS leu o buffer.
    /// O JS faz polling num timer fixo (16ms) mas quadros novos só chegam
    /// quando a tela realmente muda, em intervalos irregulares; usar
    /// <c>performance.now()</c> no momento da leitura como timestamp do
    /// <c>VideoFrame</c> gerava espaçamento artificial e errático entre
    /// quadros, que o pacer/jitter buffer do WebRTC de quem assiste lia como
    /// "trava e depois pula".</param>
    public unsafe void PublishFrame(int width, int height, ReadOnlySpan<byte> pixels, long timestampMicros, Capture.CapturedPixelFormat format)
    {
        try
        {
            if (VideoSharedBufferLayout.StrideOf(width, height, pixels.Length, format) is not { } stride) return;
            // Também cobre a troca NV12→BGRA no meio da captura (fallback):
            // o quadro BGRA é ~2,7× maior e ganha um buffer novo.
            if (_sharedBuffer is null || pixels.Length > _slotBytes)
            {
                // PublishFrame é chamado da thread de captura, não da UI — mas
                // CreateSharedBuffer/PostSharedBufferToScript são APIs do
                // CoreWebView2 e exigem rodar na thread que é dona do WebView2.
                // Isso só acontece na primeira publicação e quando o tamanho
                // capturado cresce além da folga (raro), nunca por quadro.
                var frameBytes = pixels.Length;
                var dispatcher = System.Windows.Application.Current?.Dispatcher;
                if (dispatcher is not null && !dispatcher.CheckAccess()) dispatcher.Invoke(() => Allocate(frameBytes));
                else Allocate(frameBytes);
            }

            var buffer = new Span<byte>((void*)_bufferPointer, _totalBytes);
            VideoSharedBufferLayout.WriteFrame(buffer, _slotBytes, ++_frameNumber, width, height, stride, timestampMicros, pixels, format);
        }
        catch (Exception)
        {
            return;
        }
    }

    private unsafe void Allocate(int frameBytes)
    {
        _sharedBuffer?.Dispose();
        _slotBytes = VideoSharedBufferLayout.SlotBytesFor(frameBytes);
        _totalBytes = VideoSharedBufferLayout.TotalBytesFor(_slotBytes);
        _sharedBuffer = _core.Environment.CreateSharedBuffer((ulong)_totalBytes);
        _bufferPointer = _sharedBuffer.Buffer;
        // Buffer novo = numeração nova: o JS zera o "último lido" ao receber
        // este buffer, então não há latestFrame herdado do anterior.
        _frameNumber = 0;
        VideoSharedBufferLayout.Initialize(new Span<byte>((void*)_bufferPointer, _totalBytes));
        _core.PostSharedBufferToScript(_sharedBuffer, CoreWebView2SharedBufferAccess.ReadOnly, VideoSharedBufferLayout.AdditionalDataJson(_slotBytes));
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
        _totalBytes = 0;
        _slotBytes = 0;
        _frameNumber = 0;
    }

    public void Dispose()
    {
        _sharedBuffer?.Dispose();
        _sharedBuffer = null;
        _bufferPointer = IntPtr.Zero;
    }
}

using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.Bridge;

/// <summary>
/// Transporte de áudio nativo → JS sem base64 nem arrays JSON grandes: um
/// <see cref="CoreWebView2SharedBuffer"/> com um ring buffer de produtor único
/// (este processo) / consumidor único (o script principal do frontend, que
/// repassa pedaços pequenos para um AudioWorklet — ver
/// <c>app/desktop-audio-ring.ts</c>). Protocolo publish-then-count: os dados de
/// um lote são escritos antes do contador de quadros ser avançado
/// (<see cref="Volatile.Write"/>), então o lado JS nunca lê um quadro
/// parcialmente escrito, mesmo sem lock — é seguro porque há exatamente um
/// escritor (esta classe) e a leitura no JS só avança para trás do contador
/// publicado.
/// </summary>
public sealed class NativeAudioBridge : IDisposable
{
    public const int SampleRate = 48_000;
    public const int Channels = 2;
    public const int HeaderBytes = 32; // [0..4) writeFrameCounter, [4..8) sampleRate, [8..12) channels, [12..16) overrunCount, [16..20) falhas do Windows, resto reservado
    private const int CapacityFrames = SampleRate; // 1s de fôlego — generoso para variação de agendamento sem estourar

    private readonly CoreWebView2 _core;
    private CoreWebView2SharedBuffer? _sharedBuffer;
    private IntPtr _bufferPointer;
    private uint _writeFrameCounter;
    private uint _overrunCount;
    private uint _windowsGlitchCount;

    public NativeAudioBridge(CoreWebView2 core) => _core = core;

    public void EnsureReady()
    {
        if (_sharedBuffer is not null) return;

        // CreateSharedBuffer/PostSharedBufferToScript são APIs do CoreWebView2
        // e exigem rodar na thread dona do WebView2 — jogam InvalidOperationException
        // na hora se chamadas de outra thread. EnsureReady é disparado a partir de
        // NativeCaptureCoordinator.Emit(Capturing), que roda na continuação de
        // audio.StartAsync (WasapiProcessLoopbackEngine usa
        // RunContinuationsAsynchronously, ou seja, retoma numa thread do
        // ThreadPool, não na UI) — sem este marshaling, essa exceção matava o
        // StartAsync inteiro bem na hora em que a captura de janela finalmente
        // começava a funcionar de verdade, sem deixar nenhum rastro visível.
        // Ver o mesmo padrão em NativeVideoBridge.PublishFrame/Allocate.
        var dispatcher = System.Windows.Application.Current?.Dispatcher;
        if (dispatcher is not null && !dispatcher.CheckAccess()) dispatcher.Invoke(AllocateSharedBuffer);
        else AllocateSharedBuffer();
    }

    private void AllocateSharedBuffer()
    {
        if (_sharedBuffer is not null) return;

        var totalBytes = (ulong)(HeaderBytes + CapacityFrames * Channels * sizeof(float));
        _sharedBuffer = _core.Environment.CreateSharedBuffer(totalBytes);
        _bufferPointer = _sharedBuffer.Buffer;

        WriteHeaderInt32(0, 0); // writeFrameCounter
        WriteHeaderInt32(4, SampleRate);
        WriteHeaderInt32(8, Channels);
        WriteHeaderInt32(12, 0); // overrunCount
        WriteHeaderInt32(16, unchecked((int)_windowsGlitchCount));

        var additionalData = $$"""{"capacityFrames":{{CapacityFrames}},"sampleRate":{{SampleRate}},"channels":{{Channels}},"headerBytes":{{HeaderBytes}}}""";
        _core.PostSharedBufferToScript(_sharedBuffer, CoreWebView2SharedBufferAccess.ReadOnly, additionalData);
    }

    /// <summary>Recebe PCM float32 estéreo já em 48kHz (ver <c>AudioFormatConverter</c>) e publica no ring.</summary>
    public void PublishSamples(ReadOnlySpan<float> interleavedStereo)
    {
        if (_sharedBuffer is null) return;
        var frameCount = interleavedStereo.Length / Channels;
        if (frameCount == 0) return;

        if (frameCount > CapacityFrames)
        {
            // lote absurdamente maior que o ring inteiro — não deveria acontecer
            // com os tamanhos de pacote do WASAPI, mas descarta o excedente em
            // vez de escrever fora dos limites.
            interleavedStereo = interleavedStereo[^(CapacityFrames * Channels)..];
            frameCount = CapacityFrames;
            RegisterOverrun();
        }

        var startFrame = (int)(_writeFrameCounter % CapacityFrames);
        var framesUntilWrap = CapacityFrames - startFrame;
        var dataOffset = HeaderBytes;

        if (frameCount <= framesUntilWrap)
        {
            CopyFloats(interleavedStereo, dataOffset + startFrame * Channels * sizeof(float));
        }
        else
        {
            var firstPart = framesUntilWrap * Channels;
            CopyFloats(interleavedStereo[..firstPart], dataOffset + startFrame * Channels * sizeof(float));
            CopyFloats(interleavedStereo[firstPart..], dataOffset);
        }

        _writeFrameCounter += (uint)frameCount;
        unsafe { Volatile.Write(ref *(int*)_bufferPointer, unchecked((int)_writeFrameCounter)); }
    }

    /// <summary>O Windows perdeu som antes de entregar à captura: a página põe o contador no log da transmissão.</summary>
    public void RegisterWindowsGlitch()
    {
        _windowsGlitchCount++;
        if (_sharedBuffer is not null) WriteHeaderInt32(16, unchecked((int)_windowsGlitchCount));
    }

    private void RegisterOverrun()
    {
        _overrunCount++;
        WriteHeaderInt32(12, unchecked((int)_overrunCount));
    }

    private unsafe void CopyFloats(ReadOnlySpan<float> source, int byteOffset)
    {
        var destination = new Span<float>((void*)(_bufferPointer + byteOffset), source.Length);
        source.CopyTo(destination);
    }

    private unsafe void WriteHeaderInt32(int byteOffset, int value) =>
        *(int*)(_bufferPointer + byteOffset) = value;

    /// <summary>Mesmo motivo de <see cref="Bridge.NativeVideoBridge.ResetForNewSession"/>:
    /// chamar no início de toda captura nova, não só a primeira — <see cref="EnsureReady"/>
    /// só (re)posta o shared buffer quando ele é nulo.</summary>
    public void ResetForNewSession()
    {
        _sharedBuffer?.Dispose();
        _sharedBuffer = null;
        _bufferPointer = IntPtr.Zero;
        _writeFrameCounter = 0;
        _overrunCount = 0;
        _windowsGlitchCount = 0;
    }

    public void Dispose()
    {
        _sharedBuffer?.Dispose();
        _sharedBuffer = null;
        _bufferPointer = IntPtr.Zero;
    }
}

using System.Runtime.InteropServices;

namespace Concord.Desktop.Capture.Interop;

// P/Invoke e COM cru para WASAPI Process Loopback. Não há binding gerenciado
// oficial para AUDIOCLIENT_ACTIVATION_PARAMS/ActivateAudioInterfaceAsync no
// .NET, então isto espelha, o mais literalmente possível, audioclient.h e
// audioclientactivationparams.h do Windows SDK. Fica isolado neste único
// arquivo de propósito — nenhuma outra parte do app deve declarar COM cru.

[StructLayout(LayoutKind.Sequential)]
public struct WAVEFORMATEX
{
    public ushort wFormatTag;
    public ushort nChannels;
    public uint nSamplesPerSec;
    public uint nAvgBytesPerSec;
    public ushort nBlockAlign;
    public ushort wBitsPerSample;
    public ushort cbSize;

    public const ushort WAVE_FORMAT_IEEE_FLOAT = 3;
    public const ushort WAVE_FORMAT_PCM = 1;

    public static WAVEFORMATEX Float32(uint sampleRate, ushort channels)
    {
        var blockAlign = (ushort)(channels * 4);
        return new WAVEFORMATEX
        {
            wFormatTag = WAVE_FORMAT_IEEE_FLOAT,
            nChannels = channels,
            nSamplesPerSec = sampleRate,
            wBitsPerSample = 32,
            nBlockAlign = blockAlign,
            nAvgBytesPerSec = sampleRate * blockAlign,
            cbSize = 0,
        };
    }

    /// <summary>PCM 16 bits — o formato "qualidade de CD" que a amostra oficial
    /// da Microsoft (ApplicationLoopback) usa para o IAudioClient de process
    /// loopback, cujo GetMixFormat/IsFormatSupported não são implementados
    /// (E_NOTIMPL). Junto com AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM em Initialize,
    /// o WASAPI converte sozinho entre este formato fixo e o que o motor de
    /// áudio realmente usa por baixo.</summary>
    public static WAVEFORMATEX Pcm16(uint sampleRate, ushort channels)
    {
        var blockAlign = (ushort)(channels * 2);
        return new WAVEFORMATEX
        {
            wFormatTag = WAVE_FORMAT_PCM,
            nChannels = channels,
            nSamplesPerSec = sampleRate,
            wBitsPerSample = 16,
            nBlockAlign = blockAlign,
            nAvgBytesPerSec = sampleRate * blockAlign,
            cbSize = 0,
        };
    }
}

public enum AUDIOCLIENT_ACTIVATION_TYPE
{
    AUDIOCLIENT_ACTIVATION_TYPE_DEFAULT = 0,
    AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK = 1,
}

public enum PROCESS_LOOPBACK_MODE
{
    PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE = 0,
    PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE = 1,
}

[StructLayout(LayoutKind.Sequential)]
public struct AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS
{
    public uint TargetProcessId;
    public PROCESS_LOOPBACK_MODE ProcessLoopbackMode;
}

[StructLayout(LayoutKind.Explicit)]
public struct AUDIOCLIENT_ACTIVATION_PARAMS
{
    [FieldOffset(0)] public AUDIOCLIENT_ACTIVATION_TYPE ActivationType;
    // A union do C++ começa logo após o enum de 4 bytes; em x64 não há padding
    // extra aqui porque AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS só tem campos de 4 bytes.
    [FieldOffset(4)] public AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS ProcessLoopbackParams;
}

[StructLayout(LayoutKind.Sequential)]
public struct PROPVARIANT_BLOB
{
    public ushort vt; // VT_BLOB = 65
    public ushort wReserved1, wReserved2, wReserved3;
    public uint cbSize;
    public IntPtr pBlobData;
    // PROPVARIANT é maior que isto no total (16 bytes de "payload" após o
    // cabeçalho vt); como só usamos o layout BLOB, preenchemos o resto com
    // padding explícito para bater o tamanho de uma PROPVARIANT real (16 bytes
    // de header + 8 bytes de payload em x64 = 24 bytes no total do union).
    private readonly ulong _padding;
}

// IID CORRIGIDO: este era, por engano, o IID de IAgileObject
// (94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90) — o IID de verdade de
// IActivateAudioInterfaceCompletionHandler (mmdeviceapi.h) é este abaixo. O
// GUID errado não impedia a chamada direta ao método (o vtable bate porque
// só há um método além de IUnknown), mas o marshaling do COM entre
// apartamentos de thread (ActivateAudioInterfaceAsync entrega o callback numa
// thread diferente da que o registrou) usa o IID pra decidir COMO marshalar
// a chamada — com o IID errado, o COM caía num caminho de marshaling padrão
// que não tem proxy/stub registrado pra esta interface customizada e falhava
// com E_NOTIMPL (0x80004001), exatamente o erro visto na captura de
// janela/app (a captura de tela nunca usa este caminho porque não captura
// áudio por processo, só vídeo — por isso só a de janela quebrava).
[ComImport]
[Guid("41d949ab-9862-444a-80f6-c261334da5eb")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IActivateAudioInterfaceCompletionHandler
{
    void ActivateCompleted(IActivateAudioInterfaceAsyncOperation activateOperation);
}

/// <summary>
/// Interface marcadora sem métodos (IID real, o mesmo que estava
/// incorretamente atribuído acima) — implementá-la no handler do callback diz
/// ao COM "este objeto é livre de apartamento, chame direto sem
/// marshaling/proxy", que é o comportamento recomendado pela própria
/// documentação da Microsoft para implementações de
/// IActivateAudioInterfaceCompletionHandler.
/// </summary>
[ComImport]
[Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAgileObject
{
}

[ComImport]
[Guid("72a22d78-cde4-431d-b8cc-843a71199b6d")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IActivateAudioInterfaceAsyncOperation
{
    void GetActivateResult(out int activateResult, [MarshalAs(UnmanagedType.IUnknown)] out object activatedInterface);
}

[ComImport]
[Guid("1cb9ad4c-dbfa-4c32-b178-c2f568a703b2")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioClient
{
    int Initialize(int shareMode, uint streamFlags, long hnsBufferDuration, long hnsPeriodicity, ref WAVEFORMATEX format, IntPtr audioSessionGuid);
    int GetBufferSize(out uint numBufferFrames);
    int GetStreamLatency(out long latency);
    int GetCurrentPadding(out uint numPaddingFrames);
    int IsFormatSupported(int shareMode, ref WAVEFORMATEX format, IntPtr closestMatch);
    int GetMixFormat(out IntPtr deviceFormat);
    int GetDevicePeriod(out long defaultDevicePeriod, out long minimumDevicePeriod);
    int Start();
    int Stop();
    int Reset();
    int SetEventHandle(IntPtr eventHandle);
    int GetService([MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IntPtr service);
}

[ComImport]
[Guid("c8adbd64-e71e-48a0-a4de-185c395cd317")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioCaptureClient
{
    int GetBuffer(out IntPtr data, out uint numFramesToRead, out uint flags, out ulong devicePosition, out ulong qpcPosition);
    int ReleaseBuffer(uint numFramesRead);
    int GetNextPacketSize(out uint numFramesInNextPacket);
}

public static class WasapiNativeMethods
{
    public const int AUDCLNT_SHAREMODE_SHARED = 0;
    public const uint AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000;
    public const uint AUDCLNT_STREAMFLAGS_EVENTCALLBACK = 0x00040000;
    // O device virtual de process loopback não implementa GetMixFormat/
    // IsFormatSupported (E_NOTIMPL) — é preciso informar um formato fixo na
    // mão em vez de perguntar ao device, e esta flag pede pro WASAPI
    // converter internamente entre esse formato fixo e o que o motor de
    // áudio realmente usa, exatamente como a amostra oficial da Microsoft
    // (ApplicationLoopback) faz.
    public const uint AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM = 0x80000000;
    public const uint AUDCLNT_BUFFERFLAGS_SILENT = 0x2;
    public const uint AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY = 0x1;

    public static readonly Guid IID_IAudioClient = new("1cb9ad4c-dbfa-4c32-b178-c2f568a703b2");
    public static readonly Guid IID_IAudioCaptureClient = new("c8adbd64-e71e-48a0-a4de-185c395cd317");

    /// <summary>Device interface path virtual, definido pelo Windows para ativar loopback por processo.</summary>
    public const string VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK = "VAD\\Process_Loopback";

    [DllImport("Mmdevapi.dll", PreserveSig = false)]
    public static extern void ActivateAudioInterfaceAsync(
        [MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath,
        [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        IntPtr activationParams,
        IActivateAudioInterfaceCompletionHandler completionHandler,
        out IActivateAudioInterfaceAsyncOperation activationOperation);

    [DllImport("ole32.dll")]
    public static extern void CoTaskMemFree(IntPtr ptr);
}

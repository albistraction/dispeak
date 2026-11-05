namespace Concord.Desktop.Capture;

public enum WindowCaptureStopReason
{
    UserRequested,
    WindowClosed,
    WindowMinimized,
    ProtectedContent,
    Error,
}

/// <summary>Formato dos bytes de um <see cref="VideoFrameCaptured"/>. O valor
/// numérico é o código gravado no metadado do slot do shared buffer
/// (<c>VideoSharedBufferLayout</c>, versão 3).</summary>
public enum CapturedPixelFormat
{
    /// <summary>Uma linha de <c>Width·4</c> bytes úteis por linha do quadro (compatibilidade).</summary>
    Bgra = 0,
    /// <summary>Plano Y (<c>Height</c> linhas) seguido do plano UV intercalado
    /// (<c>Height/2</c> linhas), os dois com o mesmo pitch. Convertido na GPU.</summary>
    Nv12 = 1,
}

/// <summary>Um quadro capturado. <see cref="Pixels"/> traz linhas de mesmo
/// tamanho — o pitch da textura de staging mapeada, que pode ser maior que a
/// largura útil: <c>Height</c> linhas em BGRA, <c>Height·3/2</c> em NV12 (ver
/// <see cref="CapturedPixelFormat"/>) — e aponta direto para a memória mapeada
/// da GPU: só é válido DURANTE o evento
/// <see cref="IWindowVideoCaptureEngine.FrameCaptured"/>. Quem precisar guardar
/// o quadro copia antes de retornar (é o que <c>NativeVideoBridge.PublishFrame</c> faz).</summary>
public sealed record VideoFrameCaptured(int Width, int Height, ReadOnlyMemory<byte> Pixels, long TimestampMicros, CapturedPixelFormat Format);

/// <summary>Captura de uma única janela ou de um monitor inteiro via DXGI Desktop Duplication —
/// nunca "a área de trabalho" de forma implícita: o alvo é sempre explícito e veio de
/// <see cref="ProcessEnumerator"/>.</summary>
public interface IWindowVideoCaptureEngine : IAsyncDisposable
{
    event EventHandler<VideoFrameCaptured>? FrameCaptured;
    event EventHandler<WindowCaptureStopReason>? StoppedUnexpectedly;
    /// <summary>DIAGNÓSTICO TEMPORÁRIO — ver WgcWindowVideoCaptureEngine.Diag (também vai para o arquivo de CONCORD_CAPTURE_TRACE).</summary>
    event EventHandler<string>? Diagnostic;
    /// <summary>Uma vez por segundo enquanto captura, mesmo sem quadro nenhum (fonte parada = 0).</summary>
    event EventHandler<CaptureRate>? RateMeasured;

    bool IsCapturing { get; }

    /// <summary>
    /// Lança <see cref="NotSupportedException"/> quando o alvo está protegido
    /// (DRM / anti-cheat / fullscreen exclusivo) — o chamador traduz isso em
    /// <c>capture.error</c> com uma mensagem clara em vez de silenciosamente
    /// entregar uma tela preta.
    /// </summary>
    Task StartAsync(long handle, CaptureTargetKind kind, CaptureQualityOptions quality, CancellationToken cancellationToken);

    Task StopAsync();
}

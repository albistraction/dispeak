namespace Concord.Desktop.Capture;

public enum WindowCaptureStopReason
{
    UserRequested,
    WindowClosed,
    WindowMinimized,
    ProtectedContent,
    Error,
}

/// <summary>Um quadro capturado. <see cref="Bgra"/> traz <see cref="Height"/>
/// linhas de mesmo tamanho — o pitch da textura de staging mapeada, que pode
/// ser maior que <c>Width·4</c> (o stride é <c>Bgra.Length / Height</c>) — e
/// aponta direto para a memória mapeada da GPU: só é válido DURANTE o evento
/// <see cref="IWindowVideoCaptureEngine.FrameCaptured"/>. Quem precisar guardar
/// o quadro copia antes de retornar (é o que <c>NativeVideoBridge.PublishFrame</c> faz).</summary>
public sealed record VideoFrameCaptured(int Width, int Height, ReadOnlyMemory<byte> Bgra, long TimestampMicros);

/// <summary>Captura de uma única janela ou de um monitor inteiro via DXGI Desktop Duplication —
/// nunca "a área de trabalho" de forma implícita: o alvo é sempre explícito e veio de
/// <see cref="ProcessEnumerator"/>.</summary>
public interface IWindowVideoCaptureEngine : IAsyncDisposable
{
    event EventHandler<VideoFrameCaptured>? FrameCaptured;
    event EventHandler<WindowCaptureStopReason>? StoppedUnexpectedly;
    /// <summary>DIAGNÓSTICO TEMPORÁRIO — ver WgcWindowVideoCaptureEngine.Diag (também vai para o arquivo de CONCORD_CAPTURE_TRACE).</summary>
    event EventHandler<string>? Diagnostic;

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

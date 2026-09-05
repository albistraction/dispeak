namespace Concord.Desktop.Capture;

public enum WindowCaptureStopReason
{
    UserRequested,
    WindowClosed,
    WindowMinimized,
    ProtectedContent,
    Error,
}

public sealed record VideoFrameCaptured(int Width, int Height, ReadOnlyMemory<byte> Bgra, long TimestampMicros);

/// <summary>Captura de uma única janela ou de um monitor inteiro via DXGI Desktop Duplication —
/// nunca "a área de trabalho" de forma implícita: o alvo é sempre explícito e veio de
/// <see cref="ProcessEnumerator"/>.</summary>
public interface IWindowVideoCaptureEngine : IAsyncDisposable
{
    event EventHandler<VideoFrameCaptured>? FrameCaptured;
    event EventHandler<WindowCaptureStopReason>? StoppedUnexpectedly;
    /// <summary>DIAGNÓSTICO TEMPORÁRIO — ver WgcWindowVideoCaptureEngine.ProcessCapturedTexture.</summary>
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

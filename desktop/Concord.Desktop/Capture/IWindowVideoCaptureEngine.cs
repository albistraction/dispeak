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

/// <summary>Captura de uma única janela via Windows Graphics Capture, nunca da área de trabalho inteira.</summary>
public interface IWindowVideoCaptureEngine : IAsyncDisposable
{
    event EventHandler<VideoFrameCaptured>? FrameCaptured;
    event EventHandler<WindowCaptureStopReason>? StoppedUnexpectedly;

    bool IsCapturing { get; }

    /// <summary>
    /// Lança <see cref="NotSupportedException"/> quando a janela está protegida
    /// (DRM / anti-cheat / fullscreen exclusivo) — o chamador traduz isso em
    /// <c>capture.error</c> com uma mensagem clara em vez de silenciosamente
    /// entregar uma tela preta.
    /// </summary>
    Task StartAsync(long windowHandle, CancellationToken cancellationToken);

    Task StopAsync();
}

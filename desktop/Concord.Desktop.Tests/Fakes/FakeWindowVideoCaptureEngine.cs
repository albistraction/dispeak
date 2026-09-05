using Concord.Desktop.Capture;

namespace Concord.Desktop.Tests.Fakes;

public sealed class FakeWindowVideoCaptureEngine : IWindowVideoCaptureEngine
{
    public long? StartedForWindowHandle { get; private set; }
    public CaptureTargetKind? StartedForKind { get; private set; }
    public bool StartThrowsUnsupported { get; set; }
    public bool Disposed { get; private set; }

    public event EventHandler<VideoFrameCaptured>? FrameCaptured;
    public event EventHandler<WindowCaptureStopReason>? StoppedUnexpectedly;
    public event EventHandler<string>? Diagnostic;

    public bool IsCapturing { get; private set; }

    public Task StartAsync(long handle, CaptureTargetKind kind, CaptureQualityOptions quality, CancellationToken cancellationToken)
    {
        if (StartThrowsUnsupported) throw new NotSupportedException("janela protegida (simulado)");
        StartedForWindowHandle = handle;
        StartedForKind = kind;
        IsCapturing = true;
        return Task.CompletedTask;
    }

    public Task StopAsync() { IsCapturing = false; return Task.CompletedTask; }

    public void SimulateStop(WindowCaptureStopReason reason) => StoppedUnexpectedly?.Invoke(this, reason);
    public void SimulateFrame(VideoFrameCaptured frame) => FrameCaptured?.Invoke(this, frame);
    public void SimulateDiagnostic(string message) => Diagnostic?.Invoke(this, message);

    public ValueTask DisposeAsync() { Disposed = true; return ValueTask.CompletedTask; }
}

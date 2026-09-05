namespace Concord.Desktop.Capture;

/// <summary>Uma janela candidata a captura, já filtrada para a sessão do usuário atual.</summary>
public sealed record CaptureTarget(
    int ProcessId,
    long WindowHandle,
    string ProcessName,
    string WindowTitle,
    byte[]? IconPng);

public enum CaptureLifecycleState
{
    Idle,
    Starting,
    Capturing,
    Stopping,
    Failed,
}

public sealed record CaptureStateSnapshot(CaptureLifecycleState State, int? ProcessId, double AudioLevel, string? Reason);

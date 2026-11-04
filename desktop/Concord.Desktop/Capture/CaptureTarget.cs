namespace Concord.Desktop.Capture;

public enum CaptureTargetKind
{
    /// <summary>Uma janela de um processo — tem áudio isolável via WASAPI.</summary>
    Window,
    /// <summary>Um monitor inteiro — só vídeo; não existe "processo dono" de uma tela inteira
    /// para isolar áudio via WASAPI, então essas capturas nunca têm faixa de áudio nativa.</summary>
    Screen,
}

/// <summary>Uma janela ou tela candidata a captura, já filtrada para a sessão do usuário atual.
/// Para <see cref="CaptureTargetKind.Screen"/>, <see cref="WindowHandle"/> guarda o HMONITOR
/// (não um HWND) e <see cref="ProcessId"/> é sempre 0.</summary>
public sealed record CaptureTarget(
    CaptureTargetKind Kind,
    int ProcessId,
    long WindowHandle,
    string ProcessName,
    string WindowTitle,
    byte[]? IconPng,
    byte[]? ThumbnailPng);

public enum CaptureLifecycleState
{
    Idle,
    Starting,
    Capturing,
    Stopping,
    Failed,
}

public sealed record CaptureStateSnapshot(CaptureLifecycleState State, int? ProcessId, double AudioLevel, string? Reason, bool AudioAvailable = false);

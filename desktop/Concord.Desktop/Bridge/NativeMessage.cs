using System.Text.Json.Serialization;

namespace Concord.Desktop.Bridge;

/// <summary>
/// Os únicos tipos de mensagem que atravessam a ponte nativa, nas duas
/// direções. O nome do enum vira o valor JSON exato (ex.: "capture.start")
/// via <see cref="NativeMessageTypeJsonConverter"/> — nunca deserialize por
/// índice numérico, sempre pela string.
/// </summary>
public enum NativeMessageType
{
    NativeReady,
    NativeCapabilities,
    CaptureListProcesses,
    CaptureStart,
    CaptureStop,
    CaptureState,
    CaptureError,
    UpdateAvailable,
    UpdateReady,
    /// <summary>Web → nativo: nome/foto do servidor ativo, para a barra de título customizada
    /// (ver docs/agent-index/desktop.md — extensão do protocolo original de 9 tipos).</summary>
    ShellServerContext,
    /// <summary>Web → nativo: se o usuário está numa chamada de voz. O app nativo só
    /// reinicia para instalar atualização quando sabe que não há chamada.</summary>
    ShellCallState,
    /// <summary>Web → nativo: estado dos controles de microfone e áudio (o mesmo da barra
    /// do app, dentro ou fora de chamada), para o menu da bandeja mostrar.</summary>
    ShellAudioState,
    /// <summary>Nativo → web: o menu da bandeja pediu para alternar o microfone
    /// (<c>toggleMic</c>) ou o áudio (<c>toggleOutput</c>). A página decide e responde
    /// com um <c>shell.audioState</c> novo.</summary>
    ShellAudioCommand,
    /// <summary>Nativo → web, ~1×/s durante a captura: quadros/s que o Windows entregou e
    /// que foram publicados. Separa fonte parada de captura que não dá conta.</summary>
    CaptureStats,
}

public static class NativeMessageTypeNames
{
    public static string ToWireName(NativeMessageType type) => type switch
    {
        NativeMessageType.NativeReady => "native.ready",
        NativeMessageType.NativeCapabilities => "native.capabilities",
        NativeMessageType.CaptureListProcesses => "capture.listProcesses",
        NativeMessageType.CaptureStart => "capture.start",
        NativeMessageType.CaptureStop => "capture.stop",
        NativeMessageType.CaptureState => "capture.state",
        NativeMessageType.CaptureError => "capture.error",
        NativeMessageType.UpdateAvailable => "update.available",
        NativeMessageType.UpdateReady => "update.ready",
        NativeMessageType.ShellServerContext => "shell.serverContext",
        NativeMessageType.ShellCallState => "shell.callState",
        NativeMessageType.ShellAudioState => "shell.audioState",
        NativeMessageType.ShellAudioCommand => "shell.audioCommand",
        NativeMessageType.CaptureStats => "capture.stats",
        _ => throw new ArgumentOutOfRangeException(nameof(type)),
    };

    public static bool TryParse(string wireName, out NativeMessageType type)
    {
        foreach (NativeMessageType candidate in Enum.GetValues<NativeMessageType>())
        {
            if (ToWireName(candidate) == wireName) { type = candidate; return true; }
        }
        type = default;
        return false;
    }

    /// <summary>Só estes tipos podem chegar de dentro do WebView2 — o resto é native → JS.</summary>
    public static readonly IReadOnlySet<NativeMessageType> InboundFromWeb = new HashSet<NativeMessageType>
    {
        NativeMessageType.NativeReady,
        NativeMessageType.CaptureListProcesses,
        NativeMessageType.CaptureStart,
        NativeMessageType.CaptureStop,
        NativeMessageType.ShellServerContext,
        NativeMessageType.ShellCallState,
        NativeMessageType.ShellAudioState,
    };
}

/// <summary>Envelope solto de toda mensagem, antes da validação de payload por tipo.</summary>
public sealed class NativeMessageEnvelope
{
    [JsonPropertyName("type")]
    public string Type { get; set; } = "";

    [JsonPropertyName("requestId")]
    public string? RequestId { get; set; }

    [JsonPropertyName("payload")]
    public System.Text.Json.JsonElement Payload { get; set; }
}

public sealed record CaptureStartRequest(string Kind, int ProcessId, long WindowHandle, int Quality, int Fps);

public sealed record CaptureSourceDto(string Kind, int ProcessId, long WindowHandle, string ProcessName, string WindowTitle, string? IconBase64, string? ThumbnailBase64);

public sealed record NativeCapabilitiesDto(
    string AppVersion,
    string OsBuild,
    bool ProcessLoopbackSupported,
    bool WindowCaptureSupported,
    bool DevToolsEnabled);

public sealed record CaptureStateDto(string State, int? ProcessId, double AudioLevel, string? Reason, bool AudioAvailable);

public sealed record CaptureErrorDto(string Code, string Message);

public sealed record UpdateAvailableDto(string Version, bool Mandatory);

public sealed record UpdateReadyDto(string Version);

public sealed record ShellServerContextRequest(string Name, string? AvatarUrl);

public sealed record ShellCallStateRequest(bool InCall);

/// <summary><c>Speaking</c>: estou falando na chamada (ícone da bandeja); opcional na mensagem — página antiga não manda.</summary>
public sealed record ShellAudioStateRequest(bool MicMuted, bool OutputMuted, bool Speaking = false);

public sealed record ShellAudioCommandDto(string Action);

public sealed record CaptureStatsDto(double SourceFps, double PublishedFps, bool SourceMinimized = false);

/// <summary>O que o menu da bandeja pode pedir à página.</summary>
public enum TrayAudioAction { ToggleMic, ToggleOutput }

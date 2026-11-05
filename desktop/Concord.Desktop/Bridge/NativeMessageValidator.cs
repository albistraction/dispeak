using System.Text;
using System.Text.Json;

namespace Concord.Desktop.Bridge;

public enum MessageRejectionReason
{
    TooLarge,
    NotJsonObject,
    UnknownType,
    NotInboundType,
    MissingField,
    InvalidField,
    RateLimited,
}

public sealed class MessageValidationResult
{
    public bool IsValid => Rejection is null;
    public MessageRejectionReason? Rejection { get; init; }
    public NativeMessageType Type { get; init; }
    public NativeMessageEnvelope? Envelope { get; init; }
    public CaptureStartRequest? CaptureStart { get; init; }
    public ShellServerContextRequest? ShellServerContext { get; init; }
    public ShellCallStateRequest? ShellCallState { get; init; }
    public ShellAudioStateRequest? ShellAudioState { get; init; }

    public static MessageValidationResult Ok(
        NativeMessageType type, NativeMessageEnvelope envelope,
        CaptureStartRequest? captureStart = null, ShellServerContextRequest? shellServerContext = null, ShellCallStateRequest? shellCallState = null,
        ShellAudioStateRequest? shellAudioState = null) =>
        new() { Type = type, Envelope = envelope, CaptureStart = captureStart, ShellServerContext = shellServerContext, ShellCallState = shellCallState, ShellAudioState = shellAudioState };

    public static MessageValidationResult Reject(MessageRejectionReason reason) => new() { Rejection = reason };
}

/// <summary>
/// Valida rigorosamente toda mensagem que chega de dentro do WebView2 antes de
/// ela alcançar qualquer código de captura. Tamanho, formato JSON, tipo
/// conhecido, direção (só tipos "inbound" podem vir da web) e os campos
/// obrigatórios de cada tipo — nessa ordem, falha rápido na primeira violação.
/// </summary>
public static class NativeMessageValidator
{
    /// <summary>8 KiB é generoso para qualquer payload de controle; áudio/vídeo
    /// nunca passam por aqui (vão pelo shared buffer), então não há motivo
    /// legítimo para uma mensagem maior — só ataque ou bug.</summary>
    public const int MaxMessageBytes = 8 * 1024;

    public static MessageValidationResult Validate(string rawJson)
    {
        if (Encoding.UTF8.GetByteCount(rawJson) > MaxMessageBytes)
            return MessageValidationResult.Reject(MessageRejectionReason.TooLarge);

        NativeMessageEnvelope? envelope;
        try
        {
            envelope = JsonSerializer.Deserialize<NativeMessageEnvelope>(rawJson);
        }
        catch (JsonException)
        {
            return MessageValidationResult.Reject(MessageRejectionReason.NotJsonObject);
        }
        if (envelope is null || string.IsNullOrWhiteSpace(envelope.Type))
            return MessageValidationResult.Reject(MessageRejectionReason.NotJsonObject);

        if (!NativeMessageTypeNames.TryParse(envelope.Type, out var type))
            return MessageValidationResult.Reject(MessageRejectionReason.UnknownType);

        if (!NativeMessageTypeNames.InboundFromWeb.Contains(type))
            return MessageValidationResult.Reject(MessageRejectionReason.NotInboundType);

        if (type == NativeMessageType.CaptureStart)
        {
            if (envelope.Payload.ValueKind != JsonValueKind.Object)
                return MessageValidationResult.Reject(MessageRejectionReason.MissingField);

            if (!envelope.Payload.TryGetProperty("kind", out var kindElement) ||
                kindElement.ValueKind != JsonValueKind.String ||
                kindElement.GetString() is not ("window" or "screen"))
                return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
            var kind = kindElement.GetString()!;

            if (!envelope.Payload.TryGetProperty("windowHandle", out var handleElement) ||
                handleElement.ValueKind != JsonValueKind.Number ||
                !handleElement.TryGetInt64(out var windowHandle) || windowHandle <= 0)
                return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);

            var processId = 0;
            if (kind == "window")
            {
                if (!envelope.Payload.TryGetProperty("processId", out var pidElement) ||
                    pidElement.ValueKind != JsonValueKind.Number ||
                    !pidElement.TryGetInt32(out processId) ||
                    processId <= 0)
                    return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
            }

            // Só os valores que o modal de fato oferece — qualquer outro
            // número é rejeitado, não "arredondado", pra nunca aceitar um
            // valor absurdo de uma página comprometida.
            var quality = 1080;
            if (envelope.Payload.TryGetProperty("quality", out var qualityElement))
            {
                if (qualityElement.ValueKind != JsonValueKind.Number || !qualityElement.TryGetInt32(out quality) ||
                    quality is not (480 or 720 or 1080))
                    return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
            }

            var fps = 30;
            if (envelope.Payload.TryGetProperty("fps", out var fpsElement))
            {
                if (fpsElement.ValueKind != JsonValueKind.Number || !fpsElement.TryGetInt32(out fps) ||
                    fps is not (15 or 30 or 60))
                    return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
            }

            return MessageValidationResult.Ok(type, envelope, new CaptureStartRequest(kind, processId, windowHandle, quality, fps));
        }

        if (type == NativeMessageType.ShellServerContext)
        {
            if (envelope.Payload.ValueKind != JsonValueKind.Object)
                return MessageValidationResult.Reject(MessageRejectionReason.MissingField);
            if (!envelope.Payload.TryGetProperty("name", out var nameElement) ||
                nameElement.ValueKind != JsonValueKind.String ||
                string.IsNullOrWhiteSpace(nameElement.GetString()) ||
                nameElement.GetString()!.Length > 200)
                return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);

            string? avatarUrl = null;
            if (envelope.Payload.TryGetProperty("avatarUrl", out var avatarElement) && avatarElement.ValueKind != JsonValueKind.Null)
            {
                if (avatarElement.ValueKind != JsonValueKind.String) return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
                var candidate = avatarElement.GetString();
                // Só http(s): isto vira a origem de um BitmapImage na barra de
                // título — uma página comprometida não pode usar isto para
                // fazer o app nativo ler um arquivo local (file://) ou algo pior.
                if (string.IsNullOrWhiteSpace(candidate) ||
                    !Uri.TryCreate(candidate, UriKind.Absolute, out var avatarUri) ||
                    avatarUri.Scheme is not ("http" or "https"))
                    return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
                avatarUrl = candidate;
            }

            return MessageValidationResult.Ok(type, envelope, shellServerContext: new ShellServerContextRequest(nameElement.GetString()!, avatarUrl));
        }

        if (type == NativeMessageType.ShellCallState)
        {
            if (envelope.Payload.ValueKind != JsonValueKind.Object)
                return MessageValidationResult.Reject(MessageRejectionReason.MissingField);
            if (!envelope.Payload.TryGetProperty("inCall", out var inCallElement) ||
                inCallElement.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
            return MessageValidationResult.Ok(type, envelope, shellCallState: new ShellCallStateRequest(inCallElement.GetBoolean()));
        }

        if (type == NativeMessageType.ShellAudioState)
        {
            if (envelope.Payload.ValueKind != JsonValueKind.Object)
                return MessageValidationResult.Reject(MessageRejectionReason.MissingField);
            if (!TryGetBoolean(envelope.Payload, "micMuted", out var micMuted) || !TryGetBoolean(envelope.Payload, "outputMuted", out var outputMuted))
                return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
            // "speaking" é opcional (página anterior ao ícone com atividade), mas, se vier, só booleano.
            var speaking = false;
            if (envelope.Payload.TryGetProperty("speaking", out _) && !TryGetBoolean(envelope.Payload, "speaking", out speaking))
                return MessageValidationResult.Reject(MessageRejectionReason.InvalidField);
            return MessageValidationResult.Ok(type, envelope, shellAudioState: new ShellAudioStateRequest(micMuted, outputMuted, speaking));
        }

        return MessageValidationResult.Ok(type, envelope);
    }

    private static bool TryGetBoolean(JsonElement payload, string name, out bool value)
    {
        value = false;
        if (!payload.TryGetProperty(name, out var element) || element.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return false;
        value = element.GetBoolean();
        return true;
    }
}

/// <summary>
/// Token bucket simples por tipo de mensagem. Uma página comprometida que
/// tente inundar a ponte (ex.: chamar <c>capture.start</c> em loop) é limitada
/// aqui antes de custar qualquer trabalho de enumeração de processo ou COM.
/// </summary>
public sealed class NativeMessageRateLimiter
{
    private readonly int _capacity;
    private readonly TimeSpan _refillWindow;
    private readonly Dictionary<NativeMessageType, (int Tokens, DateTimeOffset WindowStart)> _buckets = new();
    private readonly object _lock = new();
    private readonly Func<DateTimeOffset> _now;

    public NativeMessageRateLimiter(int capacityPerWindow = 20, TimeSpan? window = null, Func<DateTimeOffset>? clock = null)
    {
        _capacity = capacityPerWindow;
        _refillWindow = window ?? TimeSpan.FromSeconds(1);
        _now = clock ?? (() => DateTimeOffset.UtcNow);
    }

    public bool TryConsume(NativeMessageType type)
    {
        lock (_lock)
        {
            var now = _now();
            if (!_buckets.TryGetValue(type, out var bucket) || now - bucket.WindowStart >= _refillWindow)
                bucket = (_capacity, now);

            if (bucket.Tokens <= 0)
            {
                _buckets[type] = bucket;
                return false;
            }

            _buckets[type] = (bucket.Tokens - 1, bucket.WindowStart);
            return true;
        }
    }
}

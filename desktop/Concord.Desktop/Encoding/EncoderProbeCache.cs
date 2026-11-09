using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Concord.Desktop.Encoding;

/// <summary>Adaptador de vídeo como a sonda o enxerga. O LUID identifica o adaptador só
/// durante esta sessão do Windows (muda a cada boot); o que identifica o hardware e o
/// driver de forma estável é fabricante + dispositivo + subsistema + revisão + versão do
/// driver de modo usuário — é isso que chaveia o cache.</summary>
public sealed record AdapterIdentity(long Luid, uint VendorId, uint DeviceId, uint SubsystemId, uint Revision, string DriverVersion, string Description)
{
    public string CacheKey => EncoderProbeCache.KeyFor(this);
}

/// <summary>Resultado da sonda (<c>--probe-encoder</c>), o JSON que o processo filho
/// imprime e que fica em cache.</summary>
public sealed record EncoderProbeResult
{
    public bool Ok { get; init; }
    public string? MftName { get; init; }
    /// <summary>MFT_ENUM_HARDWARE_VENDOR_ID_Attribute (ex. <c>VEN_10DE</c>) ou, sem ele, o fabricante do adaptador.</summary>
    public string? Vendor { get; init; }
    public long AdapterLuid { get; init; }
    public string? AdapterDescription { get; init; }
    public string? DriverVersion { get; init; }
    /// <summary>Perfis em que o encoder ativou, codificou e entregou SPS com o perfil pedido.</summary>
    public IReadOnlyList<string> Profiles { get; init; } = [];
    public int FramesEncoded { get; init; }
    public string? Error { get; init; }
    public int ProbeVersion { get; init; } = EncoderProbeCache.ProbeVersion;
    public DateTimeOffset ProbedAt { get; init; }
}

/// <summary>
/// Cache do resultado da sonda em disco, sem COM (testado em <c>EncoderProbeCacheTests</c>).
/// Um driver que derruba o processo filho fica registrado como falha até a próxima versão
/// do driver — o app não volta a arriscar a cada abertura. Arquivo corrompido ou de
/// formato antigo vale como vazio.
/// </summary>
public static class EncoderProbeCache
{
    /// <summary>Sobe quando a sonda passa a testar algo diferente: força sondar de novo.</summary>
    public const int ProbeVersion = 1;

    public static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false,
    };

    public static string KeyFor(AdapterIdentity adapter) =>
        $"{adapter.VendorId:X4}:{adapter.DeviceId:X4}:{adapter.SubsystemId:X8}:{adapter.Revision:X2}:{adapter.DriverVersion}";

    /// <summary>Versão do driver de modo usuário (<c>IDXGIAdapter::CheckInterfaceSupport</c>),
    /// quatro campos de 16 bits — o mesmo número que o Gerenciador de Dispositivos mostra.</summary>
    public static string FormatDriverVersion(long userModeDriverVersion)
    {
        var value = (ulong)userModeDriverVersion;
        return $"{value >> 48}.{(value >> 32) & 0xFFFF}.{(value >> 16) & 0xFFFF}.{value & 0xFFFF}";
    }

    public static string Serialize(EncoderProbeResult result) => JsonSerializer.Serialize(result, Json);

    public static EncoderProbeResult? Deserialize(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonSerializer.Deserialize<EncoderProbeResult>(json, Json); }
        catch (JsonException) { return null; }
    }

    public static Dictionary<string, EncoderProbeResult> Load(string path)
    {
        try
        {
            if (!File.Exists(path)) return new();
            return JsonSerializer.Deserialize<Dictionary<string, EncoderProbeResult>>(File.ReadAllText(path), Json) ?? new();
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException) { return new(); }
    }

    /// <summary>Resultado válido para este adaptador e esta versão da sonda, ou null.</summary>
    public static EncoderProbeResult? TryGet(IReadOnlyDictionary<string, EncoderProbeResult> entries, AdapterIdentity adapter) =>
        entries.TryGetValue(KeyFor(adapter), out var result) && result.ProbeVersion == ProbeVersion ? result : null;

    public static void Store(string path, AdapterIdentity adapter, EncoderProbeResult result)
    {
        var entries = Load(path);
        entries[KeyFor(adapter)] = result;
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        // Grava num temporário e troca: duas instâncias (ou um processo morto no meio) nunca deixam meio JSON.
        var temp = path + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(entries, Json));
        File.Move(temp, path, overwrite: true);
    }
}

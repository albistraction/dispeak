namespace Concord.Desktop.Encoding;

/// <summary>Perfis H.264 que o WebRTC negocia. O nome em texto (<see cref="H264Profiles.Name"/>)
/// é o que vai no JSON da sonda.</summary>
public enum H264Profile
{
    ConstrainedBaseline,
    Main,
    High,
}

public static class H264Profiles
{
    // eAVEncH264VProfile de codecapi.h (o mesmo número vai em MF_MT_MPEG2_PROFILE).
    public const uint MfBase = 66;
    public const uint MfMain = 77;
    public const uint MfHigh = 100;
    public const uint MfConstrainedBase = 256;

    public static readonly IReadOnlyList<H264Profile> All = [H264Profile.ConstrainedBaseline, H264Profile.Main, H264Profile.High];

    public static string Name(H264Profile profile) => profile switch
    {
        H264Profile.ConstrainedBaseline => "constrained-baseline",
        H264Profile.Main => "main",
        H264Profile.High => "high",
        _ => throw new ArgumentOutOfRangeException(nameof(profile)),
    };

    public static H264Profile? Parse(string? name) => name switch
    {
        "constrained-baseline" => H264Profile.ConstrainedBaseline,
        "main" => H264Profile.Main,
        "high" => H264Profile.High,
        _ => null,
    };

    /// <summary>Valores de <c>MF_MT_MPEG2_PROFILE</c> a tentar, em ordem. O constrained
    /// baseline tem valor próprio (256) desde o Windows 8, mas há MFT de fabricante que só
    /// aceita o baseline (66) — e o baseline de um encoder de hardware sai sem as
    /// ferramentas que o "constrained" proíbe (FMO, ASO, fatias redundantes). A sonda
    /// confere na SPS (constraint_set1) o que o driver de fato entregou.</summary>
    public static IReadOnlyList<uint> MfProfileCandidates(H264Profile profile) => profile switch
    {
        H264Profile.ConstrainedBaseline => [MfConstrainedBase, MfBase],
        H264Profile.Main => [MfMain],
        H264Profile.High => [MfHigh],
        _ => throw new ArgumentOutOfRangeException(nameof(profile)),
    };

    /// <summary><c>profile_idc</c> esperado na SPS para o perfil pedido.</summary>
    public static int SpsProfileIdc(H264Profile profile) => profile switch
    {
        H264Profile.ConstrainedBaseline => 66,
        H264Profile.Main => 77,
        H264Profile.High => 100,
        _ => throw new ArgumentOutOfRangeException(nameof(profile)),
    };

    /// <summary>A SPS lida bate com o perfil pedido? Constrained baseline exige
    /// constraint_set1 (0x40), que é o que o <c>profile-level-id 42e0xx</c> do SDP promete.</summary>
    public static bool SpsMatches(H264Profile profile, int profileIdc, int constraintFlags) =>
        profileIdc == SpsProfileIdc(profile) && (profile != H264Profile.ConstrainedBaseline || (constraintFlags & 0x40) != 0);
}

/// <summary>
/// Configuração de um <see cref="HardwareH264Encoder"/>. Toda conta derivada (nível,
/// buffer do HRD, GOP) é pura e testada em <c>H264EncoderSettingsTests</c>. Nada aqui
/// "corrige" desempenho baixando resolução, fps ou bitrate: o que entra é o que a captura
/// e a página pediram.
/// </summary>
public sealed record H264EncoderSettings(int Width, int Height, int Fps, uint BitrateBps, H264Profile Profile)
{
    public static readonly uint DefaultBitrateBps = 6_000_000;

    /// <summary>GOP pedido ao MFT: 0 = sem IDR periódico (só o primeiro e os pedidos por
    /// <see cref="HardwareH264Encoder.RequestKeyframe"/>), que é o que o WebRTC quer — a
    /// recuperação de perda é por pedido de quadro-chave. MFT que recusa 0 recebe
    /// <see cref="FallbackGopFrames"/>.</summary>
    public const uint InfiniteGop = 0;

    /// <summary>Usado só se o driver recusar GOP infinito: um IDR a cada ~5 min a 60 fps.</summary>
    public const uint FallbackGopFrames = 60 * 60 * 5;

    public int ClampedFps => Math.Clamp(Fps, 1, 240);

    public uint Level => H264Levels.Minimum(Width, Height, ClampedFps, BitrateBps, Profile);

    public uint VbvBufferBytes => VbvBufferBytesFor(BitrateBps, ClampedFps);

    public long FrameDurationHns => 10_000_000L / ClampedFps;

    public void Validate()
    {
        if (Width < 16 || Height < 16 || Width > 4096 || Height > 4096) throw new ArgumentException($"Tamanho fora do que o H.264 de hardware aceita: {Width}x{Height}.");
        if ((Width & 1) != 0 || (Height & 1) != 0) throw new ArgumentException("NV12 exige largura e altura pares.");
        if (BitrateBps < 50_000) throw new ArgumentException("Bitrate abaixo de 50 kbps.");
    }

    /// <summary>
    /// Buffer do HRD em <b>bytes</b> (<c>CODECAPI_AVEncCommonBufferSize</c> é em bytes no
    /// H.264, em bits no MPEG-2): um quadro de bits no bitrate alvo. Curto de propósito — é
    /// o que segura cada quadro perto do tamanho médio e evita a rajada que enche a fila do
    /// RTP e vira atraso. Piso de 4 KiB para fps alto com bitrate baixo não estrangular
    /// nem o cabeçalho de um IDR pequeno.
    /// </summary>
    public static uint VbvBufferBytesFor(uint bitrateBps, int fps)
    {
        var perFrameBytes = (ulong)bitrateBps / 8UL / (ulong)Math.Clamp(fps, 1, 240);
        return (uint)Math.Clamp(perFrameBytes, 4096UL, uint.MaxValue);
    }
}

/// <summary>Escolha do nível H.264 (tabela A-1): o menor que comporta o tamanho de
/// quadro, a taxa de macroblocos e o bitrate. Nível baixo demais faz decodificador de quem
/// assiste recusar o fluxo; alto demais só reserva memória à toa.</summary>
public static class H264Levels
{
    // (eAVEncH264VLevel, MaxMBPS, MaxFS, MaxBR em kbps no baseline/main)
    private static readonly (uint Level, long MaxMbps, long MaxFs, long MaxKbps)[] Table =
    [
        (30, 40_500, 1_620, 10_000),
        (31, 108_000, 3_600, 14_000),
        (32, 216_000, 5_120, 20_000),
        (40, 245_760, 8_192, 20_000),
        (41, 245_760, 8_192, 50_000),
        (42, 522_240, 8_704, 50_000),
        (50, 589_824, 22_080, 135_000),
        (51, 983_040, 36_864, 240_000),
        (52, 2_073_600, 36_864, 240_000),
    ];

    public static uint Minimum(int width, int height, int fps, uint bitrateBps, H264Profile profile)
    {
        var frameMbs = (long)((width + 15) / 16) * ((height + 15) / 16);
        var mbps = frameMbs * Math.Max(1, fps);
        // High tem 1,25× o MaxBR da tabela (cpbBrNalFactor 1500 vs 1200).
        var factor = profile == H264Profile.High ? 1.25 : 1.0;
        var kbps = bitrateBps / 1000.0;
        foreach (var (level, maxMbps, maxFs, maxKbps) in Table)
            if (frameMbs <= maxFs && mbps <= maxMbps && kbps <= maxKbps * factor) return level;
        return Table[^1].Level;
    }
}

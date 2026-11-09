namespace Concord.Desktop.Encoding;

/// <summary>Tipos de NAL do H.264 que importam para a transmissão (ITU-T H.264, tabela 7-1).</summary>
public enum H264NalType
{
    NonIdrSlice = 1,
    IdrSlice = 5,
    Sei = 6,
    Sps = 7,
    Pps = 8,
    AccessUnitDelimiter = 9,
}

/// <summary>Uma NAL dentro de uma unidade de acesso Annex B: <see cref="Offset"/> e
/// <see cref="Length"/> cobrem só o conteúdo (cabeçalho da NAL incluído, código de
/// início excluído).</summary>
public readonly record struct H264Nal(int Offset, int Length, int Type);

/// <summary>Uma unidade de acesso (um quadro) em Annex B saída do encoder nativo, com os
/// metadados que a ponte de bitstream da F1 (ADR 0005) vai carregar: número de sequência,
/// horário de captura em µs (o mesmo relógio do quadro capturado), se é IDR e o tamanho.</summary>
public sealed record EncodedAccessUnit(long Sequence, long CaptureTimestampMicros, bool IsIdr, int Width, int Height, byte[] Data);

/// <summary>
/// Leitura de bitstream H.264 em Annex B (NALs separadas por <c>00 00 01</c> ou
/// <c>00 00 00 01</c>), sem nenhuma dependência de COM — testável direto
/// (<c>H264AnnexBTests</c>). É o formato que o MFT de H.264 entrega e o que o
/// WebRTC espera dentro de um quadro codificado.
/// </summary>
public static class H264AnnexB
{
    private static readonly byte[] StartCode = [0, 0, 0, 1];

    /// <summary>Lista as NALs de <paramref name="data"/>. Bytes antes do primeiro código
    /// de início são ignorados; zeros no fim de uma NAL (trailing_zero_8bits ou o
    /// primeiro zero de um código de 4 bytes) não entram no comprimento.</summary>
    public static IReadOnlyList<H264Nal> ParseNals(ReadOnlySpan<byte> data)
    {
        var nals = new List<H264Nal>();
        var start = -1;
        var i = 0;
        while (i + 2 < data.Length)
        {
            if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1)
            {
                if (start >= 0) AddNal(nals, data, start, i);
                i += 3;
                start = i;
                continue;
            }
            i++;
        }
        if (start >= 0) AddNal(nals, data, start, data.Length);
        return nals;
    }

    private static void AddNal(List<H264Nal> nals, ReadOnlySpan<byte> data, int start, int end)
    {
        while (end > start && data[end - 1] == 0) end--;
        if (end > start) nals.Add(new H264Nal(start, end - start, data[start] & 0x1F));
    }

    public static bool ContainsNalType(ReadOnlySpan<byte> data, H264NalType type)
    {
        foreach (var nal in ParseNals(data)) if (nal.Type == (int)type) return true;
        return false;
    }

    /// <summary>Quadro decodificável sozinho: tem fatia IDR.</summary>
    public static bool IsIdr(ReadOnlySpan<byte> data) => ContainsNalType(data, H264NalType.IdrSlice);

    public static bool HasParameterSets(ReadOnlySpan<byte> data) =>
        ContainsNalType(data, H264NalType.Sps) && ContainsNalType(data, H264NalType.Pps);

    /// <summary><c>profile_idc</c> da primeira SPS (66 baseline, 77 main, 100 high) e as
    /// flags de restrição (o byte seguinte: constraint_set1 = 0x40 marca o constrained
    /// baseline), ou null sem SPS. Serve para a sonda conferir que o driver honrou o perfil.</summary>
    public static (int ProfileIdc, int ConstraintFlags, int LevelIdc)? ReadSpsProfile(ReadOnlySpan<byte> data)
    {
        foreach (var nal in ParseNals(data))
        {
            if (nal.Type != (int)H264NalType.Sps || nal.Length < 4) continue;
            return (data[nal.Offset + 1], data[nal.Offset + 2], data[nal.Offset + 3]);
        }
        return null;
    }

    /// <summary>
    /// Garante SPS e PPS na frente de um IDR. O MFT normalmente repete os conjuntos de
    /// parâmetros em todo IDR, mas não é obrigatório: alguns só os põem no tipo de saída
    /// (<c>MF_MT_MPEG_SEQUENCE_HEADER</c>). Sem eles, quem entra na transmissão num IDR
    /// pedido não consegue decodificar. Quadro que não é IDR, ou que já tem os dois,
    /// volta igual.
    /// </summary>
    public static byte[] EnsureParameterSets(byte[] accessUnit, ReadOnlySpan<byte> sequenceHeader)
    {
        if (sequenceHeader.IsEmpty || !IsIdr(accessUnit) || HasParameterSets(accessUnit)) return accessUnit;
        var header = ToAnnexB(sequenceHeader);
        var result = new byte[header.Length + accessUnit.Length];
        header.CopyTo(result, 0);
        accessUnit.CopyTo(result, header.Length);
        return result;
    }

    /// <summary>O cabeçalho de sequência do Media Foundation já vem em Annex B na prática;
    /// se vier uma NAL crua (sem código de início), ganha um.</summary>
    private static byte[] ToAnnexB(ReadOnlySpan<byte> header)
    {
        if (ParseNals(header).Count > 0) return header.ToArray();
        var result = new byte[StartCode.Length + header.Length];
        StartCode.CopyTo(result, 0);
        header.CopyTo(result.AsSpan(StartCode.Length));
        return result;
    }
}

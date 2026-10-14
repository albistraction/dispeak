using System.Numerics;

namespace Circulo.Api;

/// DSP puro do aprimoramento de voz no servidor (perfil "Forte" — ver
/// .claude/docs/arquitetura.md#aprimoramento-de-voz-no-backend-perfil-forte):
/// STFT/ISTFT, mapeamento ERB e deep filtering do DeepFilterNet3. Tudo aqui é
/// estático, sem `InferenceSession` e sem estado de CONEXÃO — testável sem
/// carregar nenhum `.onnx` (ver tests/backend/VoiceEnhanceTests.cs). O único
/// estado estático é a janela/matrizes ERB carregadas uma vez no startup do
/// processo a partir de deepfilter-auxiliary.bin — são dados constantes do
/// checkpoint original, não parâmetros de uma sessão.
///
/// O histórico entre frames (cauda de overlap do STFT, frames anteriores para
/// o deep filter, estado de normalização EMA) é responsabilidade de quem
/// chama (VoiceEnhanceOnnx.DeepFilterNet3Processor, um objeto por CONEXÃO) —
/// este arquivo só expõe funções puras que recebem e devolvem buffers
/// explícitos, nunca guardam nada entre chamadas.
public static class VoiceEnhanceDsp
{
    public const int SampleRate = 48000;
    public const int FftSize = 960;   // deepfilter-config.json: fft_size (não é potência de 2)
    public const int HopSize = 480;   // deepfilter-config.json: hop_size (10ms, overlap de 50%)
    public const int FreqBins = 481;  // deepfilter-config.json: fft_bins (FftSize/2 + 1)
    public const int ErbBands = 32;   // deepfilter-config.json: erb_bands
    public const int DfBins = 96;     // deepfilter-config.json: df_bins — só os primeiros 96 bins recebem deep filtering
    public const int DfOrder = 5;     // deepfilter-config.json: df_order — taps do filtro FIR complexo

    // Framing do transporte WebSocket (ver VoiceEnhance.cs): 1 mensagem = 1
    // frame de 20ms = 2 hops de 10ms do DF3. PCM16LE mono 48kHz.
    public const int FrameSamples = HopSize * 2;              // 960 amostras = 20ms
    public const int FrameHeaderBytes = 8;                    // uint32 sequence + uint32 timestampMs, little-endian
    public const int FramePcmBytes = FrameSamples * 2;         // PCM16LE = 2 bytes/amostra = 1920 bytes
    public const int FrameTotalBytes = FrameHeaderBytes + FramePcmBytes;

    /// Janela de análise/síntese (tipo Vorbis), 960 amostras, carregada direto
    /// do arquivo — não re-derivada pela fórmula Vorbis à mão (ver nota em
    /// deepfilter-auxiliary.bin no briefing: valores exatos do checkpoint).
    public static readonly float[] AnalysisWindow;

    /// Layout real confirmado por inspeção direta dos bytes do arquivo (NÃO é
    /// o layout [banda][bin] que a descrição textual do formato sugeria à
    /// primeira vista — a FORMA conceitual das matrizes é a do briefing,
    /// 32x481 pra frente e 32x481 pra inversa, mas a ORDEM DE MEMÓRIA de cada
    /// bloco, verificada empiricamente via soma por linha/coluna, é a
    /// descrita abaixo; confira de novo se o arquivo `.bin` for regenerado).
    ///
    /// [bin * ErbBands + banda] — peso para somar energia linear de um bin no
    /// total de uma banda ERB; para uma banda FIXA, a soma sobre todos os 481
    /// bins (coluna) é ~1.0 (média ponderada de energia, confirmado por
    /// inspeção: cada coluna soma exatamente 1.0 nos arquivos reais).
    public static readonly float[] ErbForwardMatrix;

    /// [banda * FreqBins + bin] — expande um ganho por banda ERB de volta
    /// para um ganho por bin linear; para um bin FIXO, ao longo das 32
    /// bandas, exatamente uma tem peso 1.0 (atribuição rígida de bin para
    /// banda, confirmado por inspeção).
    public static readonly float[] ErbInverseMatrix;

    static VoiceEnhanceDsp()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "VoiceEnhanceModels", "deepfilter-auxiliary.bin");
        var bytes = File.ReadAllBytes(path);
        var floats = new float[bytes.Length / sizeof(float)];
        Buffer.BlockCopy(bytes, 0, floats, 0, bytes.Length);

        var forwardLength = ErbBands * FreqBins;
        var inverseLength = FreqBins * ErbBands;
        ErbForwardMatrix = floats[..forwardLength];
        ErbInverseMatrix = floats[forwardLength..(forwardLength + inverseLength)];
        AnalysisWindow = floats[(forwardLength + inverseLength)..];
    }

    /// PCM16LE (little-endian) -> float em [-1, 1). `samples.Length` precisa
    /// ser `pcm.Length / 2`.
    public static void DecodePcm16(ReadOnlySpan<byte> pcm, Span<float> samples)
    {
        for (var i = 0; i < samples.Length; i++)
        {
            var raw = (short)(pcm[i * 2] | (pcm[i * 2 + 1] << 8));
            samples[i] = raw / 32768f;
        }
    }

    /// Inverso de DecodePcm16 — satura em [-1, 1) antes de converter, porque o
    /// pós-processamento (ganho ERB + deep filter) pode ultrapassar a faixa.
    public static void EncodePcm16(ReadOnlySpan<float> samples, Span<byte> pcm)
    {
        for (var i = 0; i < samples.Length; i++)
        {
            var clamped = Math.Clamp(samples[i], -1f, 0.999969f);
            var raw = (short)(clamped * 32768f);
            pcm[i * 2] = (byte)(raw & 0xFF);
            pcm[i * 2 + 1] = (byte)((raw >> 8) & 0xFF);
        }
    }

    /// STFT de análise de UM frame de 960 amostras já montado pelo chamador
    /// (overlap de 50% — o chamador concatena os 480 amostras do hop anterior
    /// com as 480 do hop atual). Aplica a janela e devolve os 481 bins
    /// complexos não-redundantes do FFT real de 960 pontos.
    ///
    /// Implementação via VoiceEnhanceFft (Bluestein com setup precomputado
    /// estaticamente), não MathNet.Numerics — ver comentário no cabeçalho de
    /// VoiceEnhanceFft.cs pro porquê: MathNet não cacheia o setup do
    /// Bluestein entre chamadas, e intercalado com a inferência ONNX real
    /// isso media ~7ms/chamada (quase todo o orçamento de 10ms de um hop).
    /// Os buffers `double[]` abaixo são alocados por CHAMADA (não estáticos,
    /// não compartilhados) — seguro para conexões concorrentes, cada uma
    /// com sua própria pilha de chamadas.
    public static Complex[] Analyze(ReadOnlySpan<float> frame960)
    {
        if (frame960.Length != FftSize) throw new ArgumentException($"Frame de análise precisa ter {FftSize} amostras.", nameof(frame960));
        Span<double> windowed = stackalloc double[FftSize];
        for (var i = 0; i < FftSize; i++) windowed[i] = frame960[i] * AnalysisWindow[i];
        Span<double> outRe = stackalloc double[FftSize];
        Span<double> outIm = stackalloc double[FftSize];
        var scratchRe = new double[2048];
        var scratchIm = new double[2048];
        VoiceEnhanceFft.Forward(windowed, outRe, outIm, scratchRe, scratchIm);
        var buffer = new Complex[FreqBins];
        for (var i = 0; i < FreqBins; i++) buffer[i] = new Complex(outRe[i], outIm[i]);
        return buffer;
    }

    /// Inverso de Analyze: reconstrói os 960 pontos complexos (simetria
    /// hermitiana do FFT real) a partir dos 481 bins, aplica a IFFT e a
    /// janela de síntese. Devolve 960 amostras de tempo — o overlap-add final
    /// (somar com a cauda do frame anterior, deslocada de 480 amostras) é do
    /// chamador, que já guarda esse estado por conexão.
    public static float[] Synthesize(ReadOnlySpan<Complex> spectrum481)
    {
        if (spectrum481.Length != FreqBins) throw new ArgumentException($"Espectro de síntese precisa ter {FreqBins} bins.", nameof(spectrum481));
        Span<double> fullRe = stackalloc double[FftSize];
        Span<double> fullIm = stackalloc double[FftSize];
        for (var i = 0; i < FreqBins; i++) { fullRe[i] = spectrum481[i].Real; fullIm[i] = spectrum481[i].Imaginary; }
        for (var i = FreqBins; i < FftSize; i++) { fullRe[i] = spectrum481[FftSize - i].Real; fullIm[i] = -spectrum481[FftSize - i].Imaginary; }
        Span<double> timeDomain = stackalloc double[FftSize];
        var scratchRe = new double[2048];
        var scratchIm = new double[2048];
        VoiceEnhanceFft.Inverse(fullRe, fullIm, timeDomain, scratchRe, scratchIm);
        var output = new float[FftSize];
        for (var i = 0; i < FftSize; i++) output[i] = (float)(timeDomain[i] * AnalysisWindow[i]);
        return output;
    }

    /// Energia ERB em dB (sem normalização) para os 32 bandas, a partir do
    /// espectro complexo de 481 bins de um frame.
    public static float[] ComputeErbEnergyDb(ReadOnlySpan<Complex> spectrum481)
    {
        var erb = new float[ErbBands];
        for (var band = 0; band < ErbBands; band++)
        {
            double sum = 0;
            // ErbForwardMatrix é [bin * ErbBands + banda] (ver layout real no
            // cabeçalho do arquivo) — para uma banda fixa, percorre os bins
            // com esse stride.
            for (var bin = 0; bin < FreqBins; bin++)
            {
                var weight = ErbForwardMatrix[bin * ErbBands + band];
                if (weight == 0) continue;
                var magnitude = spectrum481[bin].Magnitude;
                sum += weight * magnitude * magnitude;
            }
            // Piso de -100dB pra nunca passar log(0) em silêncio digital.
            erb[band] = (float)(10.0 * Math.Log10(Math.Max(sum, 1e-10)));
        }
        return erb;
    }

    /// Normalização por média móvel exponencial (EMA), aplicada in-place sobre
    /// `values` (energia em dB de feat_erb ou parte real/imag de feat_spec).
    /// `emaState` é mantido pelo chamador entre frames (uma EMA por canal de
    /// feature — ver DeepFilterNet3Processor).
    ///
    /// RECONSTRUÇÃO A PARTIR DE PARÂMETROS PÚBLICOS, NÃO BIT-EXATA: o
    /// DeepFilterNet3 documenta `normalization_alpha=0.99`/`norm_tau=1.0` para
    /// uma normalização "subtrai a média móvel exponencial do nível de
    /// energia antes de entrar no modelo", mas o checkpoint PyTorch original
    /// não foi usado para verificar esta fórmula bit a bit — é uma lacuna
    /// conhecida a validar num passo de verificação futuro (smoke test
    /// arquivo->arquivo comparando com a implementação de referência), não
    /// uma garantia de equivalência exata.
    public static void NormalizeInPlace(Span<float> values, float[] emaState, float alpha)
    {
        for (var i = 0; i < values.Length; i++)
        {
            emaState[i] = alpha * emaState[i] + (1f - alpha) * values[i];
            values[i] -= emaState[i];
        }
    }

    /// Expande um ganho por banda ERB (saída `erb_mask` do ONNX, já com
    /// sigmoid/clamp aplicado pelo próprio grafo) para um ganho por bin linear
    /// dos 481 bins, usando a matriz inversa (atribuição rígida bin->banda).
    public static float[] ExpandErbGainToBins(ReadOnlySpan<float> erbGainPerBand)
    {
        if (erbGainPerBand.Length != ErbBands) throw new ArgumentException($"Ganho ERB precisa ter {ErbBands} bandas.", nameof(erbGainPerBand));
        var gains = new float[FreqBins];
        for (var bin = 0; bin < FreqBins; bin++)
        {
            double gain = 0;
            // ErbInverseMatrix é [banda * FreqBins + bin] (ver layout real no
            // cabeçalho do arquivo) — para um bin fixo, percorre as bandas
            // com esse stride.
            for (var band = 0; band < ErbBands; band++)
            {
                var weight = ErbInverseMatrix[band * FreqBins + bin];
                if (weight == 0) continue;
                gain += weight * erbGainPerBand[band];
            }
            gains[bin] = (float)gain;
        }
        return gains;
    }

    /// Aplica o ganho ERB (já expandido para 481 bins) como multiplicador real
    /// sobre o espectro complexo, in-place.
    public static void ApplyErbGain(Span<Complex> spectrum481, ReadOnlySpan<float> gainPerBin)
    {
        for (var bin = 0; bin < spectrum481.Length; bin++) spectrum481[bin] *= gainPerBin[bin];
    }

    /// "Deep filtering": substitui, nos primeiros `DfBins` bins, o espectro
    /// (já com o ganho ERB aplicado) por uma combinação linear complexa dos
    /// últimos `DfOrder` frames — não é um ganho, é um FIR complexo causal
    /// (descrição pública do algoritmo "deep filtering" do DeepFilterNet:
    /// cada bin filtrado é `Σ coefs[tap][bin] * historico[tap][bin]`, com
    /// `historico[0]` sendo o frame MAIS RECENTE e `historico[DfOrder-1]` o
    /// mais antigo — direção causal pra trás no tempo).
    ///
    /// `history` precisa ter exatamente `DfOrder` elementos, cada um com
    /// `DfBins` bins (o chamador mantém esse ring buffer entre frames).
    /// `coefficients` vem direto da saída `df_coefs` do ONNX, já reorganizada
    /// pelo chamador em `Complex[DfOrder][DfBins]`.
    public static void ApplyDeepFilter(Span<Complex> spectrum481, Complex[][] history, Complex[][] coefficients)
    {
        if (history.Length != DfOrder || coefficients.Length != DfOrder)
            throw new ArgumentException($"Deep filter precisa de exatamente {DfOrder} frames de histórico/coeficientes.");
        for (var bin = 0; bin < DfBins; bin++)
        {
            var acc = Complex.Zero;
            for (var tap = 0; tap < DfOrder; tap++) acc += coefficients[tap][bin] * history[tap][bin];
            spectrum481[bin] = acc;
        }
    }
}

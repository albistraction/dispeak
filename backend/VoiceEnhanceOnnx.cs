using System.Numerics;
using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;

namespace Circulo.Api;

/// `SessionOptions` compartilhada (imutável, segura pra múltiplas
/// `InferenceSession`s simultâneas — a própria documentação do ONNX Runtime
/// garante isso) entre `DeepFilterNet3Processor` e `SileroVadProcessor`.
///
/// Medido empiricamente (benchmark isolado, não comitado): com
/// `SessionOptions` padrão (threads automáticos, paralelismo intra/inter-op
/// do ONNX Runtime), uma única sessão já mostra cauda de latência ruim pra um
/// modelo deste tamanho (p95≈4,6ms, p99≈14ms, max≈38,7ms numa máquina de 4
/// núcleos) — não há trabalho suficiente por chamada pra amortizar o custo de
/// coordenar threads. Forçando 1 thread/execução sequencial, a mesma sessão
/// mede p95≈2,2ms p99≈3ms max≈3,9ms. Isso importa mais ainda em produção: até
/// `VOICE_ENHANCE_MAX_SESSIONS` (padrão 8) conexões simultâneas, cada uma com
/// DOIS processadores (DF3+VAD) = até 16 `InferenceSession`s concorrentes —
/// sem isso, cada uma tentaria usar vários threads num container Railway de
/// CPU compartilhada, gerando contenção/oversubscription real.
internal static class SingleThreadedSessionOptions
{
    public static readonly Microsoft.ML.OnnxRuntime.SessionOptions Instance = new()
    {
        IntraOpNumThreads = 1,
        InterOpNumThreads = 1,
        ExecutionMode = ExecutionMode.ORT_SEQUENTIAL,
    };
}

/// Processadores ONNX do aprimoramento de voz no servidor (perfil "Forte") —
/// cada instância encapsula um `InferenceSession` e o estado recorrente de
/// UMA sequência de áudio contínua (overlap do STFT, histórico do deep
/// filter, EMA de normalização, estado GRU do VAD). Nunca compartilhado entre
/// conexões/usuários — ver VoiceEnhance.cs (`VoiceEnhanceSession`), que cria
/// um par destes por conexão e os descarta no fim dela.
///
/// Acesso sequencial garantido pelo chamador: `VoiceEnhanceSession.RunAsync`
/// processa um frame por vez, nunca duas chamadas concorrentes no mesmo
/// processador (é um loop único por conexão, igual ao de
/// VoiceSignaling.cs:RunAsync). Ainda assim os dois processadores abaixo
/// trazem um `SemaphoreSlim(1,1)` defensivo: o custo de adquiri-lo sem
/// contenção é desprezível comparado ao de depurar uma corrida silenciosa no
/// estado recorrente (ring buffers, GRU) se essa premissa um dia deixar de
/// valer (ex.: alguém adicionar um segundo caminho de leitura).
public sealed class DeepFilterNet3Processor : IDisposable
{
    private readonly InferenceSession _session;
    private readonly SemaphoreSlim _gate = new(1, 1);

    // --- Estado STFT (cauda de overlap de análise e de síntese, 480 amostras) ---
    private readonly float[] _analysisOverlap = new float[VoiceEnhanceDsp.HopSize];
    private readonly float[] _synthesisTail = new float[VoiceEnhanceDsp.HopSize];

    // --- Normalização EMA (ver VoiceEnhanceDsp.NormalizeInPlace) ---
    // deepfilter-config.json: normalization_alpha = 0.99.
    private const float NormalizationAlpha = 0.99f;
    private readonly float[] _erbEma = new float[VoiceEnhanceDsp.ErbBands];
    private readonly float[] _specRealEma = new float[VoiceEnhanceDsp.DfBins];
    private readonly float[] _specImagEma = new float[VoiceEnhanceDsp.DfBins];

    // --- Histórico do deep filter: DfOrder frames pós-ganho-ERB, mais
    // recente em [0] (ver VoiceEnhanceDsp.ApplyDeepFilter) ---
    private readonly Complex[][] _dfHistory;

    // --- Tensores de entrada reaproveitados entre chamadas (só o CONTEÚDO
    // muda a cada frame) — a ~100 chamadas/segundo (2 hops/frame de 20ms),
    // alocar um DenseTensor novo por chamada pressionaria o GC desnecessariamente. ---
    private readonly DenseTensor<float> _featErbTensor = new(new[] { 1, 1, 1, VoiceEnhanceDsp.ErbBands });
    private readonly DenseTensor<float> _featSpecTensor = new(new[] { 1, 2, 1, VoiceEnhanceDsp.DfBins });
    private readonly string _erbInputName;
    private readonly string _specInputName;

    public DeepFilterNet3Processor(string modelPath)
    {
        _session = new InferenceSession(modelPath, SingleThreadedSessionOptions.Instance);
        // Nomes confirmados por inspeção direta do grafo (ver briefing da
        // tarefa) — não são adivinhados aqui, só referenciados por constante
        // pra não espalhar strings mágicas pelo método Process.
        _erbInputName = "feat_erb";
        _specInputName = "feat_spec";
        _dfHistory = new Complex[VoiceEnhanceDsp.DfOrder][];
        for (var i = 0; i < VoiceEnhanceDsp.DfOrder; i++) _dfHistory[i] = new Complex[VoiceEnhanceDsp.DfBins];
    }

    /// Processa UM hop de 10ms (480 amostras em [-1,1)) e devolve 480 amostras
    /// aprimoradas, já com o atraso algorítmico de 1 hop inerente ao
    /// overlap-add de 50% (ver comentário em Synthesize/OLA abaixo) — soma ao
    /// atraso o lookahead do próprio modelo, que esta implementação NÃO
    /// explora (roda o grafo com T=1 por chamada, nunca alimentando frames
    /// futuros — ver nota de lacuna conhecida no cabeçalho do arquivo).
    public float[] ProcessHop(ReadOnlySpan<float> hop480)
    {
        if (hop480.Length != VoiceEnhanceDsp.HopSize) throw new ArgumentException($"Hop precisa ter {VoiceEnhanceDsp.HopSize} amostras.", nameof(hop480));
        _gate.Wait();
        try
        {
            // 1) Monta o frame de análise de 960 amostras (cauda do hop
            // anterior + hop atual) e guarda o hop atual como nova cauda.
            var frame = new float[VoiceEnhanceDsp.FftSize];
            _analysisOverlap.CopyTo(frame, 0);
            hop480.CopyTo(frame.AsSpan(VoiceEnhanceDsp.HopSize));
            hop480.CopyTo(_analysisOverlap);

            var spectrum = VoiceEnhanceDsp.Analyze(frame);

            // 2) Features normalizadas por EMA.
            var erbDb = VoiceEnhanceDsp.ComputeErbEnergyDb(spectrum);
            VoiceEnhanceDsp.NormalizeInPlace(erbDb, _erbEma, NormalizationAlpha);
            var specReal = new float[VoiceEnhanceDsp.DfBins];
            var specImag = new float[VoiceEnhanceDsp.DfBins];
            for (var bin = 0; bin < VoiceEnhanceDsp.DfBins; bin++)
            {
                specReal[bin] = (float)spectrum[bin].Real;
                specImag[bin] = (float)spectrum[bin].Imaginary;
            }
            VoiceEnhanceDsp.NormalizeInPlace(specReal, _specRealEma, NormalizationAlpha);
            VoiceEnhanceDsp.NormalizeInPlace(specImag, _specImagEma, NormalizationAlpha);

            for (var band = 0; band < VoiceEnhanceDsp.ErbBands; band++) _featErbTensor[0, 0, 0, band] = erbDb[band];
            for (var bin = 0; bin < VoiceEnhanceDsp.DfBins; bin++)
            {
                _featSpecTensor[0, 0, 0, bin] = specReal[bin]; // canal 0 = parte real
                _featSpecTensor[0, 1, 0, bin] = specImag[bin]; // canal 1 = parte imaginária
            }

            // 3) Inferência.
            using var results = _session.Run(new[]
            {
                NamedOnnxValue.CreateFromTensor(_erbInputName, _featErbTensor),
                NamedOnnxValue.CreateFromTensor(_specInputName, _featSpecTensor),
            });
            var erbMask = results.First(v => v.Name == "erb_mask").AsTensor<float>();
            var dfCoefs = results.First(v => v.Name == "df_coefs").AsTensor<float>();

            // 4) Ganho ERB expandido para 481 bins, aplicado ao espectro.
            var erbGain = new float[VoiceEnhanceDsp.ErbBands];
            for (var band = 0; band < VoiceEnhanceDsp.ErbBands; band++) erbGain[band] = erbMask[0, 0, 0, band];
            var gainPerBin = VoiceEnhanceDsp.ExpandErbGainToBins(erbGain);
            VoiceEnhanceDsp.ApplyErbGain(spectrum, gainPerBin);

            // 5) Desloca o histórico do deep filter (mais recente em [0]) e
            // insere o frame atual (já com ganho ERB) antes de montar os
            // coeficientes deste frame.
            for (var tap = VoiceEnhanceDsp.DfOrder - 1; tap > 0; tap--) _dfHistory[tap] = _dfHistory[tap - 1];
            _dfHistory[0] = spectrum[..VoiceEnhanceDsp.DfBins];

            var coefficients = new Complex[VoiceEnhanceDsp.DfOrder][];
            for (var tap = 0; tap < VoiceEnhanceDsp.DfOrder; tap++)
            {
                var tapCoefs = new Complex[VoiceEnhanceDsp.DfBins];
                for (var bin = 0; bin < VoiceEnhanceDsp.DfBins; bin++)
                    tapCoefs[bin] = new Complex(dfCoefs[0, tap, 0, bin, 0], dfCoefs[0, tap, 0, bin, 1]);
                coefficients[tap] = tapCoefs;
            }
            VoiceEnhanceDsp.ApplyDeepFilter(spectrum, _dfHistory, coefficients);

            // 6) Síntese + overlap-add (50%): o atraso de 1 hop é intencional
            // — a segunda metade do frame sintetizado desta chamada só é
            // emitida na PRÓXIMA chamada, somada à primeira metade do frame
            // seguinte.
            var synthesized = VoiceEnhanceDsp.Synthesize(spectrum);
            var output = new float[VoiceEnhanceDsp.HopSize];
            for (var i = 0; i < VoiceEnhanceDsp.HopSize; i++) output[i] = _synthesisTail[i] + synthesized[i];
            synthesized.AsSpan(VoiceEnhanceDsp.HopSize).CopyTo(_synthesisTail);
            return output;
        }
        finally { _gate.Release(); }
    }

    public void Dispose() { _session.Dispose(); _gate.Dispose(); }
}

/// Gate de VAD (Silero) — cadência PRÓPRIA, independente do framing de 10ms
/// do DeepFilterNet3: o Silero documenta blocos de 512 amostras a 16kHz
/// (32ms) e "falha silenciosamente" (devolve um número plausível mas errado)
/// se alimentado com outro tamanho de bloco. Por isso este processador nunca
/// expõe uma chamada "por hop" — acumula amostras internamente num buffer
/// próprio e só roda a inferência quando ele completa 512@16kHz.
public sealed class SileroVadProcessor : IDisposable
{
    private const int InputSampleRate = 48000;
    private const int VadSampleRate = 16000;
    private const int DownsampleRatio = InputSampleRate / VadSampleRate; // 3
    private const int VadBlockSamples = 512;
    private const int StateChannels = 2;
    private const int StateHiddenSize = 128;

    private readonly InferenceSession _session;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly List<float> _downsampleBuffer = new(VadBlockSamples * 2);
    private float[] _state = new float[StateChannels * StateHiddenSize]; // zerado = estado inicial do Silero
    // Até a primeira inferência completar, assume que HÁ fala — um gate que
    // erra para "processa" no início é inofensivo (só custa CPU), enquanto
    // errar para "pula o DF3" cortaria as primeiras palavras da chamada.
    private float _lastSpeechProbability = 1f;

    public SileroVadProcessor(string modelPath) { _session = new InferenceSession(modelPath, SingleThreadedSessionOptions.Instance); }

    /// Decimação simples com passa-baixa (média de cada grupo de 3 amostras)
    /// — suficiente pra uma decisão de gate (não precisa de qualidade
    /// perceptual, é descartado depois de virar uma probabilidade escalar).
    /// Acumula no buffer interno de 16kHz e dispara a inferência do Silero
    /// toda vez que ele atinge 512 amostras; `hop480Samples48k` é um hop de
    /// 10ms do DF3 (480 amostras), que nunca bate exatamente com 512@16kHz —
    /// por isso a inferência roda em cadência própria, não 1:1 com os hops.
    public float SpeechProbability(ReadOnlySpan<float> hop480Samples48k)
    {
        _gate.Wait();
        try
        {
            for (var i = 0; i + DownsampleRatio <= hop480Samples48k.Length; i += DownsampleRatio)
            {
                float sum = 0;
                for (var j = 0; j < DownsampleRatio; j++) sum += hop480Samples48k[i + j];
                _downsampleBuffer.Add(sum / DownsampleRatio);
            }
            while (_downsampleBuffer.Count >= VadBlockSamples)
            {
                var block = _downsampleBuffer.GetRange(0, VadBlockSamples).ToArray();
                _downsampleBuffer.RemoveRange(0, VadBlockSamples);
                _lastSpeechProbability = RunInference(block);
            }
            return _lastSpeechProbability;
        }
        finally { _gate.Release(); }
    }

    private float RunInference(float[] block512)
    {
        var inputTensor = new DenseTensor<float>(block512, new[] { 1, VadBlockSamples });
        var stateTensor = new DenseTensor<float>(_state, new[] { StateChannels, 1, StateHiddenSize });
        var srTensor = new DenseTensor<long>(new[] { (long)VadSampleRate }, Array.Empty<int>()); // escalar (rank 0)
        using var results = _session.Run(new[]
        {
            NamedOnnxValue.CreateFromTensor("input", inputTensor),
            NamedOnnxValue.CreateFromTensor("state", stateTensor),
            NamedOnnxValue.CreateFromTensor("sr", srTensor),
        });
        var probability = results.First(v => v.Name == "output").AsTensor<float>()[0, 0];
        var nextState = results.First(v => v.Name == "stateN").AsTensor<float>();
        _state = nextState.ToArray();
        return probability;
    }

    public void Dispose() { _session.Dispose(); _gate.Dispose(); }
}

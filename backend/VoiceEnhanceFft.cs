namespace Circulo.Api;

/// FFT real de tamanho fixo (960 amostras, ver VoiceEnhanceDsp.FftSize — não é
/// potência de 2) via Bluestein, com o setup caro (sequência chirp, FFT da
/// sequência de convolução "b") PRECOMPUTADO UMA VEZ no construtor estático.
///
/// Por quê isso existe em vez de `MathNet.Numerics.IntegralTransforms.Fourier`:
/// medido empiricamente (benchmark isolado fora deste arquivo, não comitado)
/// que `Fourier.Forward`/`Inverse` para um tamanho não-potência-de-2 não
/// expõe nenhum "plano" reaproveitável — cada chamada reconstrói o setup do
/// Bluestein do zero. Isoladamente isso já custa mais que uma FFT nativa de
/// potência de 2, mas intercalado com a inferência ONNX real (que toca muita
/// memória — pesos do modelo, ativações) o custo some pra ~7ms POR CHAMADA de
/// Analyze/Synthesize (quase 90% do tempo de um hop de 10ms, contra um
/// orçamento real de ~10ms pro hop inteiro) — o suficiente pra fazer o
/// backend cair pra trás do tempo real durante fala e cortar a voz em
/// produção (ver CLAUDE.md, perfil "Forte", kill switch
/// CLOUD_VOICE_ENHANCE_ENABLED). Com o setup cacheado estaticamente aqui,
/// Analyze+Synthesize juntos medem ~0,5ms/chamada no mesmo cenário
/// intercalado — a ONNX passa a ser o custo dominante, não a FFT.
///
/// Matemática verificada (não só "parece certo"): comparado bin a bin contra
/// uma DFT de força bruta O(N²) pra impulso, DC, tons puros em vários bins,
/// ruído aleatório e round-trip Forward→Inverse (incluindo o caso real de
/// espectro hermitiano arbitrário, como VoiceEnhanceDsp.Synthesize produz) —
/// erro relativo na ordem de 1e-13 a 1e-16 em todos os casos. Essa
/// verificação É um teste automatizado real, não só um harness descartado:
/// ver tests/backend/VoiceEnhanceFftTests.cs (a DFT de força bruta, apesar
/// de O(N²), roda em milissegundos para N=960 — não há motivo pra não
/// mantê-la no repositório).
///
/// Sem estado de instância: todo o estado precomputado é estático e
/// IMUTÁVEL depois do construtor estático rodar — seguro para chamadas
/// concorrentes de conexões diferentes desde que cada CHAMADA receba seus
/// próprios buffers de saída/scratch (nunca compartilhados entre chamadas
/// nem entre conexões — ver assinaturas abaixo, que nunca alocam campo
/// estático mutável).
internal static class VoiceEnhanceFft
{
    public const int Size = 960; // VoiceEnhanceDsp.FftSize
    private const int PaddedSize = 2048; // próxima potência de 2 >= 2*960-1 = 1919

    // Twiddle table do radix-2 de tamanho PaddedSize, precomputada uma vez —
    // evita Math.Cos/Sin dentro do laço de borboletas.
    private static readonly double[] TwiddleRe = new double[PaddedSize / 2];
    private static readonly double[] TwiddleIm = new double[PaddedSize / 2];

    // Sequência chirp exp(-iπn²/N) (tamanho N) e a FFT da sequência de
    // convolução "b" de Bluestein (tamanho PaddedSize) — o setup que antes
    // era recalculado a cada chamada.
    private static readonly double[] ChirpRe = new double[Size];
    private static readonly double[] ChirpIm = new double[Size];
    private static readonly double[] ConvolutionKernelFftRe = new double[PaddedSize];
    private static readonly double[] ConvolutionKernelFftIm = new double[PaddedSize];

    static VoiceEnhanceFft()
    {
        for (var k = 0; k < PaddedSize / 2; k++)
        {
            var angle = -2.0 * Math.PI * k / PaddedSize;
            TwiddleRe[k] = Math.Cos(angle);
            TwiddleIm[k] = Math.Sin(angle);
        }

        for (var n = 0; n < Size; n++)
        {
            var angle = -Math.PI * ((double)n * n) / Size;
            ChirpRe[n] = Math.Cos(angle);
            ChirpIm[n] = Math.Sin(angle);
        }

        // b[n] = conj(chirp[n]) em n=0..N-1, e b[PaddedSize-n] = conj(chirp[n])
        // pra n=1..N-1 (wraparound circular representando índice negativo -n,
        // já que chirp[m] é função par de m) — construção padrão de Bluestein.
        var kernelRe = new double[PaddedSize];
        var kernelIm = new double[PaddedSize];
        kernelRe[0] = ChirpRe[0]; kernelIm[0] = -ChirpIm[0];
        for (var n = 1; n < Size; n++)
        {
            kernelRe[n] = ChirpRe[n]; kernelIm[n] = -ChirpIm[n];
            kernelRe[PaddedSize - n] = ChirpRe[n]; kernelIm[PaddedSize - n] = -ChirpIm[n];
        }
        RadixTwoFftInPlace(kernelRe, kernelIm, inverse: false);
        Array.Copy(kernelRe, ConvolutionKernelFftRe, PaddedSize);
        Array.Copy(kernelIm, ConvolutionKernelFftIm, PaddedSize);
    }

    /// FFT radix-2 iterativa (Cooley-Tukey, decimação no tempo) — só aceita
    /// tamanhos potência de 2. Usada tanto pra `PaddedSize` (com a tabela de
    /// twiddle precomputada) quanto, incidentalmente, para nenhum outro
    /// tamanho hoje (Bluestein só precisa de UM tamanho de FFT interna).
    private static void RadixTwoFftInPlace(double[] re, double[] im, bool inverse)
    {
        var n = re.Length;
        for (int i = 1, j = 0; i < n; i++)
        {
            var bit = n >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) { (re[i], re[j]) = (re[j], re[i]); (im[i], im[j]) = (im[j], im[i]); }
        }
        for (var len = 2; len <= n; len <<= 1)
        {
            var half = len / 2;
            var tableStride = n / len;
            for (var i = 0; i < n; i += len)
            {
                for (var j = 0; j < half; j++)
                {
                    var idx = j * tableStride;
                    var wRe = TwiddleRe[idx];
                    var wIm = inverse ? -TwiddleIm[idx] : TwiddleIm[idx];
                    var uRe = re[i + j]; var uIm = im[i + j];
                    var tRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
                    var tIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
                    re[i + j] = uRe + tRe; im[i + j] = uIm + tIm;
                    re[i + j + half] = uRe - tRe; im[i + j + half] = uIm - tIm;
                }
            }
        }
        if (inverse) for (var i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    }

    /// FFT direta de `Size` pontos reais (parte imaginária de entrada é 0
    /// implícita). Devolve a transformada completa de `Size` pontos — o
    /// chamador decide quantos bins não-redundantes usar (câmara real: os
    /// primeiros Size/2+1, pela simetria hermitiana). `scratchRe`/`scratchIm`
    /// precisam ter tamanho `PaddedSize`; nunca compartilhados entre chamadas
    /// concorrentes — cada chamador (ex. VoiceEnhanceDsp.Analyze) os aloca
    /// localmente.
    public static void Forward(ReadOnlySpan<double> inputRe, Span<double> outputRe, Span<double> outputIm, double[] scratchRe, double[] scratchIm)
    {
        Array.Clear(scratchRe); Array.Clear(scratchIm);
        for (var n = 0; n < Size; n++)
        {
            scratchRe[n] = inputRe[n] * ChirpRe[n];
            scratchIm[n] = inputRe[n] * ChirpIm[n];
        }
        RadixTwoFftInPlace(scratchRe, scratchIm, inverse: false);
        for (var k = 0; k < PaddedSize; k++)
        {
            var re = scratchRe[k] * ConvolutionKernelFftRe[k] - scratchIm[k] * ConvolutionKernelFftIm[k];
            var im = scratchRe[k] * ConvolutionKernelFftIm[k] + scratchIm[k] * ConvolutionKernelFftRe[k];
            scratchRe[k] = re; scratchIm[k] = im;
        }
        RadixTwoFftInPlace(scratchRe, scratchIm, inverse: true);
        for (var k = 0; k < Size; k++)
        {
            outputRe[k] = scratchRe[k] * ChirpRe[k] - scratchIm[k] * ChirpIm[k];
            outputIm[k] = scratchRe[k] * ChirpIm[k] + scratchIm[k] * ChirpRe[k];
        }
    }

    /// Inversa: espera a transformada completa de `Size` pontos (reconstruída
    /// pelo chamador a partir da simetria hermitiana) e devolve `Size`
    /// amostras reais (parte imaginária descartada — deve ser ~0 por
    /// construção). Identidade usada: IDFT(X)[n] = (1/N)·conj(DFT(conj(X))[n]).
    public static void Inverse(ReadOnlySpan<double> inputRe, ReadOnlySpan<double> inputIm, Span<double> outputRe, double[] scratchRe, double[] scratchIm)
    {
        Array.Clear(scratchRe); Array.Clear(scratchIm);
        for (var n = 0; n < Size; n++)
        {
            var conjRe = inputRe[n];
            var conjIm = -inputIm[n];
            scratchRe[n] = conjRe * ChirpRe[n] - conjIm * ChirpIm[n];
            scratchIm[n] = conjRe * ChirpIm[n] + conjIm * ChirpRe[n];
        }
        RadixTwoFftInPlace(scratchRe, scratchIm, inverse: false);
        for (var k = 0; k < PaddedSize; k++)
        {
            var re = scratchRe[k] * ConvolutionKernelFftRe[k] - scratchIm[k] * ConvolutionKernelFftIm[k];
            var im = scratchRe[k] * ConvolutionKernelFftIm[k] + scratchIm[k] * ConvolutionKernelFftRe[k];
            scratchRe[k] = re; scratchIm[k] = im;
        }
        RadixTwoFftInPlace(scratchRe, scratchIm, inverse: true);
        for (var k = 0; k < Size; k++)
            outputRe[k] = (ChirpRe[k] * scratchRe[k] - ChirpIm[k] * scratchIm[k]) / Size;
    }
}

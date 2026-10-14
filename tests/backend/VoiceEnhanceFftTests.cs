using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

// VoiceEnhanceFft substitui MathNet.Numerics (ver comentário no cabeçalho de
// backend/VoiceEnhanceFft.cs: intercalada com a inferência ONNX real, a FFT
// não-cacheada da MathNet custava ~7ms/chamada — o suficiente pra cortar a
// voz em produção). Essa troca exige prova de correção própria, não só
// "parece certo": compara bin a bin contra uma DFT de força bruta O(N²)
// direto da definição matemática (inequívoca, 960²≈922 mil operações, roda
// em milissegundos — não há razão pra não manter isso como teste real) para
// impulso, DC, tons puros e ruído aleatório, além de round-trips
// Forward→Inverse (incluindo o caso real: espectro hermitiano reconstruído
// a partir de 481 bins, igual a VoiceEnhanceDsp.Synthesize faz).
public class VoiceEnhanceFftTests
{
    private const int N = 960;
    private const double Tolerance = 1e-9; // bem acima do erro real observado (~1e-13), generoso o suficiente pra não ser frágil

    private static (double[] re, double[] im) BruteForceDft(double[] inputRe, double[] inputIm)
    {
        var outputRe = new double[N];
        var outputIm = new double[N];
        for (var k = 0; k < N; k++)
        {
            double sumRe = 0, sumIm = 0;
            for (var n = 0; n < N; n++)
            {
                var angle = -2.0 * Math.PI * k * n / N;
                var cos = Math.Cos(angle);
                var sin = Math.Sin(angle);
                sumRe += inputRe[n] * cos - inputIm[n] * sin;
                sumIm += inputRe[n] * sin + inputIm[n] * cos;
            }
            outputRe[k] = sumRe; outputIm[k] = sumIm;
        }
        return (outputRe, outputIm);
    }

    private static double MaxAbsDiff(double[] a, double[] b)
    {
        double max = 0;
        for (var i = 0; i < a.Length; i++) max = Math.Max(max, Math.Abs(a[i] - b[i]));
        return max;
    }

    private static double Scale(double[] a) => Math.Max(a.Select(Math.Abs).Max(), 1e-9);

    private static void AssertForwardMatchesBruteForce(double[] inputRe)
    {
        var (expectedRe, expectedIm) = BruteForceDft(inputRe, new double[N]);
        var actualRe = new double[N];
        var actualIm = new double[N];
        var scratchRe = new double[2048];
        var scratchIm = new double[2048];
        VoiceEnhanceFft.Forward(inputRe, actualRe, actualIm, scratchRe, scratchIm);
        var scale = Scale(expectedRe);
        Assert.True(MaxAbsDiff(actualRe, expectedRe) / scale < Tolerance);
        Assert.True(MaxAbsDiff(actualIm, expectedIm) / scale < Tolerance);
    }

    [Fact]
    public void Forward_bate_com_dft_de_forca_bruta_para_impulso()
    {
        var x = new double[N];
        x[0] = 1.0;
        AssertForwardMatchesBruteForce(x);
    }

    [Fact]
    public void Forward_bate_com_dft_de_forca_bruta_para_impulso_fora_da_origem()
    {
        var x = new double[N];
        x[137] = 1.0;
        AssertForwardMatchesBruteForce(x);
    }

    [Fact]
    public void Forward_bate_com_dft_de_forca_bruta_para_dc()
    {
        AssertForwardMatchesBruteForce(Enumerable.Repeat(1.0, N).ToArray());
    }

    [Theory]
    [InlineData(1)]
    [InlineData(50)]
    [InlineData(300)]
    [InlineData(480)]
    [InlineData(959)]
    public void Forward_bate_com_dft_de_forca_bruta_para_tom_puro(int bin)
    {
        var x = new double[N];
        for (var n = 0; n < N; n++) x[n] = Math.Cos(2 * Math.PI * bin * n / N);
        AssertForwardMatchesBruteForce(x);
    }

    [Fact]
    public void Forward_bate_com_dft_de_forca_bruta_para_ruido_aleatorio()
    {
        var rnd = new Random(1234);
        var x = new double[N];
        for (var n = 0; n < N; n++) x[n] = rnd.NextDouble() * 2 - 1;
        AssertForwardMatchesBruteForce(x);
    }

    [Fact]
    public void RoundTrip_forward_depois_inverse_recupera_sinal_real_original()
    {
        var rnd = new Random(5678);
        var original = new double[N];
        for (var n = 0; n < N; n++) original[n] = rnd.NextDouble() * 2 - 1;

        var specRe = new double[N];
        var specIm = new double[N];
        var scratchRe = new double[2048];
        var scratchIm = new double[2048];
        VoiceEnhanceFft.Forward(original, specRe, specIm, scratchRe, scratchIm);

        var recovered = new double[N];
        VoiceEnhanceFft.Inverse(specRe, specIm, recovered, scratchRe, scratchIm);

        Assert.True(MaxAbsDiff(recovered, original) / Scale(original) < Tolerance);
    }

    [Fact]
    public void RoundTrip_com_espectro_hermitiano_arbitrario_preserva_o_espectro()
    {
        // Simula o caso real de VoiceEnhanceDsp.Synthesize: 481 bins
        // arbitrários (com os bins 0 e Nyquist forçados reais, como um
        // sinal real de verdade exige) expandidos pra 960 pontos por
        // simetria hermitiana, depois reconstruídos e levados de volta pro
        // domínio da frequência — deve recuperar o espectro original.
        var rnd = new Random(91011);
        const int freqBins = 481;
        var halfRe = new double[freqBins];
        var halfIm = new double[freqBins];
        for (var i = 0; i < freqBins; i++) { halfRe[i] = rnd.NextDouble() * 2 - 1; halfIm[i] = rnd.NextDouble() * 2 - 1; }
        halfIm[0] = 0;
        halfIm[freqBins - 1] = 0;

        var fullRe = new double[N];
        var fullIm = new double[N];
        for (var i = 0; i < freqBins; i++) { fullRe[i] = halfRe[i]; fullIm[i] = halfIm[i]; }
        for (var i = freqBins; i < N; i++) { fullRe[i] = halfRe[N - i]; fullIm[i] = -halfIm[N - i]; }

        var scratchRe = new double[2048];
        var scratchIm = new double[2048];
        var timeDomain = new double[N];
        VoiceEnhanceFft.Inverse(fullRe, fullIm, timeDomain, scratchRe, scratchIm);

        var backRe = new double[N];
        var backIm = new double[N];
        VoiceEnhanceFft.Forward(timeDomain, backRe, backIm, scratchRe, scratchIm);

        var scale = Scale(fullRe);
        Assert.True(MaxAbsDiff(backRe, fullRe) / scale < Tolerance);
        Assert.True(MaxAbsDiff(backIm, fullIm) / scale < Tolerance);
    }
}

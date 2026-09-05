namespace Concord.Desktop.Capture;

/// <summary>
/// Converte o formato de mixagem do dispositivo (o que <c>IAudioClient.GetMixFormat</c>
/// realmente devolve, variável entre máquinas) para 48 kHz estéreo float32, o
/// formato único que o resto do pipeline (ring buffer → AudioWorklet →
/// MediaStreamTrack) espera. Sem interpolação sofisticada: linear para taxa de
/// amostragem, média/duplicação simples para canais — suficiente para voz e
/// áudio de jogo, e mantém o código auditável.
/// </summary>
public static class AudioFormatConverter
{
    public const int TargetSampleRate = 48_000;
    public const int TargetChannels = 2;

    public static float[] Convert(ReadOnlySpan<float> source, int sourceChannels, int sourceSampleRate)
    {
        if (sourceChannels <= 0) throw new ArgumentOutOfRangeException(nameof(sourceChannels));
        if (sourceSampleRate <= 0) throw new ArgumentOutOfRangeException(nameof(sourceSampleRate));

        var stereo = ToStereo(source, sourceChannels);
        return sourceSampleRate == TargetSampleRate ? stereo : ResampleLinear(stereo, sourceSampleRate, TargetSampleRate);
    }

    private static float[] ToStereo(ReadOnlySpan<float> source, int sourceChannels)
    {
        var frames = source.Length / sourceChannels;
        var result = new float[frames * TargetChannels];
        for (var frame = 0; frame < frames; frame++)
        {
            var baseIndex = frame * sourceChannels;
            float left, right;
            if (sourceChannels == 1)
            {
                left = right = source[baseIndex];
            }
            else
            {
                left = source[baseIndex];
                right = source[baseIndex + 1];
            }
            result[frame * 2] = left;
            result[frame * 2 + 1] = right;
        }
        return result;
    }

    private static float[] ResampleLinear(float[] stereo, int sourceSampleRate, int targetSampleRate)
    {
        var sourceFrames = stereo.Length / TargetChannels;
        var targetFrames = (int)Math.Round(sourceFrames * (double)targetSampleRate / sourceSampleRate);
        var result = new float[targetFrames * TargetChannels];
        if (sourceFrames <= 1)
        {
            for (var i = 0; i < result.Length && i < stereo.Length; i++) result[i] = stereo[i];
            return result;
        }

        var ratio = (double)(sourceFrames - 1) / Math.Max(1, targetFrames - 1);
        for (var frame = 0; frame < targetFrames; frame++)
        {
            var sourcePos = frame * ratio;
            var lowerFrame = (int)Math.Floor(sourcePos);
            var upperFrame = Math.Min(lowerFrame + 1, sourceFrames - 1);
            var fraction = sourcePos - lowerFrame;
            for (var channel = 0; channel < TargetChannels; channel++)
            {
                var lower = stereo[lowerFrame * 2 + channel];
                var upper = stereo[upperFrame * 2 + channel];
                result[frame * 2 + channel] = (float)(lower + (upper - lower) * fraction);
            }
        }
        return result;
    }

    public static double RootMeanSquare(ReadOnlySpan<float> samples)
    {
        if (samples.Length == 0) return 0;
        double sumSquares = 0;
        foreach (var sample in samples) sumSquares += sample * sample;
        return Math.Sqrt(sumSquares / samples.Length);
    }
}

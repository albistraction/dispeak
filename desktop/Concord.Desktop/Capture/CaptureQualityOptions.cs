namespace Concord.Desktop.Capture;

/// <summary>Qualidade/taxa de quadros escolhidas no modal — de verdade aplicadas na captura
/// nativa, não só cosméticas. <see cref="MaxLongestDimension"/> é o lado mais longo do quadro
/// em pixels (480p≈854, 720p=1280, 1080p=1920); <see cref="TargetFps"/> limita a 15/30/60.</summary>
public readonly record struct CaptureQualityOptions(int MaxLongestDimension, int TargetFps)
{
    public static readonly CaptureQualityOptions Default = new(1920, 30);

    public int FrameIntervalMs => Math.Max(1, 1000 / Math.Clamp(TargetFps, 1, 60));
    public long FrameIntervalMicros => Math.Max(1, 1_000_000L / Math.Clamp(TargetFps, 1, 60));

    public static CaptureQualityOptions Clamp(int maxLongestDimension, int targetFps) =>
        new(Math.Clamp(maxLongestDimension, 480, 3840), Math.Clamp(targetFps, 1, 60));
}

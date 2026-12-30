using Concord.Desktop.Capture;

namespace Concord.Desktop.Tests.Fakes;

/// <summary>Mock de WASAPI: nunca toca COM, só registra com qual PID foi chamado.</summary>
public sealed class FakeProcessLoopbackAudioEngine : IProcessLoopbackAudioEngine
{
    public int? StartedForProcessId { get; private set; }
    public LoopbackActivationParams? StartedWith { get; private set; }
    public bool StartThrows { get; set; }
    public bool Disposed { get; private set; }

    public event EventHandler? TargetProcessExited;
    public event EventHandler<double>? AudioLevelChanged;
    public event EventHandler<ReadOnlyMemory<float>>? SamplesCaptured;
    public event EventHandler? AudioGlitched;
    public event EventHandler<string>? Diagnostic;
    public event EventHandler<string>? CaptureFailed;

    public bool IsCapturing { get; private set; }
    public int StartCalls { get; private set; }

    public Task StartAsync(LoopbackActivationParams activation, CancellationToken cancellationToken)
    {
        StartCalls++;
        if (StartThrows) throw new InvalidOperationException("falha simulada de ativação WASAPI");
        StartedForProcessId = activation.TargetProcessId;
        StartedWith = activation;
        IsCapturing = true;
        return Task.CompletedTask;
    }

    public Task StopAsync()
    {
        IsCapturing = false;
        return Task.CompletedTask;
    }

    public void SimulateProcessExit() => TargetProcessExited?.Invoke(this, EventArgs.Empty);
    public void SimulateDiagnostic(string message) => Diagnostic?.Invoke(this, message);
    public void SimulateSamples(float[] samples) => SamplesCaptured?.Invoke(this, samples);
    public void SimulateGlitch() => AudioGlitched?.Invoke(this, EventArgs.Empty);
    public void SimulateLevel(double level) => AudioLevelChanged?.Invoke(this, level);
    public void SimulateCaptureFailed(string reason) { IsCapturing = false; CaptureFailed?.Invoke(this, reason); }

    public ValueTask DisposeAsync() { Disposed = true; return ValueTask.CompletedTask; }
}

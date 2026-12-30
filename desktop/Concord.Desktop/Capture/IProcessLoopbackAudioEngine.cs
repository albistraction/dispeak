namespace Concord.Desktop.Capture;

/// <summary>
/// Captura o áudio virtual do Windows por árvore de processo. Em janela inclui
/// somente o aplicativo escolhido; em tela inteira exclui a árvore do navegador
/// do WebView2, evitando retransmitir a chamada.
/// </summary>
public interface IProcessLoopbackAudioEngine : IAsyncDisposable
{
    /// <summary>Dispara ao processo alvo (ou toda a árvore) encerrar/sumir enquanto captura.</summary>
    event EventHandler? TargetProcessExited;

    /// <summary>Nível de áudio 0..1 (RMS), emitido periodicamente enquanto captura.</summary>
    event EventHandler<double>? AudioLevelChanged;

    /// <summary>Amostras PCM float32 48kHz estéreo prontas para o ring buffer compartilhado.</summary>
    event EventHandler<ReadOnlyMemory<float>>? SamplesCaptured;

    /// <summary>O Windows avisou que perdeu som antes de entregá-lo (AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY).</summary>
    event EventHandler? AudioGlitched;

    /// <summary>DIAGNÓSTICO TEMPORÁRIO: mensagens de progresso/erro detalhado
    /// de <see cref="StartAsync"/>, roteadas pelo mesmo canal capture.error
    /// já usado para o vídeo — ver <see cref="IWindowVideoCaptureEngine.Diagnostic"/>.</summary>
    event EventHandler<string>? Diagnostic;

    /// <summary>A captura parou sozinha (dispositivo de som trocado/invalidado, erro do WASAPI), com o motivo.
    /// Nunca dispara por <see cref="StopAsync"/>. Depois dele a instância não captura mais: quem a usa descarta e,
    /// se quiser, sobe outra (ver NativeCaptureCoordinator).</summary>
    event EventHandler<string>? CaptureFailed;

    bool IsCapturing { get; }

    Task StartAsync(LoopbackActivationParams activation, CancellationToken cancellationToken);

    Task StopAsync();
}

/// <summary>Modo de loopback por processo — reflexo de <c>AUDIOCLIENT_PROCESS_LOOPBACK_MODE</c> do Windows.
/// O modo de exclusão permite o áudio da tela inteira sem incluir o Concord.</summary>
public enum ProcessLoopbackMode
{
    IncludeTargetProcessTree = 0,
    ExcludeTargetProcessTree = 1,
}

public readonly record struct LoopbackActivationParams(int TargetProcessId, ProcessLoopbackMode Mode)
{
    public static LoopbackActivationParams ForProcessTree(int targetProcessId)
    {
        if (targetProcessId <= 0) throw new ArgumentOutOfRangeException(nameof(targetProcessId));
        return new LoopbackActivationParams(targetProcessId, ProcessLoopbackMode.IncludeTargetProcessTree);
    }

    public static LoopbackActivationParams ExcludingProcessTree(int targetProcessId)
    {
        if (targetProcessId <= 0) throw new ArgumentOutOfRangeException(nameof(targetProcessId));
        return new LoopbackActivationParams(targetProcessId, ProcessLoopbackMode.ExcludeTargetProcessTree);
    }
}

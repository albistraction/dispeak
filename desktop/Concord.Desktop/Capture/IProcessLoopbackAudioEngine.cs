namespace Concord.Desktop.Capture;

/// <summary>
/// Sempre PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE contra um único
/// <paramref name="processId"/> — não existe, de propósito, nenhum overload ou
/// parâmetro que peça loopback global do dispositivo. Ver
/// <see cref="LoopbackActivationParams"/>.
/// </summary>
public interface IProcessLoopbackAudioEngine : IAsyncDisposable
{
    /// <summary>Dispara ao processo alvo (ou toda a árvore) encerrar/sumir enquanto captura.</summary>
    event EventHandler? TargetProcessExited;

    /// <summary>Nível de áudio 0..1 (RMS), emitido periodicamente enquanto captura.</summary>
    event EventHandler<double>? AudioLevelChanged;

    /// <summary>Amostras PCM float32 48kHz estéreo prontas para o ring buffer compartilhado.</summary>
    event EventHandler<ReadOnlyMemory<float>>? SamplesCaptured;

    /// <summary>DIAGNÓSTICO TEMPORÁRIO: mensagens de progresso/erro detalhado
    /// de <see cref="StartAsync"/>, roteadas pelo mesmo canal capture.error
    /// já usado para o vídeo — ver <see cref="IWindowVideoCaptureEngine.Diagnostic"/>.</summary>
    event EventHandler<string>? Diagnostic;

    bool IsCapturing { get; }

    Task StartAsync(int processId, CancellationToken cancellationToken);

    Task StopAsync();
}

/// <summary>Modo de loopback por processo — reflexo de <c>AUDIOCLIENT_PROCESS_LOOPBACK_MODE</c> do Windows.
/// Não tem, e nunca deve ganhar, um valor que signifique "todo o dispositivo".</summary>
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
}

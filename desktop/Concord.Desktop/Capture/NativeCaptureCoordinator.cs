using System.Diagnostics;

namespace Concord.Desktop.Capture;

public sealed class CaptureStartResult
{
    public bool Success { get; init; }
    public string? ErrorCode { get; init; }
    public string? ErrorMessage { get; init; }
    public bool AudioAvailable { get; init; }
    public string? Warning { get; init; }

    public static CaptureStartResult Ok(bool audioAvailable, string? warning = null) => new() { Success = true, AudioAvailable = audioAvailable, Warning = warning };
    public static CaptureStartResult Fail(string code, string message) => new() { Success = false, ErrorCode = code, ErrorMessage = message };
}

/// <summary>
/// Orquestra uma sessão de captura (áudio WASAPI por processo + vídeo Windows
/// Graphics Capture da janela escolhida) por usuário. Cada chamada a
/// <see cref="StartAsync"/> cunha um novo token de geração; um
/// <see cref="StopAsync"/> atrasado que carregue um token antigo (de uma
/// captura já substituída) é ignorado — nunca derruba uma captura mais nova.
/// Só existe uma sessão ativa por instância (um usuário local por processo do
/// app), então um segundo <see cref="StartAsync"/> sem parar o anterior falha
/// explicitamente em vez de empilhar capturas.
/// </summary>
public sealed class NativeCaptureCoordinator : IAsyncDisposable
{
    private readonly Func<IProcessLoopbackAudioEngine> _audioEngineFactory;
    private readonly Func<IWindowVideoCaptureEngine> _videoEngineFactory;
    private readonly int _currentSessionId;
    private readonly int _callAudioProcessId;
    private readonly object _lock = new();

    private long _generation;
    private long _activeGeneration = -1;
    private IProcessLoopbackAudioEngine? _audioEngine;
    private IWindowVideoCaptureEngine? _videoEngine;
    private int? _activeProcessId;
    private bool _audioAvailable;
    // IsCapturing vira false ANTES do DisposeAsync() de verdade terminar de
    // soltar o device/duplication DXGI (StopAsync e o catch de falha do
    // próprio StartAsync fazem isso, de propósito, pra liberar quem está
    // esperando o resultado). Sem rastrear esse desmonte em andamento,
    // StartAsync via IsCapturing=false e tentava duplicar o mesmo monitor
    // enquanto a sessão anterior ainda estava sendo desmontada — colisão que
    // o driver DXGI recusa com E_INVALIDARG. Rastreado à parte do _lock
    // (que é síncrono e não dá pra `await` dentro dele).
    private Task _pendingTeardown = Task.CompletedTask;
    private long _lastAudioLevelPublishedAt;
    private LoopbackActivationParams? _activeAudioActivation;

    /// <summary>Quantas vezes o áudio é religado (com um motor novo) depois de parar sozinho numa mesma captura.</summary>
    public const int MaxAudioRestarts = 3;
    /// <summary>Espera antes de religar: o Windows termina de trocar o dispositivo de som.</summary>
    public static TimeSpan AudioRestartDelay { get; set; } = TimeSpan.FromMilliseconds(500);

    public event EventHandler<CaptureStateSnapshot>? StateChanged;
    public event EventHandler<ReadOnlyMemory<float>>? SamplesCaptured;
    /// <summary>O Windows perdeu som na captura em curso (ver <see cref="IProcessLoopbackAudioEngine.AudioGlitched"/>).</summary>
    public event EventHandler? AudioGlitched;
    public event EventHandler<VideoFrameCaptured>? FrameCaptured;
    /// <summary>Quadros/s da fonte e da publicação, uma vez por segundo (ver <see cref="CaptureRate"/>).</summary>
    public event EventHandler<CaptureRate>? RateMeasured;

    /// <param name="callAudioProcessId">PID do processo do navegador do WebView2: a árvore dele toca as vozes da
    /// chamada e é a única excluída do áudio da tela inteira. 0 (desconhecido) exclui a árvore inteira do app.</param>
    public NativeCaptureCoordinator(
        Func<IProcessLoopbackAudioEngine> audioEngineFactory,
        Func<IWindowVideoCaptureEngine> videoEngineFactory,
        int currentSessionId,
        int callAudioProcessId = 0)
    {
        _audioEngineFactory = audioEngineFactory;
        _videoEngineFactory = videoEngineFactory;
        _currentSessionId = currentSessionId;
        _callAudioProcessId = callAudioProcessId;
    }

    public bool IsCapturing { get; private set; }

    public Task<CaptureStartResult> StartAsync(CaptureTarget target, int requesterSessionId, CancellationToken cancellationToken) =>
        StartAsync(target, requesterSessionId, CaptureQualityOptions.Default, cancellationToken);

    public async Task<CaptureStartResult> StartAsync(CaptureTarget target, int requesterSessionId, CaptureQualityOptions quality, CancellationToken cancellationToken)
    {
        if (requesterSessionId != _currentSessionId)
            return CaptureStartResult.Fail("session-mismatch", "O processo/janela pertence a outra sessão de usuário.");

        // Ver comentário em _pendingTeardown: espera qualquer desmonte
        // (StopAsync ou falha de um StartAsync anterior) realmente terminar
        // de soltar os recursos nativos antes de tentar criar uma nova
        // captura — mesmo já com IsCapturing=false.
        await _pendingTeardown.ConfigureAwait(false);

        long myGeneration;
        lock (_lock)
        {
            if (IsCapturing)
            {
                return CaptureStartResult.Fail("already-capturing", "Já existe uma captura em andamento. Pare-a antes de iniciar outra.");
            }
            myGeneration = ++_generation;
            _activeGeneration = myGeneration;
            IsCapturing = true;
            _activeProcessId = target.ProcessId;
            _audioAvailable = false;
            _lastAudioLevelPublishedAt = 0;
        }

        Emit(CaptureLifecycleState.Starting, target.ProcessId, 0, null);

        // Janela: inclui somente a árvore do aplicativo. Tela inteira: inclui
        // o sistema, mas EXCLUI a árvore do WebView2 (áudio da call); ver ScreenAudioExclusionProcessId.
        IProcessLoopbackAudioEngine? audio = _audioEngineFactory();
        var video = _videoEngineFactory();
        string? audioWarning = null;
        try
        {
            if (audio is not null) WireAudio(audio, target, myGeneration, restartsLeft: MaxAudioRestarts);
            video.FrameCaptured += (_, frame) => { if (IsActiveGeneration(myGeneration)) FrameCaptured?.Invoke(this, frame); };
            video.RateMeasured += (_, rate) => { if (IsActiveGeneration(myGeneration)) RateMeasured?.Invoke(this, rate); };
            video.StoppedUnexpectedly += (_, reason) =>
            {
                _ = HandleUnexpectedStopAsync(myGeneration, DescribeStopReason(reason));
            };

            try
            {
                await video.StartAsync(target.WindowHandle, target.Kind, quality, cancellationToken).ConfigureAwait(false);
            }
            catch (NotSupportedException ex)
            {
                if (audio is not null) await audio.StopAsync().ConfigureAwait(false);
                throw new CaptureUnsupportedException(ex.Message, ex);
            }

            if (audio is not null)
            {
                try
                {
                    var activation = target.Kind == CaptureTargetKind.Window
                        ? LoopbackActivationParams.ForProcessTree(target.ProcessId)
                        : LoopbackActivationParams.ExcludingProcessTree(ScreenAudioExclusionProcessId());
                    await audio.StartAsync(activation, cancellationToken).ConfigureAwait(false);
                    _audioAvailable = true;
                    _activeAudioActivation = activation;
                }
                catch (Exception ex)
                {
                    audioWarning = ex is PlatformNotSupportedException
                        ? "O áudio desta transmissão não é compatível com esta versão do Windows; o vídeo continua normalmente."
                        : "O Windows não liberou o áudio desta fonte; o vídeo continua normalmente.";
                    await audio.DisposeAsync().ConfigureAwait(false);
                    audio = null;
                    _audioAvailable = false;
                }
            }

            var superseded = false;
            lock (_lock)
            {
                if (_activeGeneration != myGeneration)
                {
                    // Um stop concorrente já venceu a corrida antes de terminarmos de subir os engines.
                    superseded = true;
                }
                else
                {
                    _audioEngine = audio;
                    _videoEngine = video;
                }
            }
            if (superseded)
            {
                var teardown = DisposeEnginesAsync(audio, video);
                _pendingTeardown = teardown;
                await teardown.ConfigureAwait(false);
                return CaptureStartResult.Fail("superseded", "A captura foi interrompida antes de terminar de iniciar.");
            }

            Emit(CaptureLifecycleState.Capturing, target.ProcessId, 0, audioWarning, _audioAvailable);
            return CaptureStartResult.Ok(_audioAvailable, audioWarning);
        }
        catch (Exception ex)
        {
            lock (_lock)
            {
                if (_activeGeneration == myGeneration) { IsCapturing = false; _activeGeneration = -1; _activeProcessId = null; _audioAvailable = false; }
            }
            var teardown = DisposeEnginesAsync(audio, video);
            _pendingTeardown = teardown;
            await teardown.ConfigureAwait(false);
            var code = ex is CaptureUnsupportedException ? "unsupported" : "capture-start-failed";
            var message = ex is CaptureUnsupportedException
                ? ex.Message
                : "Não foi possível iniciar a captura deste jogo. Ele pode estar usando tela cheia exclusiva, anti-cheat ou proteção de conteúdo.";
            Emit(CaptureLifecycleState.Failed, target.ProcessId, 0, message);
            return CaptureStartResult.Fail(code, message);
        }
    }

    public async Task StopAsync(long? expectedGeneration = null, string? reason = null)
    {
        IProcessLoopbackAudioEngine? audio;
        IWindowVideoCaptureEngine? video;
        int? processId;
        lock (_lock)
        {
            if (!IsCapturing) return;
            if (expectedGeneration is not null && expectedGeneration != _activeGeneration)
                return; // parada atrasada de uma geração já substituída: no-op.
            audio = _audioEngine;
            video = _videoEngine;
            processId = _activeProcessId;
            IsCapturing = false;
            _activeGeneration = -1;
            _activeProcessId = null;
            _audioAvailable = false;
            _audioEngine = null;
            _videoEngine = null;
            _activeAudioActivation = null;
        }

        var teardown = DisposeEnginesAsync(audio, video);
        _pendingTeardown = teardown;
        await teardown.ConfigureAwait(false);
        Emit(CaptureLifecycleState.Idle, processId, 0, reason, audioAvailable: false);
    }

    private static async Task DisposeEnginesAsync(IProcessLoopbackAudioEngine? audio, IWindowVideoCaptureEngine? video)
    {
        if (audio is not null) await audio.DisposeAsync().ConfigureAwait(false);
        if (video is not null) await video.DisposeAsync().ConfigureAwait(false);
    }

    private void WireAudio(IProcessLoopbackAudioEngine audio, CaptureTarget target, long generation, int restartsLeft)
    {
        if (target.Kind == CaptureTargetKind.Window)
            audio.TargetProcessExited += (_, _) => _ = HandleUnexpectedStopAsync(generation, "processo do jogo foi encerrado");
        audio.AudioLevelChanged += (_, level) =>
        {
            if (!IsActiveGeneration(generation)) return;
            var now = Stopwatch.GetTimestamp();
            var previous = Interlocked.Read(ref _lastAudioLevelPublishedAt);
            if (previous != 0 && Stopwatch.GetElapsedTime(previous, now) < TimeSpan.FromMilliseconds(100)) return;
            Interlocked.Exchange(ref _lastAudioLevelPublishedAt, now);
            Emit(CaptureLifecycleState.Capturing, target.ProcessId, level, null, audioAvailable: true);
        };
        audio.SamplesCaptured += (_, samples) => { if (IsActiveGeneration(generation)) SamplesCaptured?.Invoke(this, samples); };
        audio.AudioGlitched += (_, _) => { if (IsActiveGeneration(generation)) AudioGlitched?.Invoke(this, EventArgs.Empty); };
        audio.CaptureFailed += (_, _) => _ = RestartAudioAsync(audio, target, generation, restartsLeft);
    }

    /// <summary>
    /// O áudio parou sozinho (ex.: o dispositivo de som mudou) com o vídeo ainda no ar: descarta o motor morto e
    /// sobe outro com a mesma ativação. Antes o loop morria calado e a transmissão seguia muda sem nenhum aviso.
    /// Esgotadas as tentativas, avisa a página (audioAvailable=false + motivo) e o vídeo continua.
    /// </summary>
    internal async Task RestartAudioAsync(IProcessLoopbackAudioEngine failed, CaptureTarget target, long generation, int restartsLeft)
    {
        LoopbackActivationParams? activation;
        lock (_lock)
        {
            if (_activeGeneration != generation || !ReferenceEquals(_audioEngine, failed)) return;
            _audioEngine = null;
            activation = _activeAudioActivation;
        }
        await failed.DisposeAsync().ConfigureAwait(false);

        for (var attempt = 0; activation is not null && attempt < restartsLeft; attempt++)
        {
            await Task.Delay(AudioRestartDelay).ConfigureAwait(false);
            if (!IsActiveGeneration(generation)) return;
            var next = _audioEngineFactory();
            if (next is null) break;
            WireAudio(next, target, generation, restartsLeft - attempt - 1);
            try
            {
                await next.StartAsync(activation.Value, CancellationToken.None).ConfigureAwait(false);
            }
            catch (Exception)
            {
                await next.DisposeAsync().ConfigureAwait(false);
                continue; // dispositivo ainda trocando: tenta de novo depois da espera
            }
            var adopted = false;
            lock (_lock)
            {
                if (_activeGeneration == generation) { _audioEngine = next; _audioAvailable = true; adopted = true; }
            }
            if (!adopted) { await next.DisposeAsync().ConfigureAwait(false); return; }
            return;
        }

        lock (_lock)
        {
            if (_activeGeneration != generation) return;
            _audioAvailable = false;
        }
        Emit(CaptureLifecycleState.Capturing, target.ProcessId, 0, "O áudio desta transmissão parou (o dispositivo de som mudou?); o vídeo continua normalmente.", audioAvailable: false);
    }

    /// <summary>
    /// Raiz da árvore excluída do áudio da tela inteira: só o navegador do WebView2, onde tocam as vozes da chamada.
    /// Excluir a árvore do Dispeak.exe (como antes de 2026-11-11) calava também tudo o que o app abriu: o navegador
    /// padrão aberto por um link do chat, quando ainda não estava rodando, nasce filho do Dispeak.exe e a transmissão
    /// saía sem o som dele, sem aviso. O Dispeak.exe em si não toca som. Sem o PID do WebView2, mantém a exclusão
    /// ampla: nunca retransmitir a chamada vem antes.
    /// </summary>
    private int ScreenAudioExclusionProcessId() => _callAudioProcessId > 0 ? _callAudioProcessId : Environment.ProcessId;

    public long? CurrentGeneration { get { lock (_lock) return IsCapturing ? _activeGeneration : null; } }

    private bool IsActiveGeneration(long generation) { lock (_lock) return _activeGeneration == generation; }

    private async Task HandleUnexpectedStopAsync(long generation, string reason)
    {
        if (!IsActiveGeneration(generation)) return;
        await StopAsync(generation, reason).ConfigureAwait(false);
    }

    private static string DescribeStopReason(WindowCaptureStopReason reason) => reason switch
    {
        WindowCaptureStopReason.WindowClosed => "a janela do jogo foi fechada",
        WindowCaptureStopReason.WindowMinimized => "a janela do jogo foi minimizada",
        WindowCaptureStopReason.ProtectedContent => "o conteúdo está protegido e não pode ser capturado",
        WindowCaptureStopReason.Error => "erro inesperado na captura de vídeo",
        _ => "captura interrompida",
    };

    private void Emit(CaptureLifecycleState state, int? processId, double level, string? reason, bool? audioAvailable = null) =>
        StateChanged?.Invoke(this, new CaptureStateSnapshot(state, processId, level, reason, audioAvailable ?? _audioAvailable));

    public async ValueTask DisposeAsync() => await StopAsync().ConfigureAwait(false);
}

public sealed class CaptureUnsupportedException : Exception
{
    public CaptureUnsupportedException(string message, Exception? inner = null) : base(message, inner) { }
}

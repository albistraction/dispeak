namespace Concord.Desktop.Capture;

public sealed class CaptureStartResult
{
    public bool Success { get; init; }
    public string? ErrorCode { get; init; }
    public string? ErrorMessage { get; init; }

    public static CaptureStartResult Ok() => new() { Success = true };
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
    private readonly object _lock = new();

    private long _generation;
    private long _activeGeneration = -1;
    private IProcessLoopbackAudioEngine? _audioEngine;
    private IWindowVideoCaptureEngine? _videoEngine;
    private int? _activeProcessId;
    // IsCapturing vira false ANTES do DisposeAsync() de verdade terminar de
    // soltar o device/duplication DXGI (StopAsync e o catch de falha do
    // próprio StartAsync fazem isso, de propósito, pra liberar quem está
    // esperando o resultado). Sem rastrear esse desmonte em andamento,
    // StartAsync via IsCapturing=false e tentava duplicar o mesmo monitor
    // enquanto a sessão anterior ainda estava sendo desmontada — colisão que
    // o driver DXGI recusa com E_INVALIDARG. Rastreado à parte do _lock
    // (que é síncrono e não dá pra `await` dentro dele).
    private Task _pendingTeardown = Task.CompletedTask;

    public event EventHandler<CaptureStateSnapshot>? StateChanged;
    public event EventHandler<(string Code, string Message)>? CaptureError;
    public event EventHandler<ReadOnlyMemory<float>>? SamplesCaptured;
    public event EventHandler<VideoFrameCaptured>? FrameCaptured;

    public NativeCaptureCoordinator(
        Func<IProcessLoopbackAudioEngine> audioEngineFactory,
        Func<IWindowVideoCaptureEngine> videoEngineFactory,
        int currentSessionId)
    {
        _audioEngineFactory = audioEngineFactory;
        _videoEngineFactory = videoEngineFactory;
        _currentSessionId = currentSessionId;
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
                DebugLogRaw($"StartAsync REJEITADO (already-capturing): activeGeneration={_activeGeneration} activeProcessId={_activeProcessId}");
                return CaptureStartResult.Fail("already-capturing", "Já existe uma captura em andamento. Pare-a antes de iniciar outra.");
            }
            myGeneration = ++_generation;
            _activeGeneration = myGeneration;
            IsCapturing = true;
            _activeProcessId = target.ProcessId;
            DebugLogRaw($"StartAsync: myGeneration={myGeneration} atribuida, kind={target.Kind} handle={target.WindowHandle}");
        }

        Emit(CaptureLifecycleState.Starting, target.ProcessId, 0, null);

        // Tela inteira não tem um "processo dono" único para isolar áudio via
        // WASAPI — essas capturas são só vídeo, de propósito, em vez de cair
        // de volta para loopback global (que vazaria Discord/Windows).
        var captureAudio = target.Kind == CaptureTargetKind.Window;
        IProcessLoopbackAudioEngine? audio = captureAudio ? _audioEngineFactory() : null;
        var video = _videoEngineFactory();
        try
        {
            if (audio is not null)
            {
                audio.TargetProcessExited += (_, _) => _ = HandleUnexpectedStopAsync(myGeneration, "processo do jogo foi encerrado");
                audio.AudioLevelChanged += (_, level) => { if (IsActiveGeneration(myGeneration)) Emit(CaptureLifecycleState.Capturing, target.ProcessId, level, null); };
                audio.SamplesCaptured += (_, samples) => { if (IsActiveGeneration(myGeneration)) SamplesCaptured?.Invoke(this, samples); };
                audio.Diagnostic += (_, message) => { if (IsActiveGeneration(myGeneration)) CaptureError?.Invoke(this, ("video-diagnostic", message)); };
            }
            video.FrameCaptured += (_, frame) => { if (IsActiveGeneration(myGeneration)) FrameCaptured?.Invoke(this, frame); };
            video.StoppedUnexpectedly += (_, reason) =>
            {
                // DIAGNÓSTICO TEMPORÁRIO: isto só emitia uma mudança de estado
                // (Idle) — sem nenhuma mensagem visível, uma parada por falso
                // positivo (ex.: IsWindow/IsIconic engolindo a janela errada)
                // acontecia em silêncio total.
                if (IsActiveGeneration(myGeneration)) CaptureError?.Invoke(this, ("video-diagnostic", $"StoppedUnexpectedly: {DescribeStopReason(reason)}"));
                _ = HandleUnexpectedStopAsync(myGeneration, DescribeStopReason(reason));
            };
            video.Diagnostic += (_, message) =>
            {
                // DIAGNÓSTICO TEMPORÁRIO: log direto em arquivo, ANTES de
                // qualquer outra coisa — bypassa CaptureError/SendRaw/WebView2
                // por completo, pra saber com certeza absoluta se é isto que
                // está descartando a mensagem (geração desatualizada) ou se o
                // problema mora em outro lugar totalmente diferente.
                DebugLogRaw($"video.Diagnostic lambda: myGeneration={myGeneration} activeGeneration(agora)={CurrentGeneration} isActive={IsActiveGeneration(myGeneration)} msg={message}");
                if (IsActiveGeneration(myGeneration)) CaptureError?.Invoke(this, ("video-diagnostic", message));
            };

            if (audio is not null) await audio.StartAsync(target.ProcessId, cancellationToken).ConfigureAwait(false);
            try
            {
                await video.StartAsync(target.WindowHandle, target.Kind, quality, cancellationToken).ConfigureAwait(false);
            }
            catch (NotSupportedException ex)
            {
                if (audio is not null) await audio.StopAsync().ConfigureAwait(false);
                throw new CaptureUnsupportedException(ex.Message, ex);
            }

            var superseded = false;
            long activeGenerationSnapshot;
            lock (_lock)
            {
                activeGenerationSnapshot = _activeGeneration;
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
            DebugLogRaw($"StartAsync pos-video.StartAsync: myGeneration={myGeneration} activeGeneration={activeGenerationSnapshot} superseded={superseded}");
            if (superseded)
            {
                // DIAGNÓSTICO TEMPORÁRIO — este ramo NUNCA tinha nenhum log: uma
                // engine de vídeo já rodando (DuplicationLoop já pegando quadros
                // de verdade) ficava "superseded" bem nesta hora, e todo
                // Diagnostic dela dali em diante era descartado em silêncio pelo
                // gate de geração — exatamente o sintoma observado (StartAsync
                // termina "ok" mas nenhum log da captura em si aparece depois).
                CaptureError?.Invoke(this, ("video-diagnostic", $"StartAsync superseded: myGeneration={myGeneration} activeGeneration={activeGenerationSnapshot}"));
                var teardown = DisposeEnginesAsync(audio, video);
                _pendingTeardown = teardown;
                await teardown.ConfigureAwait(false);
                return CaptureStartResult.Fail("superseded", "A captura foi interrompida antes de terminar de iniciar.");
            }

            Emit(CaptureLifecycleState.Capturing, target.ProcessId, 0, null);
            return CaptureStartResult.Ok();
        }
        catch (Exception ex)
        {
            lock (_lock)
            {
                if (_activeGeneration == myGeneration) { IsCapturing = false; _activeGeneration = -1; _activeProcessId = null; }
            }
            var teardown = DisposeEnginesAsync(audio, video);
            _pendingTeardown = teardown;
            await teardown.ConfigureAwait(false);
            var code = ex is CaptureUnsupportedException ? "unsupported" : "capture-start-failed";
            var message = ex is CaptureUnsupportedException
                ? ex.Message
                : "Não foi possível iniciar a captura deste jogo. Ele pode estar usando tela cheia exclusiva, anti-cheat ou proteção de conteúdo.";
            // DIAGNÓSTICO TEMPORÁRIO: a mensagem genérica acima estava mascarando
            // exceções de causas completamente diferentes (ex.: uma janela comum
            // de navegador falhando com o mesmo texto de "anti-cheat/DRM"). Manda
            // o tipo/mensagem/HResult reais pelo mesmo canal de diagnóstico já
            // usado em outros pontos, sem mudar a mensagem exibida ao usuário.
            var hresult = ex is System.Runtime.InteropServices.COMException comEx
                ? $" HResult=0x{comEx.HResult:X8}"
                : $" HResult=0x{ex.HResult:X8}";
            CaptureError?.Invoke(this, ("video-diagnostic", $"StartAsync falhou de verdade: {ex.GetType().FullName} - {ex.Message}{hresult}"));
            CaptureError?.Invoke(this, (code, message));
            Emit(CaptureLifecycleState.Failed, target.ProcessId, 0, message);
            return CaptureStartResult.Fail(code, message);
        }
    }

    public async Task StopAsync(long? expectedGeneration = null)
    {
        IProcessLoopbackAudioEngine? audio;
        IWindowVideoCaptureEngine? video;
        int? processId;
        // DIAGNÓSTICO TEMPORÁRIO — NUNCA gated por IsActiveGeneration
        // (propositalmente): um stop que chega logo após um StartAsync (antes
        // da geração nova sequer ter tempo de logar algo) faz TUDO que a
        // engine de vídeo loga depois disso ser descartado em silêncio pelo
        // gate de geração dos handlers — esta linha é a única forma de saber
        // se foi isso que aconteceu.
        DebugLogRaw($"StopAsync chamado: expectedGeneration={expectedGeneration} activeGeneration={_activeGeneration} isCapturing={IsCapturing}");
        CaptureError?.Invoke(this, ("video-diagnostic", $"StopAsync chamado: expectedGeneration={expectedGeneration} activeGeneration={_activeGeneration} isCapturing={IsCapturing}"));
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
            _audioEngine = null;
            _videoEngine = null;
        }

        var teardown = DisposeEnginesAsync(audio, video);
        _pendingTeardown = teardown;
        await teardown.ConfigureAwait(false);
        Emit(CaptureLifecycleState.Idle, processId, 0, null);
    }

    private static async Task DisposeEnginesAsync(IProcessLoopbackAudioEngine? audio, IWindowVideoCaptureEngine? video)
    {
        if (audio is not null) await audio.DisposeAsync().ConfigureAwait(false);
        if (video is not null) await video.DisposeAsync().ConfigureAwait(false);
    }

    public long? CurrentGeneration { get { lock (_lock) return IsCapturing ? _activeGeneration : null; } }

    private bool IsActiveGeneration(long generation) { lock (_lock) return _activeGeneration == generation; }

    private async Task HandleUnexpectedStopAsync(long generation, string reason)
    {
        // DIAGNÓSTICO TEMPORÁRIO — ver StopAsync, mesmo motivo (nunca gated
        // por IsActiveGeneration).
        DebugLogRaw($"HandleUnexpectedStopAsync chamado: generation={generation} activeGeneration={_activeGeneration} reason={reason}");
        CaptureError?.Invoke(this, ("video-diagnostic", $"HandleUnexpectedStopAsync chamado: generation={generation} activeGeneration={_activeGeneration} reason={reason}"));
        if (!IsActiveGeneration(generation)) return;
        await StopAsync(generation).ConfigureAwait(false);
        Emit(CaptureLifecycleState.Idle, null, 0, reason);
    }

    // DIAGNÓSTICO TEMPORÁRIO — canal em arquivo, independente de CaptureError/
    // SendRaw/WebView2, pra descartar de vez qualquer suspeita na cadeia de
    // eventos (ver o mesmo padrão em WgcWindowVideoCaptureEngine.DebugLog).
    private static void DebugLogRaw(string message)
    {
        try
        {
            var path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "concord-capture-debug.log");
            System.IO.File.AppendAllText(path, $"{DateTime.Now:HH:mm:ss.fff} [tid={Environment.CurrentManagedThreadId}] [coordinator] {message}\n");
        }
        catch { }
    }

    private static string DescribeStopReason(WindowCaptureStopReason reason) => reason switch
    {
        WindowCaptureStopReason.WindowClosed => "a janela do jogo foi fechada",
        WindowCaptureStopReason.WindowMinimized => "a janela do jogo foi minimizada",
        WindowCaptureStopReason.ProtectedContent => "o conteúdo está protegido e não pode ser capturado",
        WindowCaptureStopReason.Error => "erro inesperado na captura de vídeo",
        _ => "captura interrompida",
    };

    private void Emit(CaptureLifecycleState state, int? processId, double level, string? reason) =>
        StateChanged?.Invoke(this, new CaptureStateSnapshot(state, processId, level, reason));

    public async ValueTask DisposeAsync() => await StopAsync().ConfigureAwait(false);
}

public sealed class CaptureUnsupportedException : Exception
{
    public CaptureUnsupportedException(string message, Exception? inner = null) : base(message, inner) { }
}

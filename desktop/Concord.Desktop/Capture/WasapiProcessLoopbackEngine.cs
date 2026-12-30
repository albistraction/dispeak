using System.Diagnostics;
using System.Buffers;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Concord.Desktop.Capture.Interop;

namespace Concord.Desktop.Capture;

/// <summary>
/// Captura só o áudio de um processo (e sua árvore de filhos) via
/// ActivateAudioInterfaceAsync + AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
/// disponível a partir do Windows 10 build 20348. Nunca abre o dispositivo de
/// render padrão nem qualquer variante "loopback global" — só existe o
/// caminho por processo. Sem supressão de ruído, AGC ou gate: o áudio do jogo
/// sai bit-exato (após a conversão de formato) do que o processo está tocando.
/// </summary>
public sealed class WasapiProcessLoopbackEngine : IProcessLoopbackAudioEngine
{
    public const int MinimumBuildNumber = 20348;

    private CancellationTokenSource? _captureLoopCts;
    private Task? _captureLoopTask;
    private IAudioClient? _audioClient;
    private IAudioCaptureClient? _captureClient;
    private Process? _watchedProcess;
    private EventWaitHandle? _sampleReadyEvent;
    private volatile bool _isCapturing;

    public event EventHandler? TargetProcessExited;
    public event EventHandler<double>? AudioLevelChanged;
    public event EventHandler<ReadOnlyMemory<float>>? SamplesCaptured;
    public event EventHandler? AudioGlitched;
    public event EventHandler<string>? Diagnostic;
    public event EventHandler<string>? CaptureFailed;

    /// <summary>Sem pacote nesse tempo o loop consulta o cliente mesmo assim: um dispositivo invalidado nunca mais
    /// sinaliza o evento, e sem isto o loop ficava parado para sempre, mudo e sem erro.</summary>
    private const int PacketWaitTimeoutMs = 2000;

    public bool IsCapturing => _isCapturing;

    public static bool IsSupportedByOs() =>
        Environment.OSVersion.Platform == PlatformID.Win32NT && Environment.OSVersion.Version.Build >= MinimumBuildNumber;

    [SupportedOSPlatform("windows10.0.20348")]
    public async Task StartAsync(LoopbackActivationParams activationParams, CancellationToken cancellationToken)
    {
        if (!IsSupportedByOs())
            throw new PlatformNotSupportedException("Captura de áudio por processo exige Windows 10 build 20348 ou superior.");
        if (_isCapturing) throw new InvalidOperationException("Esta instância já está capturando.");

        var processId = activationParams.TargetProcessId;
        Diagnostic?.Invoke(this, $"audio.StartAsync: ativando process loopback pid={processId} mode={activationParams.Mode}");
        var audioClientObject = await ActivateProcessLoopbackAsync(activationParams, msg => Diagnostic?.Invoke(this, msg)).ConfigureAwait(false);
        _audioClient = audioClientObject;
        Diagnostic?.Invoke(this, "audio.StartAsync: activation concluída, chamando Initialize");

        // O IAudioClient do device virtual de process loopback NÃO implementa
        // GetMixFormat/IsFormatSupported (retornam E_NOTIMPL) — era exatamente
        // o "capture-start-failed" mascarado que a captura de janela sempre
        // deu, nunca a de tela (que não usa este caminho de áudio por
        // processo). A amostra oficial da Microsoft (ApplicationLoopback)
        // contorna isso informando um formato fixo na mão em vez de perguntar
        // ao device, junto com AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM pro WASAPI
        // converter sozinho entre esse formato e o que o motor de áudio
        // realmente usa por baixo.
        // Pede diretamente o formato consumido pelo AudioWorklet/WebRTC. O
        // motor do Windows faz a conversão uma vez; a versão anterior pedia
        // PCM16/44,1 kHz e depois convertia tudo outra vez em C#.
        var mixFormat = WAVEFORMATEX.Float32(48_000, 2);
        var hr = _audioClient.Initialize(
            WasapiNativeMethods.AUDCLNT_SHAREMODE_SHARED,
            WasapiNativeMethods.AUDCLNT_STREAMFLAGS_LOOPBACK | WasapiNativeMethods.AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | WasapiNativeMethods.AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
            hnsBufferDuration: 2_000_000, // 200ms, folgado o bastante para não estourar sob variação de agendamento
            hnsPeriodicity: 0,
            format: ref mixFormat,
            audioSessionGuid: IntPtr.Zero);
        Diagnostic?.Invoke(this, $"audio.StartAsync: Initialize retornou hr=0x{hr:X8}");
        Marshal.ThrowExceptionForHR(hr);

        hr = _audioClient.GetService(WasapiNativeMethods.IID_IAudioCaptureClient, out var captureClientPtr);
        Diagnostic?.Invoke(this, $"audio.StartAsync: GetService retornou hr=0x{hr:X8}");
        Marshal.ThrowExceptionForHR(hr);
        _captureClient = (IAudioCaptureClient)Marshal.GetObjectForIUnknown(captureClientPtr);

        _sampleReadyEvent = new EventWaitHandle(false, EventResetMode.AutoReset);
        hr = _audioClient.SetEventHandle(_sampleReadyEvent.SafeWaitHandle.DangerousGetHandle());
        Marshal.ThrowExceptionForHR(hr);

        try
        {
            _watchedProcess = Process.GetProcessById(processId);
            _watchedProcess.EnableRaisingEvents = true;
            _watchedProcess.Exited += OnWatchedProcessExited;
        }
        catch (ArgumentException)
        {
            // processo já saiu entre a enumeração e o start — a captura falha adiante, no Start() do IAudioClient.
        }

        hr = _audioClient.Start();
        Marshal.ThrowExceptionForHR(hr);

        _isCapturing = true;
        _captureLoopCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        _captureLoopTask = Task.Run(() => CaptureLoop(_audioClient, _captureClient, mixFormat, _sampleReadyEvent, _captureLoopCts.Token));
    }

    public async Task StopAsync()
    {
        // Também limpa uma inicialização parcial. Antes, qualquer falha entre
        // ActivateAudioInterfaceAsync e IAudioClient.Start deixava objetos COM
        // e o event handle vivos porque _isCapturing ainda era false.
        if (!_isCapturing && _audioClient is null && _captureClient is null && _sampleReadyEvent is null) return;
        _isCapturing = false;

        if (_watchedProcess is not null)
        {
            _watchedProcess.Exited -= OnWatchedProcessExited;
            _watchedProcess.Dispose();
            _watchedProcess = null;
        }

        _captureLoopCts?.Cancel();
        if (_captureLoopTask is not null)
        {
            try { await _captureLoopTask.ConfigureAwait(false); } catch (OperationCanceledException) { }
        }
        _captureLoopCts?.Dispose();
        _captureLoopCts = null;
        _captureLoopTask = null;

        try { _audioClient?.Stop(); } catch (COMException) { }

        _sampleReadyEvent?.Dispose();
        _sampleReadyEvent = null;

        if (_captureClient is not null) { Marshal.ReleaseComObject(_captureClient); _captureClient = null; }
        if (_audioClient is not null) { Marshal.ReleaseComObject(_audioClient); _audioClient = null; }
    }

    public async ValueTask DisposeAsync() => await StopAsync().ConfigureAwait(false);

    private void OnWatchedProcessExited(object? sender, EventArgs e) => TargetProcessExited?.Invoke(this, EventArgs.Empty);

    private void CaptureLoop(IAudioClient audioClient, IAudioCaptureClient captureClient, WAVEFORMATEX format, EventWaitHandle sampleReadyEvent, CancellationToken token)
    {
        string? failure;
        try { failure = PumpPackets(captureClient, format, sampleReadyEvent, token); }
        catch (Exception ex)
        {
            // Antes qualquer exceção aqui (COM, ou de um assinante) matava a Task sem ninguém observar: áudio mudo, sem aviso.
            failure = $"{ex.GetType().Name} 0x{ex.HResult:X8}";
        }
        // Parar de propósito (StopAsync cancela o token) não é falha; o resto avisa em vez de morrer calado.
        if (failure is null || token.IsCancellationRequested) return;
        _isCapturing = false;
        Diagnostic?.Invoke(this, $"audio.CaptureLoop: captura parou sozinha — {failure}");
        CaptureFailed?.Invoke(this, failure);
    }

    /// <summary>Lê pacotes até o token cancelar (devolve null) ou o WASAPI falhar (devolve o motivo).</summary>
    private string? PumpPackets(IAudioCaptureClient captureClient, WAVEFORMATEX format, EventWaitHandle sampleReadyEvent, CancellationToken token)
    {
        var sourceChannels = format.nChannels;
        var sourceSampleRate = (int)format.nSamplesPerSec;
        var bytesPerSample = format.wBitsPerSample / 8;

        var firstPacket = true; // o primeiro pacote costuma vir marcado como descontínuo sem ser falha
        var waitHandles = new WaitHandle[] { sampleReadyEvent, token.WaitHandle };
        while (!token.IsCancellationRequested)
        {
            var signaled = WaitHandle.WaitAny(waitHandles, PacketWaitTimeoutMs);
            if (signaled == 1) return null;
            int hr = captureClient.GetNextPacketSize(out var framesAvailable);
            if (hr < 0) return $"GetNextPacketSize hr=0x{hr:X8}";
            while (framesAvailable > 0)
            {
                hr = captureClient.GetBuffer(out var dataPointer, out var numFrames, out var flags, out _, out _);
                if (hr < 0) return $"GetBuffer hr=0x{hr:X8}";

                try
                {
                    if (!firstPacket && (flags & WasapiNativeMethods.AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY) != 0) AudioGlitched?.Invoke(this, EventArgs.Empty);
                    firstPacket = false;
                    if (numFrames > 0)
                    {
                        var sampleCount = (int)numFrames * sourceChannels;
                        var sourceSamples = ArrayPool<float>.Shared.Rent(sampleCount);
                        try
                        {
                            if ((flags & WasapiNativeMethods.AUDCLNT_BUFFERFLAGS_SILENT) != 0)
                            {
                                // Silêncio também é publicado: pular o pacote esvaziava a fila da página a cada pausa do som.
                                Array.Clear(sourceSamples, 0, sampleCount);
                            }
                            else if (bytesPerSample == 4)
                            {
                                Marshal.Copy(dataPointer, sourceSamples, 0, sampleCount);
                            }
                            else
                            {
                                var pcm16 = ArrayPool<short>.Shared.Rent(sampleCount);
                                try
                                {
                                    Marshal.Copy(dataPointer, pcm16, 0, sampleCount);
                                    for (var i = 0; i < sampleCount; i++) sourceSamples[i] = pcm16[i] / 32768f;
                                }
                                finally { ArrayPool<short>.Shared.Return(pcm16); }
                            }

                            var source = sourceSamples.AsMemory(0, sampleCount);
                            if (sourceChannels == AudioFormatConverter.TargetChannels && sourceSampleRate == AudioFormatConverter.TargetSampleRate)
                            {
                                // Os assinantes copiam o lote sincronamente para
                                // o ring buffer; ele pode voltar ao pool logo após.
                                SamplesCaptured?.Invoke(this, source);
                                AudioLevelChanged?.Invoke(this, AudioFormatConverter.RootMeanSquare(source.Span));
                            }
                            else
                            {
                                var converted = AudioFormatConverter.Convert(source.Span, sourceChannels, sourceSampleRate);
                                SamplesCaptured?.Invoke(this, converted);
                                AudioLevelChanged?.Invoke(this, AudioFormatConverter.RootMeanSquare(converted));
                            }
                        }
                        finally { ArrayPool<float>.Shared.Return(sourceSamples); }
                    }
                }
                finally { captureClient.ReleaseBuffer(numFrames); }
                hr = captureClient.GetNextPacketSize(out framesAvailable);
                if (hr < 0) return $"GetNextPacketSize hr=0x{hr:X8}";
            }
        }
        return null;
    }

    private static Task<IAudioClient> ActivateProcessLoopbackAsync(LoopbackActivationParams activationParams, Action<string> diagnostic)
    {
        var tcs = new TaskCompletionSource<IAudioClient>(TaskCreationOptions.RunContinuationsAsynchronously);
        var handler = new ActivationCompletionHandler(tcs, diagnostic);

        var nativeParams = new AUDIOCLIENT_ACTIVATION_PARAMS
        {
            ActivationType = AUDIOCLIENT_ACTIVATION_TYPE.AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
            ProcessLoopbackParams = new AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS
            {
                TargetProcessId = (uint)activationParams.TargetProcessId,
                ProcessLoopbackMode = activationParams.Mode == ProcessLoopbackMode.IncludeTargetProcessTree
                    ? PROCESS_LOOPBACK_MODE.PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE
                    : PROCESS_LOOPBACK_MODE.PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
            },
        };

        var paramsPtr = Marshal.AllocHGlobal(Marshal.SizeOf<AUDIOCLIENT_ACTIVATION_PARAMS>());
        var propVariantPtr = Marshal.AllocHGlobal(Marshal.SizeOf<PROPVARIANT_BLOB>());
        try
        {
            Marshal.StructureToPtr(nativeParams, paramsPtr, false);
            var propVariant = new PROPVARIANT_BLOB
            {
                vt = 65, // VT_BLOB
                cbSize = (uint)Marshal.SizeOf<AUDIOCLIENT_ACTIVATION_PARAMS>(),
                pBlobData = paramsPtr,
            };
            Marshal.StructureToPtr(propVariant, propVariantPtr, false);

            diagnostic("audio.StartAsync: chamando ActivateAudioInterfaceAsync (PreserveSig=false — se o HR nativo for falha, lança AQUI, síncrono, antes de qualquer callback)");
            WasapiNativeMethods.ActivateAudioInterfaceAsync(
                WasapiNativeMethods.VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
                WasapiNativeMethods.IID_IAudioClient,
                propVariantPtr,
                handler,
                out _);
            diagnostic("audio.StartAsync: ActivateAudioInterfaceAsync retornou sem lançar, aguardando callback");
        }
        finally
        {
            // A operação assíncrona copia o que precisa antes de retornar deste
            // método (ActivateAudioInterfaceAsync recebe o PROPVARIANT por
            // valor no contrato COM); seguro liberar aqui.
            Marshal.FreeHGlobal(propVariantPtr);
            Marshal.FreeHGlobal(paramsPtr);
        }

        return tcs.Task;
    }

    [ClassInterface(ClassInterfaceType.None)]
    private sealed class ActivationCompletionHandler : IActivateAudioInterfaceCompletionHandler, IAgileObject
    {
        private readonly TaskCompletionSource<IAudioClient> _tcs;
        private readonly Action<string> _diagnostic;

        public ActivationCompletionHandler(TaskCompletionSource<IAudioClient> tcs, Action<string> diagnostic)
        {
            _tcs = tcs;
            _diagnostic = diagnostic;
        }

        public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation activateOperation)
        {
            try
            {
                activateOperation.GetActivateResult(out var hr, out var activatedInterface);
                _diagnostic($"audio.StartAsync: ActivateCompleted callback disparou, GetActivateResult hr=0x{hr:X8}");
                if (hr < 0) { _tcs.TrySetException(Marshal.GetExceptionForHR(hr) ?? new COMException("Falha ao ativar loopback por processo.", hr)); return; }
                _tcs.TrySetResult((IAudioClient)activatedInterface);
            }
            catch (Exception ex)
            {
                _diagnostic($"audio.StartAsync: ActivateCompleted EXCEÇÃO ao ler resultado: {ex.GetType().Name} - {ex.Message}");
                _tcs.TrySetException(ex);
            }
        }
    }
}

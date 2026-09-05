using System.Text.Json;
using Concord.Desktop.Capture;
using Concord.Desktop.Security;
using Concord.Desktop.Updates;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.Bridge;

/// <summary>
/// Único ponto de entrada/saída de mensagens nativas. Toda mensagem que chega
/// passa, nesta ordem: (1) origem do frame remetente == <see cref="TrustedOriginPolicy"/>,
/// (2) <see cref="NativeMessageValidator"/> (tamanho, JSON, tipo, campos),
/// (3) rate limit. Só depois disso ela toca <see cref="ProcessEnumerator"/> ou
/// <see cref="NativeCaptureCoordinator"/>. Mensagens nativa→web (capabilities,
/// capture.state, capture.error, update.*) são sempre <c>PostWebMessageAsJson</c>,
/// nunca <c>ExecuteScriptAsync</c> com string interpolada.
/// </summary>
public sealed class WebViewMessageBridge : IDisposable
{
    // Todo DTO nativo→web (CaptureSourceDto, CaptureErrorDto, ...) é um record
    // com propriedades PascalCase (convenção C#), mas o lado web inteiro lê
    // camelCase (source.kind, error.message...). Sem isto, o padrão do
    // System.Text.Json serializa exatamente "Kind"/"Message"/etc. — a mensagem
    // chega, o array tem o tamanho certo, mas cada campo lido pelo JS dá
    // undefined, silenciosamente (nunca lançou, nunca foi um erro visível).
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly CoreWebView2 _core;
    private readonly TrustedOriginPolicy _originPolicy;
    private readonly NativeCaptureCoordinator _coordinator;
    private readonly ProcessEnumerator _processEnumerator;
    private readonly NativeMessageRateLimiter _rateLimiter = new();
    private readonly int _sessionId;
    private readonly string _appVersion;
    private readonly DesktopUpdateService _updateService;

    /// <summary>Nome + avatar do servidor/sala ativo, para a barra de título customizada.</summary>
    public event EventHandler<ShellServerContextRequest>? ServerContextChanged;

    public WebViewMessageBridge(
        CoreWebView2 core,
        TrustedOriginPolicy originPolicy,
        NativeCaptureCoordinator coordinator,
        ProcessEnumerator processEnumerator,
        DesktopUpdateService updateService,
        int sessionId,
        string appVersion)
    {
        _core = core;
        _originPolicy = originPolicy;
        _coordinator = coordinator;
        _processEnumerator = processEnumerator;
        _updateService = updateService;
        _sessionId = sessionId;
        _appVersion = appVersion;

        _core.WebMessageReceived += OnWebMessageReceived;
        _coordinator.StateChanged += OnCaptureStateChanged;
        _coordinator.CaptureError += OnCaptureError;
        _updateService.FrontendUpdateAvailable += (_, _) => Send(NativeMessageType.UpdateAvailable, new UpdateAvailableDto(_updateService.LatestFrontendVersion ?? "", false));
        _updateService.NativeUpdateAvailable += (_, manifest) => Send(NativeMessageType.UpdateAvailable, new UpdateAvailableDto(manifest.Version, manifest.Mandatory));
        _updateService.NativeUpdateReady += (_, manifest) => Send(NativeMessageType.UpdateReady, new UpdateReadyDto(manifest.Version));
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!_originPolicy.IsTrusted(e.Source)) return;

        var result = NativeMessageValidator.Validate(e.WebMessageAsJson);
        if (!result.IsValid) return;
        if (!_rateLimiter.TryConsume(result.Type)) return;

        try
        {
            switch (result.Type)
            {
                case NativeMessageType.NativeReady:
                    Send(NativeMessageType.NativeCapabilities, new NativeCapabilitiesDto(
                        _appVersion,
                        Environment.OSVersion.VersionString,
                        ProcessLoopbackSupported: WasapiProcessLoopbackEngine.IsSupportedByOs(),
                        WindowCaptureSupported: WgcWindowVideoCaptureEngine.IsSupportedByOs(),
                        DevToolsEnabled: Configuration.DesktopEnvironment.DevToolsEnabled));
                    break;

                case NativeMessageType.CaptureListProcesses:
                    var targets = _processEnumerator.ListCaptureTargets();
                    // Diagnóstico vai NA MESMA mensagem que resolve a Promise do lado
                    // web (não como um capture.error separado) — um erro separado podia
                    // chegar e depois ser pisado pelo timeout genérico de 5s do lado
                    // web antes de alguém ler a tela, escondendo o motivo real.
                    SendRaw(NativeMessageType.CaptureListProcesses, JsonSerializer.SerializeToElement(new
                    {
                        sources = targets.Select(t => new CaptureSourceDto(
                            t.Kind == CaptureTargetKind.Screen ? "screen" : "window",
                            t.ProcessId, t.WindowHandle, t.ProcessName, t.WindowTitle,
                            t.IconPng is null ? null : Convert.ToBase64String(t.IconPng),
                            t.ThumbnailPng is null ? null : Convert.ToBase64String(t.ThumbnailPng))),
                        diagnostic = _processEnumerator.LastEnumerationDiagnostic,
                    }, JsonOptions));
                    break;

                case NativeMessageType.CaptureStart:
                    _ = HandleCaptureStartAsync(result.CaptureStart!, targetsHint: null);
                    break;

                case NativeMessageType.CaptureStop:
                    _ = _coordinator.StopAsync();
                    break;

                case NativeMessageType.ShellServerContext:
                    ServerContextChanged?.Invoke(this, result.ShellServerContext!);
                    break;
            }
        }
        catch (Exception ex)
        {
            // Uma exceção não tratada aqui saindo do event handler do
            // WebView2 (chamado pelo próprio COM da WebView2, fora da nossa
            // pilha) simplesmente some — a Promise do lado web nunca resolve
            // nem rejeita até estourar o timeout genérico de 5s, sem pista
            // nenhuma do que realmente aconteceu. Sempre devolve o motivo
            // real pro lado web em vez de deixar isso acontecer.
            Send(NativeMessageType.CaptureError, new CaptureErrorDto("native-error", $"{result.Type}: {ex.GetType().Name} — {ex.Message}"));
        }
    }

    private async Task HandleCaptureStartAsync(CaptureStartRequest request, IReadOnlyList<CaptureTarget>? targetsHint)
    {
        // Nunca confia no PID/handle "crus" do JS: recalcula a lista de janelas
        // visíveis da sessão atual agora mesmo e só aceita se o pedido bater
        // com uma entrada real dela. Isso fecha a rota de um JS comprometido
        // pedir um processo invisível, de outra sessão, ou que nunca existiu.
        var requestedKind = request.Kind == "screen" ? CaptureTargetKind.Screen : CaptureTargetKind.Window;
        var targets = targetsHint ?? _processEnumerator.ListCaptureTargets();
        var target = targets.FirstOrDefault(t =>
            t.Kind == requestedKind && t.WindowHandle == request.WindowHandle &&
            (requestedKind == CaptureTargetKind.Screen || t.ProcessId == request.ProcessId));

        if (target is null)
        {
            Send(NativeMessageType.CaptureError, new CaptureErrorDto("invalid-target", "O processo/janela escolhido não está mais na lista de janelas capturáveis. Atualize a lista e tente de novo."));
            return;
        }

        var quality = CaptureQualityOptions.Clamp(QualityLabelToLongestDimension(request.Quality), request.Fps);
        await _coordinator.StartAsync(target, _sessionId, quality, CancellationToken.None).ConfigureAwait(false);
    }

    private static int QualityLabelToLongestDimension(int qualityLabel) => qualityLabel switch
    {
        480 => 854,
        720 => 1280,
        _ => 1920,
    };

    private void OnCaptureStateChanged(object? sender, CaptureStateSnapshot snapshot) =>
        Send(NativeMessageType.CaptureState, new CaptureStateDto(snapshot.State.ToString(), snapshot.ProcessId, snapshot.AudioLevel, snapshot.Reason));

    private void OnCaptureError(object? sender, (string Code, string Message) error) =>
        Send(NativeMessageType.CaptureError, new CaptureErrorDto(error.Code, error.Message));

    private void Send<T>(NativeMessageType type, T payload) => SendRaw(type, JsonSerializer.SerializeToElement(payload, JsonOptions));

    private void SendRaw(NativeMessageType type, JsonElement payload)
    {
        // Eventos de captura (CaptureError/CaptureState) podem vir agora de
        // uma worker thread do WGC (CreateFreeThreaded), não só da UI —
        // PostWebMessageAsJson é uma API do CoreWebView2 e exige rodar na
        // thread dona do WebView2, senão falha calada.
        var dispatcher = System.Windows.Application.Current?.Dispatcher;
        var onUiThread = dispatcher is null || dispatcher.CheckAccess();
        // DIAGNÓSTICO TEMPORÁRIO: mensagens vindas da worker thread da
        // Desktop Duplication (Task.Run) pareciam desaparecer sem deixar
        // rastro — loga TODA tentativa vinda de fora da UI thread, sucesso ou
        // falha, pra saber se Dispatcher.Invoke sequer chega a rodar.
        if (!onUiThread)
        {
            DebugLogStatic($"SendRaw fora da UI thread: type={type}, chamando Dispatcher.Invoke");
            dispatcher!.Invoke(() => SendRawOnUiThread(type, payload));
            DebugLogStatic($"SendRaw: Dispatcher.Invoke retornou pra type={type}");
            return;
        }
        SendRawOnUiThread(type, payload);
    }

    private void SendRawOnUiThread(NativeMessageType type, JsonElement payload)
    {
        var envelope = new { type = NativeMessageTypeNames.ToWireName(type), payload };
        try
        {
            _core.PostWebMessageAsJson(JsonSerializer.Serialize(envelope, JsonOptions));
            if (type == NativeMessageType.CaptureError) DebugLogStatic($"SendRawOnUiThread: PostWebMessageAsJson OK pra type={type}");
        }
        catch (ObjectDisposedException) { }
        catch (InvalidOperationException ex)
        {
            // DIAGNÓSTICO TEMPORÁRIO: isto engolia qualquer InvalidOperationException
            // em silêncio — log em arquivo (não pelo próprio canal que está
            // falhando, senão nunca veríamos a causa).
            DebugLogStatic($"SendRawOnUiThread EXCEÇÃO ao postar type={type}: {ex.GetType().Name} - {ex.Message}");
        }
    }

    private static void DebugLogStatic(string message)
    {
        try
        {
            var path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "concord-capture-debug.log");
            System.IO.File.AppendAllText(path, $"{DateTime.Now:HH:mm:ss.fff} [tid={Environment.CurrentManagedThreadId}] {message}\n");
        }
        catch { }
    }

    public void Dispose()
    {
        _core.WebMessageReceived -= OnWebMessageReceived;
        _coordinator.StateChanged -= OnCaptureStateChanged;
        _coordinator.CaptureError -= OnCaptureError;
    }
}

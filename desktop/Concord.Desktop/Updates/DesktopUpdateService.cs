using System.Net.Http;
using System.Net.Http.Json;
using Concord.Desktop.Configuration;

namespace Concord.Desktop.Updates;

public interface IUpdateHttpClient
{
    Task<FrontendVersionInfo?> GetFrontendVersionAsync(CancellationToken ct);
    Task<UpdateManifest?> GetNativeManifestAsync(CancellationToken ct);
}

public sealed class UpdateHttpClient : IUpdateHttpClient
{
    private readonly HttpClient _http;
    private readonly BackendEndpoint _backend;
    public UpdateHttpClient(HttpClient http, BackendEndpoint backend) { _http = http; _backend = backend; }

    public async Task<FrontendVersionInfo?> GetFrontendVersionAsync(CancellationToken ct)
    {
        try { return await GetAsync<FrontendVersionInfo>("/api/app-version", ct).ConfigureAwait(false); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return null; }
    }

    public async Task<UpdateManifest?> GetNativeManifestAsync(CancellationToken ct)
    {
        try { return await GetAsync<UpdateManifest>("/api/desktop/manifest", ct).ConfigureAwait(false); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return null; }
    }

    /// <summary>Backend ainda não descoberto (frontend fora do ar, sem rede): esta checagem não acontece e a próxima tenta de novo.</summary>
    private async Task<T?> GetAsync<T>(string path, CancellationToken ct) where T : class
    {
        var apiUrl = await _backend.GetAsync(ct).ConfigureAwait(false);
        return apiUrl is null ? null : await _http.GetFromJsonAsync<T>(new Uri(apiUrl, path), ct).ConfigureAwait(false);
    }
}

/// <summary>
/// Detecta, baixa e valida uma atualização nativa; a troca de arquivos em si
/// (<see cref="VelopackNativeUpdater"/>) só acontece de fato quando o processo
/// atual sair (fechamento orgânico pela bandeja, ou pelo próximo reinício do
/// Windows) — este serviço nunca mata o processo em pé. Até 2026-10-14, só uma
/// atualização marcada <see cref="UpdateManifest.Mandatory"/> armava o
/// relançamento automático depois dessa saída (<c>restart: true</c>); as
/// demais só ficavam prontas sem relançar (eram pegas por
/// <see cref="INativeUpdater.ApplyOnExitIfReady"/> no <c>OnClosed</c>, sem
/// reabrir o app). Mudança: "abra o app e ele se atualiza sozinho" vale para
/// QUALQUER atualização baixada e verificada com sucesso — a única condição
/// que resta é não interromper uma captura de jogo em andamento (o
/// <c>isNativeCaptureBusy</c> recebido no construtor). <c>Mandatory</c>
/// continua chegando ao frontend pela bridge do WebView2 para uso futuro, mas
/// não influencia mais esta decisão. Quem sabe se é seguro agir imediatamente
/// é o frontend — por isso o app nativo nunca fecha o processo por conta
/// própria, só arma a troca para o próximo fechamento orgânico. Ver
/// <see cref="NativeCaptureCoordinator"/> para o único sinal nativo de
/// "ocupado".
/// </summary>
public sealed class DesktopUpdateService : IAsyncDisposable
{
    private readonly IUpdateHttpClient _http;
    private readonly string _installedAppVersion;
    private readonly Func<bool> _isNativeCaptureBusy;
    private readonly INativeUpdater _nativeUpdater;
    private PeriodicTimer? _frontendTimer;
    private PeriodicTimer? _nativeTimer;
    private CancellationTokenSource? _cts;

    public string? LatestFrontendVersion { get; private set; }
    public UpdateManifest? LatestNativeManifest { get; private set; }

    public event EventHandler? FrontendUpdateAvailable;
    public event EventHandler<UpdateManifest>? NativeUpdateAvailable;
    public event EventHandler<UpdateManifest>? NativeUpdateReady;

    public DesktopUpdateService(IUpdateHttpClient http, string installedAppVersion, Func<bool> isNativeCaptureBusy, INativeUpdater nativeUpdater)
    {
        _http = http;
        _installedAppVersion = installedAppVersion;
        _isNativeCaptureBusy = isNativeCaptureBusy;
        _nativeUpdater = nativeUpdater;
    }

    public void Start()
    {
        _cts = new CancellationTokenSource();
        _frontendTimer = new PeriodicTimer(Configuration.DesktopEnvironment.FrontendVersionPollInterval);
        _nativeTimer = new PeriodicTimer(Configuration.DesktopEnvironment.NativeUpdatePollInterval);
        _ = RunLoopAsync(_frontendTimer, CheckFrontendOnceAsync, _cts.Token);
        _ = RunLoopAsync(_nativeTimer, CheckNativeOnceAsync, _cts.Token);
        _ = CheckFrontendOnceAsync(_cts.Token);
        _ = CheckNativeOnceAsync(_cts.Token);
    }

    private static async Task RunLoopAsync(PeriodicTimer timer, Func<CancellationToken, Task> action, CancellationToken ct)
    {
        try { while (await timer.WaitForNextTickAsync(ct).ConfigureAwait(false)) await action(ct).ConfigureAwait(false); }
        catch (OperationCanceledException) { }
    }

    public async Task CheckFrontendOnceAsync(CancellationToken ct)
    {
        var info = await _http.GetFrontendVersionAsync(ct).ConfigureAwait(false);
        if (info is null) return;
        if (LatestFrontendVersion == info.Version) return;
        LatestFrontendVersion = info.Version;
        FrontendUpdateAvailable?.Invoke(this, EventArgs.Empty);
    }

    public async Task CheckNativeOnceAsync(CancellationToken ct)
    {
        var manifest = await _http.GetNativeManifestAsync(ct).ConfigureAwait(false);
        if (manifest is null) return;
        if (!manifest.IsNewerThan(_installedAppVersion)) return;
        if (!manifest.IsValidSha256()) return; // manifesto malformado — nunca tenta baixar
        LatestNativeManifest = manifest;
        NativeUpdateAvailable?.Invoke(this, manifest);

        var downloaded = await _nativeUpdater.DownloadAndVerifyAsync(manifest, ct).ConfigureAwait(false);
        if (!downloaded) return;
        NativeUpdateReady?.Invoke(this, manifest);

        // Antes exigia manifest.Mandatory também — agora qualquer atualização
        // já baixada/validada arma o relançamento automático no próximo
        // fechamento, bastando não haver captura de jogo em andamento (nunca
        // interrompe uma gravação). Ver o comentário da classe.
        if (!_isNativeCaptureBusy())
            await _nativeUpdater.ApplyOnNextRestartAsync(manifest, ct).ConfigureAwait(false);
    }

    public ValueTask DisposeAsync()
    {
        _cts?.Cancel();
        _frontendTimer?.Dispose();
        _nativeTimer?.Dispose();
        return ValueTask.CompletedTask;
    }
}

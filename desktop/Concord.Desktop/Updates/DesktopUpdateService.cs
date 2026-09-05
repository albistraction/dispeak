using System.Net.Http;
using System.Net.Http.Json;

namespace Concord.Desktop.Updates;

public interface IUpdateHttpClient
{
    Task<FrontendVersionInfo?> GetFrontendVersionAsync(CancellationToken ct);
    Task<UpdateManifest?> GetNativeManifestAsync(CancellationToken ct);
}

public sealed class UpdateHttpClient : IUpdateHttpClient
{
    private readonly HttpClient _http;
    public UpdateHttpClient(HttpClient http) => _http = http;

    public async Task<FrontendVersionInfo?> GetFrontendVersionAsync(CancellationToken ct)
    {
        try { return await _http.GetFromJsonAsync<FrontendVersionInfo>("/api/app-version", ct).ConfigureAwait(false); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return null; }
    }

    public async Task<UpdateManifest?> GetNativeManifestAsync(CancellationToken ct)
    {
        try { return await _http.GetFromJsonAsync<UpdateManifest>("/api/desktop/manifest", ct).ConfigureAwait(false); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return null; }
    }
}

/// <summary>
/// Só detecta e anuncia. Quem decide QUANDO é seguro agir é quem tem o
/// contexto certo: o frontend (React) sabe se o usuário está em chamada e
/// decide sozinho a hora de recarregar (`update.available` chega, ele guarda
/// a flag e só chama <c>location.reload()</c> quando a chamada/transmissão
/// termina); para o app nativo, este serviço nunca fecha/reinicia o processo
/// por conta própria — só baixa, valida e fica pronto (`update.ready`), e a
/// troca real acontece ou no próximo fechamento orgânico do app, ou quando o
/// usuário clica em "reiniciar" na notificação. Ver <see cref="NativeCaptureCoordinator"/>
/// para o único sinal nativo de "ocupado" (captura de jogo em andamento).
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

        if (manifest.Mandatory && !_isNativeCaptureBusy())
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

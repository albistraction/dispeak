using System.Net.Http;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using Concord.Desktop.Configuration;

namespace Concord.Desktop.Shell;

/// <summary>
/// O IO da checagem de conexão; as decisões ficam em <see cref="ConnectivityPolicy"/>. Sonda a
/// própria origem do frontend (<c>CONCORD_WEB_URL</c> + <see cref="BackendEndpoint.ConfigPath"/>,
/// o JSON pequeno que o app já lê) — nenhuma URL nova fixa no app. "Adaptador conectado" sozinho
/// mente (portal cativo, cabo sem rota), por isso só a resposta da origem conta como online; o
/// indicador de internet do Windows (Network List Manager, o mesmo do ícone de rede da barra) só
/// escolhe o texto entre "sem internet" e "servidor fora".
/// </summary>
public sealed class ConnectivityProbe
{
    /// <summary>Curto: com internet, a origem responde em centenas de milissegundos.</summary>
    public static readonly TimeSpan ProbeTimeout = TimeSpan.FromSeconds(5);

    private readonly HttpClient _http;
    private readonly Uri _probeUrl;

    public ConnectivityProbe(HttpClient http, Uri webUrl)
    {
        _http = http;
        _probeUrl = new Uri(webUrl, BackendEndpoint.ConfigPath);
    }

    public static ConnectivityProbe FromEnvironment(HttpClient http) => new(http, new Uri(DesktopEnvironment.WebUrl));

    public async Task<ConnectivityState> CheckAsync(CancellationToken ct)
    {
        var networkAvailable = NetworkInterface.GetIsNetworkAvailable();
        var probe = networkAvailable ? await ProbeAsync(ct) : ProbeResult.Unreachable;
        var state = ConnectivityPolicy.Classify(probe, networkAvailable, probe is ProbeResult.Reachable or ProbeResult.ServerError ? null : WindowsReportsInternet());
        if (state != ConnectivityState.Online) System.Diagnostics.Debug.WriteLine($"Conexão: {state} (sonda {probe}, rede {(networkAvailable ? "disponível" : "indisponível")})");
        return state;
    }

    private async Task<ProbeResult> ProbeAsync(CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(ProbeTimeout);
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, _probeUrl);
            using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            return ConnectivityPolicy.ClassifyProbe((int)response.StatusCode, null);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return ProbeResult.Unreachable; }
        catch (HttpRequestException ex) { return ConnectivityPolicy.ClassifyProbe(null, ex); }
    }

    /// <summary>Opinião do Windows sobre haver internet; nulo se o serviço não responder.</summary>
    private static bool? WindowsReportsInternet()
    {
        try
        {
            if (Type.GetTypeFromCLSID(NetworkListManagerClsid) is not { } type || Activator.CreateInstance(type) is not INetworkListManager manager) return null;
            try { return manager.IsConnectedToInternet; }
            finally { Marshal.ReleaseComObject(manager); }
        }
        catch (Exception ex) when (ex is COMException or InvalidCastException or UnauthorizedAccessException) { return null; }
    }

    /// <summary>Avisa quando o Windows percebe mudança de rede (cabo, Wi-Fi, VPN). Os eventos do
    /// <see cref="NetworkChange"/> vêm de outra thread: quem assina repassa para a da UI.</summary>
    public static IDisposable WatchNetworkChanges(Action changed)
    {
        NetworkAvailabilityChangedEventHandler availability = (_, _) => changed();
        NetworkAddressChangedEventHandler address = (_, _) => changed();
        NetworkChange.NetworkAvailabilityChanged += availability;
        NetworkChange.NetworkAddressChanged += address;
        return new Subscription(() =>
        {
            NetworkChange.NetworkAvailabilityChanged -= availability;
            NetworkChange.NetworkAddressChanged -= address;
        });
    }

    private sealed class Subscription(Action dispose) : IDisposable
    {
        private Action? _dispose = dispose;
        public void Dispose() => Interlocked.Exchange(ref _dispose, null)?.Invoke();
    }

    private static readonly Guid NetworkListManagerClsid = new("DCB00C01-570F-4A9B-8D69-199FDBA5723B");

    /// <summary>Só a fatia do INetworkListManager (netlistmgr.h) que usamos; a ordem da vtable é a do SDK.</summary>
    [ComImport, Guid("DCB00000-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    private interface INetworkListManager
    {
        [return: MarshalAs(UnmanagedType.Interface)] object GetNetworks(int flags);
        [return: MarshalAs(UnmanagedType.Interface)] object GetNetwork(Guid networkId);
        [return: MarshalAs(UnmanagedType.Interface)] object GetNetworkConnections();
        [return: MarshalAs(UnmanagedType.Interface)] object GetNetworkConnection(Guid networkConnectionId);
        bool IsConnectedToInternet { [return: MarshalAs(UnmanagedType.VariantBool)] get; }
    }
}

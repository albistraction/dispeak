using System.Runtime.InteropServices;
using WinRT;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Windows.Graphics.DirectX.Direct3D11;

namespace Concord.Desktop.Capture.Interop;

/// <summary>
/// A única ponte entre o D3D11 "de verdade" (via Vortice, para não reescrever
/// o vtable COM de ID3D11Device/ID3D11DeviceContext à mão) e os tipos WinRT
/// que o Windows.Graphics.Capture exige (IDirect3DDevice/IDirect3DSurface).
/// Essas duas funções (CreateDirect3D11DeviceFromDXGIDevice e
/// IDirect3DDxgiInterfaceAccess) não têm binding gerenciado oficial — são
/// P/Invoke cru, exatamente como nas amostras oficiais da Microsoft.
/// </summary>
internal static class Direct3D11Interop
{
    private static readonly Guid IID_ID3D11Texture2D = new("6f15aaf2-d208-4e89-9ab4-489535d34f9c");

    [DllImport("d3d11.dll")]
    private static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgiDevice, out IntPtr graphicsDevice);

    /// <summary>
    /// Cria o device de D3D11 usado pra captura. Quando <paramref name="targetMonitor"/>
    /// é informado, procura e usa o adaptador DXGI que realmente é dono desse
    /// monitor — em vez do adaptador "padrão" escolhido por
    /// <c>D3D11CreateDevice(adapter: null, ...)</c>. Em notebooks com GPU
    /// híbrida (integrada + dedicada), o padrão às vezes não é o adaptador que
    /// desenha o monitor sendo capturado; o resultado não é um erro, é um
    /// quadro preto sólido — a textura vem de um device que não enxerga
    /// aquela saída de vídeo.
    /// </summary>
    public static (ID3D11Device Device, IDirect3DDevice WinRtDevice) CreateDevice(IntPtr? targetMonitor = null)
    {
        var adapter = targetMonitor is { } monitor ? FindAdapterForMonitor(monitor) : null;
        var featureLevels = new[] { FeatureLevel.Level_11_1, FeatureLevel.Level_11_0 };
        D3D11.D3D11CreateDevice(
            adapter, adapter is null ? DriverType.Hardware : DriverType.Unknown, DeviceCreationFlags.BgraSupport,
            featureLevels, out ID3D11Device? device);
        adapter?.Dispose();

        using var dxgiDevice = device!.QueryInterface<IDXGIDevice>();
        var hr = CreateDirect3D11DeviceFromDXGIDevice(dxgiDevice.NativePointer, out var winrtDevicePtr);
        Marshal.ThrowExceptionForHR(hr);
        var winrtDevice = WinRT.MarshalInterface<IDirect3DDevice>.FromAbi(winrtDevicePtr);
        Marshal.Release(winrtDevicePtr);
        return (device!, winrtDevice);
    }

    private static IDXGIAdapter1? FindAdapterForMonitor(IntPtr hMonitor)
    {
        var found = FindAdapterAndOutputForMonitor(hMonitor);
        found?.Output.Dispose();
        return found?.Adapter;
    }

    private static (IDXGIAdapter1 Adapter, IDXGIOutput Output)? FindAdapterAndOutputForMonitor(IntPtr hMonitor)
    {
        try
        {
            using var factory = DXGI.CreateDXGIFactory1<IDXGIFactory1>();
            for (var adapterIndex = 0u; factory.EnumAdapters1(adapterIndex, out var adapter).Success; adapterIndex++)
            {
                for (var outputIndex = 0u; adapter.EnumOutputs(outputIndex, out var output).Success; outputIndex++)
                {
                    if (output.Description.Monitor == hMonitor) return (adapter, output);
                    output.Dispose();
                }
                adapter.Dispose();
            }
        }
        catch
        {
            return null;
        }
        return null;
    }

    /// <summary>
    /// Captura de tela inteira via DXGI Desktop Duplication (<c>IDXGIOutputDuplication</c>)
    /// em vez de Windows Graphics Capture. É a API que o Discord usa pra
    /// compartilhar tela — mais antiga (Windows 8+), sem o indicador visual
    /// amarelo de "isto está sendo capturado" que o WGC desenha (esse contorno
    /// é uma feature própria do WGC, <c>GraphicsCaptureSession.IsBorderRequired</c>,
    /// não existe nesta API), e não força a troca de modo de composição do
    /// monitor inteiro que o WGC faz pra capturar tela cheia — o cursor do
    /// sistema não trava porque a Desktop Duplication não precisa "ver" o
    /// cursor pra funcionar (ele nem vem na textura por padrão; teria que ser
    /// composto manualmente com <c>GetFramePointerShape</c> se algum dia
    /// quisermos mostrá-lo na transmissão).
    /// </summary>
    public static (ID3D11Device Device, IDXGIOutputDuplication Duplication) CreateDesktopDuplication(IntPtr hMonitor)
    {
        var found = FindAdapterAndOutputForMonitor(hMonitor)
            ?? throw new NotSupportedException("Não foi possível localizar o adaptador de vídeo deste monitor.");
        var (adapter, output) = found;
        try
        {
            var featureLevels = new[] { FeatureLevel.Level_11_1, FeatureLevel.Level_11_0 };
            D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport, featureLevels, out ID3D11Device? device);
            using var output1 = output.QueryInterface<IDXGIOutput1>();
            var duplication = output1.DuplicateOutput(device!);
            return (device!, duplication);
        }
        finally
        {
            output.Dispose();
            adapter.Dispose();
        }
    }

    /// <summary>
    /// Puxa o ID3D11Texture2D nativo de dentro de um IDirect3DSurface recebido
    /// no frame capturado. IMPORTANTE: <c>surface</c> é um objeto WinRT
    /// projetado pelo CsWinRT — <c>Marshal.GetIUnknownForObject</c> seguido de
    /// <c>Marshal.GetObjectForIUnknown</c> (a amostra clássica da Microsoft,
    /// de antes do CsWinRT existir) faz um cast de COM cru sobre um objeto que
    /// o CsWinRT já embrulha do jeito dele, e lança "Invalid cast from
    /// 'IInspectable'..." — silenciosamente, porque isso acontecia dentro de
    /// um <c>try/finally</c> sem <c>catch</c> em OnFrameArrived, entregando
    /// tela preta pra sempre em vez de um erro visível. <c>surface.As&lt;T&gt;()</c>
    /// é a forma correta do próprio CsWinRT de pedir outra interface COM do
    /// mesmo objeto.
    /// </summary>
    public static ID3D11Texture2D GetTextureFromSurface(IDirect3DSurface surface)
    {
        // surface.As<T>() (CsWinRT) já cuida do AddRef/Release da interface
        // que pede — nada pra liberar manualmente aqui, ao contrário da
        // amostra clássica com Marshal.GetIUnknownForObject.
        var access = surface.As<IDirect3DDxgiInterfaceAccess>();
        access.GetInterface(IID_ID3D11Texture2D, out var texturePtr);
        return new ID3D11Texture2D(texturePtr);
    }

    [ComImport, Guid("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDirect3DDxgiInterfaceAccess
    {
        void GetInterface([In] Guid iid, out IntPtr @interface);
    }
}

/// <summary>
/// Cria um GraphicsCaptureItem a partir de um HWND — não existe API gerenciada
/// direta para isso. Usa <c>RoGetActivationFactory</c> (API nativa estável do
/// WinRT, em vez de depender de detalhes internos do CsWinRT que mudam entre
/// versões) para obter a fábrica de ativação da classe de runtime e consultá-la
/// pela interface de interop.
/// </summary>
internal static class GraphicsCaptureItemInterop
{
    private const string RuntimeClassName = "Windows.Graphics.Capture.GraphicsCaptureItem";
    private static readonly Guid IID_IGraphicsCaptureItem = new("79C3F95B-31F7-4EC2-A464-632EF5D30760");

    public static Windows.Graphics.Capture.GraphicsCaptureItem CreateForWindow(IntPtr hwnd) =>
        CreateItem((interop, iid) => interop.CreateForWindow(hwnd, ref iid));

    public static Windows.Graphics.Capture.GraphicsCaptureItem CreateForMonitor(IntPtr hMonitor) =>
        CreateItem((interop, iid) => interop.CreateForMonitor(hMonitor, ref iid));

    private static Windows.Graphics.Capture.GraphicsCaptureItem CreateItem(CreateItemFunc create)
    {
        var hstring = WindowsRuntimeInterop.CreateHString(RuntimeClassName);
        try
        {
            var factoryIid = typeof(IGraphicsCaptureItemInterop).GUID;
            WindowsRuntimeInterop.RoGetActivationFactory(hstring, ref factoryIid, out var factoryPtr);
            try
            {
                var interop = (IGraphicsCaptureItemInterop)Marshal.GetObjectForIUnknown(factoryPtr);
                var itemPtr = create(interop, IID_IGraphicsCaptureItem);
                return WinRT.MarshalInterface<Windows.Graphics.Capture.GraphicsCaptureItem>.FromAbi(itemPtr);
            }
            finally
            {
                Marshal.Release(factoryPtr);
            }
        }
        finally
        {
            WindowsRuntimeInterop.DeleteHString(hstring);
        }
    }

    private delegate IntPtr CreateItemFunc(IGraphicsCaptureItemInterop interop, Guid iid);

    [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IGraphicsCaptureItemInterop
    {
        IntPtr CreateForWindow(IntPtr window, ref Guid iid);
        IntPtr CreateForMonitor(IntPtr monitor, ref Guid iid);
    }
}

internal static class WindowsRuntimeInterop
{
    [DllImport("combase.dll", PreserveSig = false)]
    public static extern void RoGetActivationFactory(IntPtr activatableClassId, ref Guid iid, out IntPtr factory);

    [DllImport("combase.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void WindowsCreateString(string sourceString, int length, out IntPtr hstring);

    [DllImport("combase.dll")]
    private static extern int WindowsDeleteString(IntPtr hstring);

    public static IntPtr CreateHString(string value)
    {
        WindowsCreateString(value, value.Length, out var hstring);
        return hstring;
    }

    public static void DeleteHString(IntPtr hstring) => WindowsDeleteString(hstring);
}

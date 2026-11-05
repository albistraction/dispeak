using System.Runtime.InteropServices;
using WinRT;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Windows.Graphics.DirectX.Direct3D11;

namespace Concord.Desktop.Capture.Interop;

/// <summary>
/// Cria os devices D3D11 (via Vortice, para não reescrever o vtable COM de
/// ID3D11Device/ID3D11DeviceContext à mão) usados pela captura: tela inteira
/// via DXGI Desktop Duplication e janela isolada via Windows Graphics Capture
/// (WGC), com o contorno amarelo do WGC desligado quando o Windows permite
/// (ver <see cref="GraphicsCaptureItemInterop.TryDisableCaptureBorder"/>).
/// </summary>
internal static class Direct3D11Interop
{
    private static readonly Guid IID_ID3D11Texture2D = new("6f15aaf2-d208-4e89-9ab4-489535d34f9c");

    [DllImport("d3d11.dll")]
    private static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgiDevice, out IntPtr graphicsDevice);

    public static (ID3D11Device Device, IDirect3DDevice WinRtDevice) CreateCaptureDevice(IntPtr targetMonitor)
    {
        var found = FindAdapterAndOutputForMonitor(targetMonitor)
            ?? throw new NotSupportedException("Não foi possível localizar o adaptador de vídeo desta janela.");
        var (adapter, output) = found;
        try
        {
            var levels = new[] { FeatureLevel.Level_11_1, FeatureLevel.Level_11_0 };
            if (D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport | DeviceCreationFlags.VideoSupport, levels, out ID3D11Device? device).Failure)
                D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport, levels, out device).CheckError();
            using var dxgiDevice = device!.QueryInterface<IDXGIDevice>();
            Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgiDevice.NativePointer, out var winrtDevicePointer));
            try
            {
                return (device, MarshalInterface<IDirect3DDevice>.FromAbi(winrtDevicePointer));
            }
            finally { Marshal.Release(winrtDevicePointer); }
        }
        finally
        {
            output.Dispose();
            adapter.Dispose();
        }
    }

    public static ID3D11Texture2D GetTextureFromSurface(IDirect3DSurface surface)
    {
        var access = surface.As<IDirect3DDxgiInterfaceAccess>();
        access.GetInterface(IID_ID3D11Texture2D, out var texturePointer);
        return new ID3D11Texture2D(texturePointer);
    }

    [ComImport, Guid("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDirect3DDxgiInterfaceAccess
    {
        void GetInterface([In] Guid iid, out IntPtr @interface);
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
    /// Captura de tela inteira OU de uma janela específica (recortada do
    /// monitor onde ela está, ver <see cref="WgcWindowVideoCaptureEngine"/>)
    /// via DXGI Desktop Duplication (<c>IDXGIOutputDuplication</c>) — sem o
    /// indicador visual amarelo de "isto está sendo capturado" que o WGC
    /// desenha (esse contorno é uma feature própria do WGC,
    /// <c>GraphicsCaptureSession.IsBorderRequired</c>, não existe nesta API),
    /// e sem forçar a troca de modo de composição do monitor inteiro que o
    /// WGC faz — o cursor do sistema não trava porque a Desktop Duplication
    /// não precisa "ver" o cursor pra funcionar (ele nem vem na textura por
    /// padrão; teria que ser composto manualmente com
    /// <c>GetFramePointerShape</c> se algum dia quisermos mostrá-lo na
    /// transmissão). Cria o device no MESMO adaptador DXGI que desenha o
    /// monitor pedido — em GPU híbrida (notebook com integrada + dedicada),
    /// usar o adaptador "padrão" errado não dá erro, entrega quadro preto
    /// sólido pro monitor errado.
    /// </summary>
    public static (ID3D11Device Device, IDXGIOutputDuplication Duplication) CreateDesktopDuplication(IntPtr hMonitor, Action<string>? diagnostic = null)
    {
        diagnostic?.Invoke($"CreateDesktopDuplication: procurando adaptador/output pro monitor {hMonitor}");
        var found = FindAdapterAndOutputForMonitor(hMonitor)
            ?? throw new NotSupportedException("Não foi possível localizar o adaptador de vídeo deste monitor.");
        var (adapter, output) = found;
        try
        {
            diagnostic?.Invoke($"CreateDesktopDuplication: adaptador/output achados ({adapter.Description1.Description}), criando device D3D11");
            var featureLevels = new[] { FeatureLevel.Level_11_1, FeatureLevel.Level_11_0 };
            // VideoSupport: o video processor (recorte, redução e BGRA→NV12 na
            // GPU, ver GpuFrameProcessor) só tem garantia de funcionar num device
            // criado com ele. Driver que recusa: device sem, e a captura cai em BGRA.
            if (D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport | DeviceCreationFlags.VideoSupport, featureLevels, out ID3D11Device? device).Failure)
                D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport, featureLevels, out device).CheckError();
            diagnostic?.Invoke("CreateDesktopDuplication: device criado, pedindo IDXGIOutput1");
            using var output1 = output.QueryInterface<IDXGIOutput1>();
            // DIAGNÓSTICO TEMPORÁRIO: DuplicateOutput é o único passo aqui que
            // documentadamente pode demorar/falhar por contenção (outro
            // consumidor já duplicando esta mesma saída) — se travar ou
            // demorar, esta é a chamada suspeita.
            diagnostic?.Invoke("CreateDesktopDuplication: chamando DuplicateOutput (pode travar/demorar se já houver outro consumidor nesta saída)");
            var duplication = output1.DuplicateOutput(device!);
            diagnostic?.Invoke("CreateDesktopDuplication: DuplicateOutput retornou ok");
            return (device!, duplication);
        }
        finally
        {
            output.Dispose();
            adapter.Dispose();
        }
    }
}

internal static class GraphicsCaptureItemInterop
{
    private const string RuntimeClassName = "Windows.Graphics.Capture.GraphicsCaptureItem";
    private static readonly Guid IID_IGraphicsCaptureItem = new("79C3F95B-31F7-4EC2-A464-632EF5D30760");

    public static Windows.Graphics.Capture.GraphicsCaptureItem CreateForWindow(IntPtr hwnd)
    {
        var hstring = WindowsRuntimeInterop.CreateHString(RuntimeClassName);
        try
        {
            var factoryIid = typeof(IGraphicsCaptureItemInterop).GUID;
            WindowsRuntimeInterop.RoGetActivationFactory(hstring, ref factoryIid, out var factoryPointer);
            try
            {
                var interop = (IGraphicsCaptureItemInterop)Marshal.GetObjectForIUnknown(factoryPointer);
                var itemIid = IID_IGraphicsCaptureItem;
                var itemPointer = interop.CreateForWindow(hwnd, ref itemIid);
                return MarshalInterface<Windows.Graphics.Capture.GraphicsCaptureItem>.FromAbi(itemPointer);
            }
            finally { Marshal.Release(factoryPointer); }
        }
        finally { WindowsRuntimeInterop.DeleteHString(hstring); }
    }

    /// <summary>IGraphicsCaptureSession3 (Windows 11 / build 20348+): só ela tem
    /// <c>IsBorderRequired</c>. A projeção do TFM 19041 não a conhece, então o
    /// acesso é pelo vtable: depois dos 6 slots de IInspectable vêm
    /// get_IsBorderRequired (6) e put_IsBorderRequired (7).</summary>
    private static readonly Guid IID_IGraphicsCaptureSession3 = new("F2CDD966-22AE-5EA1-9596-3A289344C3BE");

    /// <summary>
    /// Desliga o contorno amarelo que o WGC desenha em volta da janela capturada.
    /// Chamar antes de <c>StartCapture</c>. Melhor esforço: no Windows 10 (sem a
    /// interface) ou se o Windows recusar, a captura segue igual, só com a borda.
    /// Devolve se a borda ficou desligada.
    /// </summary>
    public static unsafe bool TryDisableCaptureBorder(Windows.Graphics.Capture.GraphicsCaptureSession session, Action<string>? diagnostic = null)
    {
        var inspectable = MarshalInspectable<object>.FromManaged(session);
        try
        {
            var iid = IID_IGraphicsCaptureSession3;
            if (Marshal.QueryInterface(inspectable, ref iid, out var session3) < 0 || session3 == IntPtr.Zero)
            {
                diagnostic?.Invoke("Borda do WGC: IGraphicsCaptureSession3 indisponível (Windows 10); a borda amarela continua.");
                return false;
            }
            try
            {
                var vtable = *(IntPtr**)session3;
                var put = (delegate* unmanaged[Stdcall]<IntPtr, byte, int>)vtable[7];
                var get = (delegate* unmanaged[Stdcall]<IntPtr, byte*, int>)vtable[6];
                var hr = put(session3, 0);
                if (hr < 0)
                {
                    diagnostic?.Invoke($"Borda do WGC: put_IsBorderRequired(false) recusado (0x{hr:X8}); a borda amarela continua.");
                    return false;
                }
                byte required = 1;
                return get(session3, &required) >= 0 && required == 0;
            }
            finally { Marshal.Release(session3); }
        }
        finally { Marshal.Release(inspectable); }
    }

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

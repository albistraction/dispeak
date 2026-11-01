using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;

namespace Concord.Desktop.Capture.Interop;

/// <summary>
/// Cria os devices D3D11 (via Vortice, para não reescrever o vtable COM de
/// ID3D11Device/ID3D11DeviceContext à mão) usados pela captura de tela e de
/// janela — ambas via DXGI Desktop Duplication, nunca Windows Graphics
/// Capture (WGC): evita o contorno amarelo (feature exclusiva do WGC) e o
/// travamento de cursor que o WGC força ao capturar (precisa compor tudo numa
/// única textura, o que desliga overlay de hardware do monitor inteiro
/// enquanto a sessão dura). É a mesma abordagem que o Discord usa pra
/// compartilhar tela.
/// </summary>
internal static class Direct3D11Interop
{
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

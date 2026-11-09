using System.Diagnostics;
using System.Runtime.InteropServices;
using Concord.Desktop.Capture;
using Concord.Desktop.Capture.Interop;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.WebViewHost;

/// <summary>
/// Durante uma chamada (e durante uma captura nativa), protege do jogo os
/// processos do WebView2 que carregam a chamada:
/// <list type="bullet">
/// <item><b>CPU acima do normal</b> no principal, no renderer (thread de rede
/// do WebRTC, que responde às checagens STUN de onde sai o ping; monta o
/// <c>VideoFrame</c>), no de GPU e nos utilitários (rede, áudio). Medido com um
/// amigo numa RX 6600: o ping disparava nas partes pesadas do mapa — o jogo
/// enchia a CPU e esses processos, em prioridade normal, esperavam na fila.
/// Antes só valia durante a captura: em chamada só de voz com o jogo aberto, o
/// ping passava de 500 ms do mesmo jeito.</item>
/// <item><b>Sem EcoQoS</b> (power throttling do Windows 11): com a janela do
/// Dispeak atrás do jogo em tela cheia, o Windows marca os processos como de
/// segundo plano e os joga para os núcleos de eficiência com clock baixo — a
/// prioridade de CPU sozinha não desfaz isso.</item>
/// <item><b>GPU alta</b> no processo de GPU do WebView2 só durante a captura
/// (D3DKMT HIGH, o mesmo já aplicado ao próprio Dispeak): a codificação não
/// fica atrás do jogo na placa.</item>
/// </list>
/// <c>AboveNormal</c>, nunca <c>High</c> de CPU: o jogo não pode perder fps.
/// Tudo volta ao normal quando a chamada e a captura terminam. Reaplicar a
/// cada <c>ProcessInfosChanged</c>: o Chromium cria e recria processos
/// (utilitário de rede reiniciado, renderer novo após recarregar) que nascem
/// na prioridade normal.
/// </summary>
public static class WebViewProcessPriority
{
    /// <summary>Argumentos do Chromium do WebView2. Sem eles, a janela coberta pelo
    /// jogo em tela cheia (oclusão nativa) ou escondida na bandeja vira "em segundo
    /// plano": o renderer — onde roda a rede do WebRTC — cai de prioridade e os
    /// timers da página (estatísticas, prioridade da voz) são estrangulados.</summary>
    public const string BrowserArguments =
        "--enable-features=SharedArrayBuffer --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-background-timer-throttling";

    /// <summary>Protege os processos enquanto houver chamada ou captura.</summary>
    public static bool ShouldProtect(bool inCall, bool capturing) => inCall || capturing;

    /// <summary>Que prioridade de CPU cada tipo de processo do WebView2 recebe; nulo = não mexe.</summary>
    public static ProcessPriorityClass? For(CoreWebView2ProcessKind kind, bool protect) => kind switch
    {
        CoreWebView2ProcessKind.Browser or CoreWebView2ProcessKind.Renderer or CoreWebView2ProcessKind.Gpu or CoreWebView2ProcessKind.Utility =>
            protect ? ProcessPriorityClass.AboveNormal : ProcessPriorityClass.Normal,
        _ => null,
    };

    /// <summary>Só o processo de GPU do WebView2 ganha prioridade de GPU.</summary>
    public static bool RaisesGpuPriority(CoreWebView2ProcessKind kind) => kind == CoreWebView2ProcessKind.Gpu;

    /// <summary>Estado de PROCESS_POWER_THROTTLING_STATE: protegido = controla
    /// velocidade de execução e resolução de timer com o throttling desligado;
    /// sem proteção = devolve a decisão ao Windows (máscaras zeradas).</summary>
    public static (uint ControlMask, uint StateMask) PowerThrottlingFor(bool protect) =>
        protect ? (PowerThrottlingExecutionSpeed | PowerThrottlingIgnoreTimerResolution, 0u) : (0u, 0u);

    /// <summary>Aplica a todos os processos atuais do WebView2. Chamar na thread da UI
    /// (as APIs do CoreWebView2 exigem). Melhor esforço: processo que já saiu ou que o
    /// Windows recusa é ignorado.</summary>
    public static void Apply(CoreWebView2Environment environment, bool inCall, bool capturing)
    {
        IReadOnlyList<CoreWebView2ProcessInfo> processes;
        try { processes = environment.GetProcessInfos(); }
        catch (InvalidOperationException) { return; /* WebView2 encerrando */ }

        var protect = ShouldProtect(inCall, capturing);
        foreach (var info in processes)
        {
            if (For(info.Kind, protect) is not { } priority) continue;
            try
            {
                using var process = Process.GetProcessById(info.ProcessId);
                if (process.PriorityClass != priority) process.PriorityClass = priority;
                var ecoQos = SetPowerThrottling(process, protect);
                var gpu = RaisesGpuPriority(info.Kind) ? $" · GPU {(capturing ? "alta" : "normal")} (NTSTATUS 0x{CapturePriority.SetOtherProcessGpuPriority(process, capturing):X8})" : "";
                if (CaptureTrace.Enabled) CaptureTrace.Write($"WebView2 {info.Kind} pid {info.ProcessId}: CPU {priority} · EcoQoS {(protect ? "desligado" : "padrão")} ({(ecoQos ? "ok" : "recusado")}){gpu}");
            }
            catch (ArgumentException) { /* o processo já saiu */ }
            catch (InvalidOperationException) { /* idem */ }
            catch (System.ComponentModel.Win32Exception) { /* acesso negado: segue sem a prioridade */ }
            catch (EntryPointNotFoundException) { /* Windows sem D3DKMT/SetProcessInformation: fica só a prioridade de CPU */ }
        }
    }

    private static bool SetPowerThrottling(Process process, bool protect)
    {
        var (control, state) = PowerThrottlingFor(protect);
        var value = new ProcessPowerThrottlingState { Version = ProcessPowerThrottlingCurrentVersion, ControlMask = control, StateMask = state };
        return SetProcessInformation(process.Handle, ProcessPowerThrottling, ref value, (uint)Marshal.SizeOf<ProcessPowerThrottlingState>());
    }

    private const int ProcessPowerThrottling = 4; // PROCESS_INFORMATION_CLASS
    private const uint ProcessPowerThrottlingCurrentVersion = 1;
    private const uint PowerThrottlingExecutionSpeed = 0x1;
    private const uint PowerThrottlingIgnoreTimerResolution = 0x4;

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessPowerThrottlingState
    {
        public uint Version;
        public uint ControlMask;
        public uint StateMask;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetProcessInformation(IntPtr process, int informationClass, ref ProcessPowerThrottlingState information, uint size);
}

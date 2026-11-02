using System.Diagnostics;
using Concord.Desktop.Capture;
using Concord.Desktop.Capture.Interop;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.WebViewHost;

/// <summary>
/// Durante uma captura nativa, protege do jogo os processos do WebView2 que
/// carregam a chamada:
/// <list type="bullet">
/// <item><b>CPU acima do normal</b> no principal, no renderer (monta o
/// <c>VideoFrame</c>), no de GPU (entrega ao encoder) e nos utilitários — o de
/// rede é por onde passam os pacotes UDP da voz/vídeo e as respostas do ping, e
/// o de áudio leva a voz. Medido com um amigo numa RX 6600: a captura estava
/// limpa, mas o ping disparava nas partes pesadas do mapa — o jogo enchia a CPU
/// e o processo de rede, em prioridade normal, esperava na fila. Antes só
/// renderer e GPU subiam.</item>
/// <item><b>GPU alta</b> no processo de GPU do WebView2, o mesmo mecanismo
/// (D3DKMT HIGH) já aplicado ao próprio Concord: a codificação não fica atrás
/// do jogo na placa.</item>
/// </list>
/// <c>AboveNormal</c>, nunca <c>High</c> de CPU: o jogo não pode perder fps por
/// causa da transmissão. Tudo volta ao normal quando a captura termina.
/// </summary>
public static class WebViewProcessPriority
{
    /// <summary>Que prioridade de CPU cada tipo de processo do WebView2 recebe; nulo = não mexe.</summary>
    public static ProcessPriorityClass? For(CoreWebView2ProcessKind kind, bool capturing) => kind switch
    {
        CoreWebView2ProcessKind.Browser or CoreWebView2ProcessKind.Renderer or CoreWebView2ProcessKind.Gpu or CoreWebView2ProcessKind.Utility =>
            capturing ? ProcessPriorityClass.AboveNormal : ProcessPriorityClass.Normal,
        _ => null,
    };

    /// <summary>Só o processo de GPU do WebView2 ganha prioridade de GPU.</summary>
    public static bool RaisesGpuPriority(CoreWebView2ProcessKind kind) => kind == CoreWebView2ProcessKind.Gpu;

    /// <summary>Aplica a todos os processos atuais do WebView2. Chamar na thread da UI
    /// (as APIs do CoreWebView2 exigem). Melhor esforço: processo que já saiu ou que o
    /// Windows recusa é ignorado.</summary>
    public static void Apply(CoreWebView2Environment environment, bool capturing)
    {
        IReadOnlyList<CoreWebView2ProcessInfo> processes;
        try { processes = environment.GetProcessInfos(); }
        catch (InvalidOperationException) { return; /* WebView2 encerrando */ }

        foreach (var info in processes)
        {
            if (For(info.Kind, capturing) is not { } priority) continue;
            try
            {
                using var process = Process.GetProcessById(info.ProcessId);
                if (process.PriorityClass != priority) process.PriorityClass = priority;
                var gpu = RaisesGpuPriority(info.Kind) ? $" · GPU {(capturing ? "alta" : "normal")} (NTSTATUS 0x{CapturePriority.SetOtherProcessGpuPriority(process, capturing):X8})" : "";
                if (CaptureTrace.Enabled) CaptureTrace.Write($"WebView2 {info.Kind} pid {info.ProcessId}: CPU {priority}{gpu}");
            }
            catch (ArgumentException) { /* o processo já saiu */ }
            catch (InvalidOperationException) { /* idem */ }
            catch (System.ComponentModel.Win32Exception) { /* acesso negado: segue sem a prioridade */ }
            catch (EntryPointNotFoundException) { /* Windows sem D3DKMT: fica só a prioridade de CPU */ }
        }
    }
}

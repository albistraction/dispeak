using System.Diagnostics;
using Microsoft.Web.WebView2.Core;

namespace Concord.Desktop.WebViewHost;

/// <summary>
/// Durante uma captura nativa, sobe a prioridade de CPU dos processos do WebView2
/// que carregam a transmissão: o renderer (recebe os quadros do shared buffer e
/// monta o <c>VideoFrame</c>) e o processo de GPU (entrega ao encoder de hardware).
/// Medido com CS2: a CPU do i5-7400 em 100%, o jogo com ~58% e o WebView2 em
/// prioridade normal ficando atrás dele — os quadros atrasam e o WebRTC corta a
/// resolução por "CPU", mesmo com o NVENC ocioso. <c>AboveNormal</c>, não
/// <c>High</c>: o jogo não pode perder fps por causa da transmissão. Volta ao
/// normal quando a captura termina.
/// </summary>
public static class WebViewProcessPriority
{
    /// <summary>Que prioridade cada tipo de processo do WebView2 recebe; nulo = não mexe.</summary>
    public static ProcessPriorityClass? For(CoreWebView2ProcessKind kind, bool capturing) => kind switch
    {
        CoreWebView2ProcessKind.Renderer or CoreWebView2ProcessKind.Gpu =>
            capturing ? ProcessPriorityClass.AboveNormal : ProcessPriorityClass.Normal,
        _ => null,
    };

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
            }
            catch (ArgumentException) { /* o processo já saiu */ }
            catch (InvalidOperationException) { /* idem */ }
            catch (System.ComponentModel.Win32Exception) { /* acesso negado: segue sem a prioridade */ }
        }
    }
}

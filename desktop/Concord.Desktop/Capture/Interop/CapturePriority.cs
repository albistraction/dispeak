using System.Diagnostics;
using System.Runtime.InteropServices;
using Vortice.Direct3D11;
using Vortice.DXGI;

namespace Concord.Desktop.Capture.Interop;

/// <summary>
/// Prioridade de CPU e de GPU da captura nativa. Com o jogo levando GPU e CPU
/// perto de 100%, a thread de captura numa prioridade normal (pool) é
/// preterida pelo escalonador do Windows, e a cópia GPU→staging entra na fila
/// do escalonador de GPU atrás do quadro inteiro do jogo — o mesmo problema que
/// o OBS resolve elevando a prioridade de GPU do processo e do device de
/// captura. O trabalho que ganha prioridade é minúsculo (uma cópia de textura
/// por quadro), então não tira desempenho perceptível do jogo. Toda chamada
/// aqui é "melhor esforço": falhar (sem privilégio, Windows antigo) só deixa a
/// captura na prioridade normal de antes, nunca derruba a transmissão.
/// </summary>
internal static class CapturePriority
{
    // D3DKMT_SCHEDULINGPRIORITYCLASS. REALTIME exige SeIncreaseBasePriorityPrivilege
    // (administrador) e não cede tempo ao resto do sistema — HIGH é o máximo
    // seguro para um app de usuário comum.
    private const int SchedulingPriorityClassNormal = 2;
    private const int SchedulingPriorityClassHigh = 4;
    // Modo relativo de IDXGIDevice::SetGPUThreadPriority: -7..7, 0 = normal.
    private const int MaxRelativeGpuThreadPriority = 7;

    /// <summary>Eleva a classe de prioridade de GPU do processo para HIGH e
    /// devolve a anterior (para <see cref="RestoreProcessGpuPriority"/>), ou
    /// null se o Windows recusou.</summary>
    public static int? RaiseProcessGpuPriority(Action<string>? diagnostic)
    {
        try
        {
            var process = Process.GetCurrentProcess().Handle;
            var previous = SchedulingPriorityClassNormal;
            if (D3DKMTGetProcessSchedulingPriorityClass(process, out var current) == 0) previous = current;
            if (previous >= SchedulingPriorityClassHigh) return null; // já está alta (ou foi elevada por fora): não mexe
            var status = D3DKMTSetProcessSchedulingPriorityClass(process, SchedulingPriorityClassHigh);
            diagnostic?.Invoke($"Prioridade de GPU do processo: {previous} → {SchedulingPriorityClassHigh} (NTSTATUS 0x{status:X8})");
            return status == 0 ? previous : null;
        }
        catch (Exception ex)
        {
            diagnostic?.Invoke($"Prioridade de GPU do processo indisponível: {ex.GetType().Name}");
            return null;
        }
    }

    /// <summary>Classe de prioridade de GPU de OUTRO processo (o de GPU do WebView2,
    /// que entrega o vídeo ao encoder): HIGH durante a captura, NORMAL depois.
    /// Devolve o NTSTATUS (0 = ok). Mesmo usuário, sem administrador.</summary>
    public static int SetOtherProcessGpuPriority(Process process, bool high) =>
        D3DKMTSetProcessSchedulingPriorityClass(process.Handle, high ? SchedulingPriorityClassHigh : SchedulingPriorityClassNormal);

    public static void RestoreProcessGpuPriority(int? previous)
    {
        if (previous is null) return;
        try { _ = D3DKMTSetProcessSchedulingPriorityClass(Process.GetCurrentProcess().Handle, previous.Value); } catch { /* melhor esforço: o processo continua funcionando com a prioridade alta */ }
    }

    /// <summary>Prioridade máxima (modo relativo) para os contextos de GPU do
    /// device da captura — a cópia da tela passa na frente do trabalho de
    /// prioridade normal do jogo no escalonador de GPU.</summary>
    public static void RaiseDeviceGpuThreadPriority(ID3D11Device device, Action<string>? diagnostic)
    {
        try
        {
            using var dxgiDevice = device.QueryInterface<IDXGIDevice>();
            var result = dxgiDevice.SetGPUThreadPriority(MaxRelativeGpuThreadPriority);
            diagnostic?.Invoke($"Prioridade de GPU do device de captura: {MaxRelativeGpuThreadPriority} ({result})");
        }
        catch (Exception ex)
        {
            diagnostic?.Invoke($"Prioridade de GPU do device indisponível: {ex.GetType().Name}");
        }
    }

    /// <summary>Registra a thread atual na tarefa "Capture" do MMCSS (Multimedia
    /// Class Scheduler Service): ela passa a rodar na faixa de prioridade de
    /// mídia, acima de qualquer thread normal do jogo, sem o risco de uma
    /// prioridade de tempo real crua. Descartar o retorno reverte o registro.</summary>
    public static IDisposable EnterCaptureThread(Action<string>? diagnostic)
    {
        try { Thread.CurrentThread.Priority = ThreadPriority.Highest; } catch { /* sem permissão: segue na prioridade atual */ }
        try
        {
            var taskIndex = 0u;
            var handle = AvSetMmThreadCharacteristicsW("Capture", ref taskIndex);
            if (handle == IntPtr.Zero)
            {
                diagnostic?.Invoke($"MMCSS recusou a thread de captura (erro {Marshal.GetLastWin32Error()}); seguindo com prioridade alta comum.");
                return new MmcssRegistration(IntPtr.Zero);
            }
            _ = AvSetMmThreadPriority(handle, AvrtPriorityHigh);
            diagnostic?.Invoke("Thread de captura registrada no MMCSS (Capture, prioridade alta).");
            return new MmcssRegistration(handle);
        }
        catch (Exception ex)
        {
            diagnostic?.Invoke($"MMCSS indisponível: {ex.GetType().Name}");
            return new MmcssRegistration(IntPtr.Zero);
        }
    }

    private const int AvrtPriorityHigh = 1;

    private sealed class MmcssRegistration(IntPtr handle) : IDisposable
    {
        private IntPtr _handle = handle;

        public void Dispose()
        {
            if (_handle == IntPtr.Zero) return;
            try { _ = AvRevertMmThreadCharacteristics(_handle); } catch { /* a thread está saindo de qualquer jeito */ }
            _handle = IntPtr.Zero;
        }
    }

    [DllImport("gdi32.dll")]
    private static extern int D3DKMTSetProcessSchedulingPriorityClass(IntPtr process, int priority);

    [DllImport("gdi32.dll")]
    private static extern int D3DKMTGetProcessSchedulingPriorityClass(IntPtr process, out int priority);

    [DllImport("avrt.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr AvSetMmThreadCharacteristicsW(string taskName, ref uint taskIndex);

    [DllImport("avrt.dll")]
    private static extern bool AvSetMmThreadPriority(IntPtr avrtHandle, int priority);

    [DllImport("avrt.dll")]
    private static extern bool AvRevertMmThreadCharacteristics(IntPtr avrtHandle);
}

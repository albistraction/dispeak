using System.IO;
using Concord.Desktop.Configuration;
using Vortice.Direct3D11;

namespace Concord.Desktop.Encoding;

/// <summary>
/// Validação offline da F0 do ADR 0005, só em desenvolvimento
/// (<see cref="DesktopEnvironment.EncoderDumpPath"/>, <c>CONCORD_ENCODER_DUMP</c>):
/// durante uma captura com NV12 ativo, cada quadro já convertido na GPU também vai para o
/// <see cref="HardwareH264Encoder"/> e o bitstream Annex B é gravado no arquivo. O caminho
/// da transmissão (staging, Map, ponte) não muda; qualquer falha aqui só desliga o dump.
/// Pede um IDR a cada <see cref="KeyframeRequestInterval"/> para dar para conferir, no
/// arquivo, que o IDR sob pedido funciona (o GOP é infinito).
/// </summary>
internal sealed class EncoderDump : IDisposable
{
    public static readonly TimeSpan KeyframeRequestInterval = TimeSpan.FromSeconds(10);

    private readonly string _path;
    private readonly Action<string> _diagnostic;
    private readonly object _fileLock = new();
    private FileStream? _file;
    private HardwareH264Encoder? _encoder;
    private bool _disabled;
    private long _lastKeyframeRequestMicros = long.MinValue;
    private long _units, _idrUnits, _bytes, _dropped;

    private EncoderDump(string path, Action<string> diagnostic) => (_path, _diagnostic) = (path, diagnostic);

    public static EncoderDump? FromEnvironment(Action<string> diagnostic) =>
        DesktopEnvironment.EncoderDumpPath is { } path ? new EncoderDump(path, diagnostic) : null;

    /// <summary>Chamado da thread de captura logo depois do video processor escrever
    /// <paramref name="nv12"/>; a cópia para o pool do encoder entra na fila da GPU antes
    /// do próximo quadro reescrever a textura.</summary>
    public void Submit(ID3D11Device device, ID3D11Texture2D nv12, int width, int height, int fps, long timestampMicros)
    {
        if (_disabled) return;
        try
        {
            var settings = new H264EncoderSettings(width, height, fps, H264EncoderSettings.DefaultBitrateBps, H264Profile.ConstrainedBaseline);
            if (_encoder is null || _encoder.Settings.Width != width || _encoder.Settings.Height != height)
            {
                // Tamanho mudou (janela redimensionada): encoder novo, mesmo arquivo — o
                // próximo IDR traz SPS novo e os players seguem.
                _encoder?.Dispose();
                _encoder = null;
                if (_file is null)
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(_path))!);
                    _file = new FileStream(_path, FileMode.Create, FileAccess.Write, FileShare.Read);
                    StartProbeInBackground(device);
                }
                _encoder = HardwareH264Encoder.Create(device, settings, _diagnostic);
                _encoder.AccessUnitEncoded += Write;
                _encoder.Failed += ex => { _disabled = true; _diagnostic($"Dump do encoder: o MFT falhou ({ex.GetType().Name}: {ex.Message}); dump desligado."); };
                _diagnostic($"Dump do encoder ligado: {_path}");
            }
            if (_lastKeyframeRequestMicros != long.MinValue && timestampMicros - _lastKeyframeRequestMicros >= (long)KeyframeRequestInterval.TotalMicroseconds)
            {
                _encoder.RequestKeyframe();
                _lastKeyframeRequestMicros = timestampMicros;
            }
            if (_lastKeyframeRequestMicros == long.MinValue) _lastKeyframeRequestMicros = timestampMicros;
            if (!_encoder.Encode(nv12, timestampMicros)) _dropped++;
        }
        catch (Exception ex)
        {
            _disabled = true;
            _diagnostic($"Dump do encoder desligado: {ex.Message}");
        }
    }

    private void Write(EncodedAccessUnit unit)
    {
        lock (_fileLock)
        {
            if (_file is null) return;
            _file.Write(unit.Data);
            _units++;
            _bytes += unit.Data.Length;
            if (unit.IsIdr) _idrUnits++;
        }
    }

    /// <summary>Roda a sonda isolada (com cache) para o adaptador da captura e registra o
    /// resultado no diagnóstico — é como a F1 vai decidir se liga o encoder nativo.</summary>
    private void StartProbeInBackground(ID3D11Device device)
    {
        AdapterIdentity adapter;
        try { adapter = EncoderProbe.IdentityOf(device); }
        catch (Exception ex) { _diagnostic($"Sonda do encoder: adaptador ilegível ({ex.Message})."); return; }
        _ = Task.Run(async () =>
        {
            var result = await EncoderProbe.GetOrProbeAsync(adapter, DesktopEnvironment.EncoderProbeCacheFile).ConfigureAwait(false);
            _diagnostic($"Sonda do encoder ({adapter.Description}, driver {adapter.DriverVersion}): {EncoderProbeCache.Serialize(result)}");
        });
    }

    public void Dispose()
    {
        _encoder?.Dispose();
        _encoder = null;
        lock (_fileLock)
        {
            if (_file is null) return;
            _file.Dispose();
            _file = null;
            _diagnostic($"Dump do encoder fechado: {_units} quadros ({_idrUnits} IDR), {_bytes / 1024} KiB, {_dropped} descartados com o encoder ocupado.");
        }
    }
}

using System.Runtime.InteropServices;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Vortice.MediaFoundation;

namespace Concord.Desktop.Encoding;

/// <summary>
/// Encoder H.264 por hardware (MFT do driver da NVIDIA, AMD ou Intel) no <b>mesmo
/// device D3D11 da captura</b> — ADR 0005, fase F0. A entrada é a textura NV12 que o
/// <c>GpuFrameProcessor</c> já produz: ela é copiada GPU→GPU para um pool próprio
/// (<see cref="EncoderInputPool"/>) e entregue ao MFT por
/// <c>MFCreateDXGISurfaceBuffer</c>, sem <c>Map</c> e sem passar pela CPU. A saída são
/// unidades de acesso Annex B em <see cref="AccessUnitEncoded"/>, disparado na thread
/// própria do encoder.
/// <para>Baixa latência: <c>CODECAPI_AVLowLatencyMode</c>, CBR com buffer de ~1 quadro,
/// sem quadros B, GOP infinito (IDR só no início e por <see cref="RequestKeyframe"/>).</para>
/// <para>Qualquer falha de montagem lança <see cref="NotSupportedException"/> com a etapa
/// que falhou; falha durante a codificação vai para <see cref="Failed"/>. Quem chama
/// decide o fallback (na F1, o caminho atual de staging + ponte). Nunca baixa
/// resolução, fps ou bitrate por conta própria.</para>
/// </summary>
public sealed class HardwareH264Encoder : IDisposable
{
    /// <summary>MFT_ENUM_ADAPTER_LUID (mfapi.h): restringe o <c>MFTEnum2</c> ao adaptador
    /// da captura. Sem ele, num notebook híbrido o MFT da outra GPU leria a textura por
    /// cópia entre adaptadores — ou falharia.</summary>
    private static readonly Guid MftEnumAdapterLuid = new("1d39518c-e220-4da8-a07f-ba172552d6b1");
    private const int InputSlots = 4;
    private const uint MfVersion = 0x00020070; // MF_VERSION (MF_SDK_VERSION 0x0002 << 16 | MF_API_VERSION 0x0070)
    private const int MfEFlagNone = 0;
    private const int OutputStreamProvidesSamples = 0x100; // MFT_OUTPUT_STREAM_PROVIDES_SAMPLES
    private const int MfETransformStreamChange = unchecked((int)0xC00D6D61);
    private const int MfETransformNeedMoreInput = unchecked((int)0xC00D6D72);
    private const uint InterlaceProgressive = 2; // MFVideoInterlace_Progressive
    private const uint NominalRange16To235 = 2;  // MFNominalRange_16_235
    private const uint MatrixBt709 = 1;          // MFVideoTransferMatrix_BT709
    private const uint PrimariesBt709 = 2;       // MFVideoPrimaries_BT709
    private const uint TransferBt709 = 5;        // MFVideoTransFunc_709

    private readonly object _lock = new();
    private readonly ID3D11Device _device;
    private readonly ID3D11DeviceContext _context;
    private readonly EncoderInputPool _pool = new(InputSlots);
    private readonly ID3D11Texture2D[] _textures = new ID3D11Texture2D[InputSlots];
    private readonly Action<string>? _diagnostic;
    private IMFDXGIDeviceManager? _deviceManager;
    private IMFTransform? _transform;
    private IMFActivate? _activate;
    private IMFMediaEventGenerator? _events;
    private CodecApi? _codecApi;
    private Thread? _eventThread;
    private byte[] _sequenceHeader = [];
    private int _inputCredits;
    private (int Slot, long TimestampMicros)? _pending;
    private long _sequence;
    private volatile bool _stopping;
    private bool _mfStarted;
    private bool _providesSamples;
    private int _outputBufferSize;
    private readonly ManualResetEventSlim _drained = new(false);

    public H264EncoderSettings Settings { get; private set; }
    public string MftName { get; private set; } = "";
    /// <summary>MFT_ENUM_HARDWARE_VENDOR_ID_Attribute do MFT (ex. <c>VEN_10DE</c>).</summary>
    public string HardwareVendorId { get; private set; } = "";
    public long AdapterLuid { get; }
    /// <summary>Valor de <c>MF_MT_MPEG2_PROFILE</c> que o MFT aceitou.</summary>
    public uint MfProfile { get; private set; }

    /// <summary>Um quadro codificado. Roda na thread do encoder: quem assina copia/encaminha e volta rápido.</summary>
    public event Action<EncodedAccessUnit>? AccessUnitEncoded;
    /// <summary>O MFT falhou durante a codificação; o encoder para de aceitar quadros.</summary>
    public event Action<Exception>? Failed;

    private HardwareH264Encoder(ID3D11Device device, H264EncoderSettings settings, long adapterLuid, Action<string>? diagnostic)
    {
        _device = device;
        _context = device.ImmediateContext;
        Settings = settings;
        AdapterLuid = adapterLuid;
        _diagnostic = diagnostic;
    }

    /// <summary>Monta o encoder no adaptador de <paramref name="device"/>. O device precisa
    /// ter sido criado com <c>VideoSupport</c> e sem <c>SingleThreaded</c> (o da captura
    /// é assim); a proteção multithread do contexto imediato é ligada aqui, porque o MFT
    /// usa o mesmo contexto da thread de captura.</summary>
    public static HardwareH264Encoder Create(ID3D11Device device, H264EncoderSettings settings, Action<string>? diagnostic = null)
    {
        settings.Validate();
        if ((device.CreationFlags & DeviceCreationFlags.Singlethreaded) != 0)
            throw new NotSupportedException("O device da captura é single-threaded; o encoder exige um device multithread no mesmo adaptador.");
        if ((device.CreationFlags & DeviceCreationFlags.VideoSupport) == 0)
            throw new NotSupportedException("O device da captura foi criado sem suporte a vídeo; o encoder de hardware não consegue usá-lo.");
        var luid = AdapterLuidOf(device);
        var encoder = new HardwareH264Encoder(device, settings, luid, diagnostic);
        try
        {
            encoder.Initialize();
            return encoder;
        }
        catch
        {
            encoder.Dispose();
            throw;
        }
    }

    public static long AdapterLuidOf(ID3D11Device device)
    {
        using var dxgiDevice = device.QueryInterface<IDXGIDevice>();
        using var adapter = dxgiDevice.GetAdapter();
        return LuidToInt64(adapter.Description.Luid);
    }

    internal static long LuidToInt64(Vortice.Luid luid) => ((long)luid.HighPart << 32) | luid.LowPart;

    private void Initialize()
    {
        Step("MFStartup", () => { MediaFactory.MFStartup(true).CheckError(); _mfStarted = true; });
        Step("multithread protegido no device", () =>
        {
            using var multithread = _device.QueryInterface<ID3D11Multithread>();
            multithread.SetMultithreadProtected(true);
        });
        Step("IMFDXGIDeviceManager", () =>
        {
            _deviceManager = MediaFactory.MFCreateDXGIDeviceManager();
            _deviceManager.ResetDevice(_device).CheckError();
        });
        Step("MFTEnum2 (encoder H.264 de hardware no adaptador da captura)", ActivateHardwareMft);
        using var attributes = _transform!.Attributes;
        Step("MFT assíncrono", () =>
        {
            if (attributes.GetUInt32(TransformAttributeKeys.TransformAsync) == 0) throw new NotSupportedException("o MFT de hardware não é assíncrono.");
            attributes.Set(TransformAttributeKeys.TransformAsyncUnlock, 1u).CheckError();
        });
        Step("MFT_MESSAGE_SET_D3D_MANAGER", () => _transform.ProcessMessage(TMessageType.MessageSetD3DManager, (UIntPtr)(ulong)_deviceManager!.NativePointer));
        _codecApi = CodecApi.From(_transform.NativePointer) ?? throw new NotSupportedException("O MFT não expõe ICodecAPI; sem ele não há CBR nem IDR sob pedido.");
        // Antes dos tipos: há driver que só lê baixa latência e quadros B na negociação.
        Step("ICodecAPI (baixa latência, CBR, sem B, GOP)", ApplyCodecSettings);
        Step("tipo de saída H.264", SetOutputType);
        Step("tipo de entrada NV12", SetInputType);
        Step("texturas NV12 do pool", CreateInputTextures);
        var info = _transform.GetOutputStreamInfo(0);
        _providesSamples = (info.Flags & OutputStreamProvidesSamples) != 0;
        _outputBufferSize = Math.Max(info.Size, Settings.Width * Settings.Height);
        _events = _transform.QueryInterface<IMFMediaEventGenerator>();
        Step("início do fluxo", () =>
        {
            _transform.ProcessMessage(TMessageType.MessageNotifyBeginStreaming, UIntPtr.Zero);
            _transform.ProcessMessage(TMessageType.MessageNotifyStartOfStream, UIntPtr.Zero);
        });
        _eventThread = new Thread(EventLoop) { IsBackground = true, Name = "Dispeak: encoder H.264" };
        _eventThread.Start();
        _diagnostic?.Invoke($"Encoder H.264 de hardware: {MftName} ({HardwareVendorId}), {Settings.Width}x{Settings.Height} {Settings.ClampedFps} fps, " +
            $"{Settings.BitrateBps / 1000} kbps CBR, perfil {H264Profiles.Name(Settings.Profile)} (MF {MfProfile}), nível {Settings.Level}, buffer {Settings.VbvBufferBytes} B.");
    }

    private static void Step(string name, Action action)
    {
        try { action(); }
        catch (NotSupportedException ex) when (ex.Message.StartsWith("Encoder H.264", StringComparison.Ordinal)) { throw; }
        catch (Exception ex) { throw new NotSupportedException($"Encoder H.264 de hardware: falhou em \"{name}\" ({ex.GetType().Name}: {ex.Message}).", ex); }
    }

    private void ActivateHardwareMft()
    {
        var flags = (uint)(EnumFlag.EnumFlagHardware | EnumFlag.EnumFlagSortandfilter);
        var input = new RegisterTypeInfo { GuidMajorType = MediaTypeGuids.Video, GuidSubtype = VideoFormatGuids.NV12 };
        var output = new RegisterTypeInfo { GuidMajorType = MediaTypeGuids.Video, GuidSubtype = VideoFormatGuids.H264 };
        using var filter = MediaFactory.MFCreateAttributes(1);
        var luid = BitConverter.GetBytes(AdapterLuid);
        filter.SetBlob(MftEnumAdapterLuid, luid).CheckError();
        MediaFactory.MFTEnum2(TransformCategoryGuids.VideoEncoder, flags, input, output, filter, out var array, out var count);
        try
        {
            if (count == 0) throw new NotSupportedException("nenhum encoder H.264 de hardware neste adaptador.");
            Exception? last = null;
            for (var i = 0; i < count && _transform is null; i++)
            {
                // Referência própria do invólucro; a do array é liberada no laço abaixo, de todos.
                var pointer = Marshal.ReadIntPtr(array, i * IntPtr.Size);
                Marshal.AddRef(pointer);
                var activate = new IMFActivate(pointer);
                try
                {
                    _transform = activate.ActivateObject<IMFTransform>();
                    _activate = activate;
                    MftName = TryGetString(activate, TransformAttributeKeys.MftFriendlyNameAttribute) ?? "MFT sem nome";
                    HardwareVendorId = TryGetString(activate, TransformAttributeKeys.MftEnumHardwareVendorIdAttribute) ?? "";
                }
                catch (Exception ex) { last = ex; activate.Dispose(); }
            }
            // Libera a referência que o MFTEnum2 entregou de cada um (o escolhido segue no invólucro).
            for (var i = 0; i < count; i++) Marshal.Release(Marshal.ReadIntPtr(array, i * IntPtr.Size));
            if (_transform is null) throw new NotSupportedException($"nenhum dos {count} encoders de hardware ativou ({last?.Message}).");
        }
        finally { Marshal.FreeCoTaskMem(array); }
    }

    private static string? TryGetString(IMFAttributes attributes, Guid key)
    {
        try { return attributes.GetString(key); }
        catch { return null; }
    }

    private void ApplyCodecSettings()
    {
        var api = _codecApi!;
        Require(api.SetBool(CodecApiProperties.AVLowLatencyMode, true), "CODECAPI_AVLowLatencyMode");
        Require(api.SetUInt32(CodecApiProperties.AVEncCommonRateControlMode, CodecApiProperties.RateControlCbr), "CODECAPI_AVEncCommonRateControlMode=CBR");
        Require(api.SetUInt32(CodecApiProperties.AVEncCommonMeanBitRate, Settings.BitrateBps), "CODECAPI_AVEncCommonMeanBitRate");
        // Opcionais: o MFT da Microsoft e alguns drivers não expõem máximo/buffer em CBR.
        Optional(api.SetUInt32(CodecApiProperties.AVEncCommonBufferSize, Settings.VbvBufferBytes), "CODECAPI_AVEncCommonBufferSize");
        // O MFT da NVIDIA (GTX 1650, driver 2026) recusa esta propriedade com E_INVALIDARG:
        // em baixa latência ele já não reordena quadros. Opcional, e o teste em GPU real
        // (HardwareH264EncoderTests) confere que a saída sai em ordem de captura — sem B.
        Optional(api.SetUInt32(CodecApiProperties.AVEncMPVDefaultBPictureCount, 0), "CODECAPI_AVEncMPVDefaultBPictureCount=0");
        if (api.SetUInt32(CodecApiProperties.AVEncMPVGOPSize, H264EncoderSettings.InfiniteGop) < 0)
            Optional(api.SetUInt32(CodecApiProperties.AVEncMPVGOPSize, H264EncoderSettings.FallbackGopFrames), "CODECAPI_AVEncMPVGOPSize");
    }

    private static void Require(int hr, string what)
    {
        if (hr < 0) throw new NotSupportedException($"{what} recusado (0x{hr:X8}).");
    }

    private void Optional(int hr, string what)
    {
        if (hr < 0) _diagnostic?.Invoke($"Encoder H.264: {what} recusado (0x{hr:X8}); segue com o padrão do driver.");
    }

    private void SetOutputType()
    {
        Exception? last = null;
        foreach (var profile in H264Profiles.MfProfileCandidates(Settings.Profile))
        {
            using var type = MediaFactory.MFCreateMediaType();
            type.Set(MediaTypeAttributeKeys.MajorType, MediaTypeGuids.Video).CheckError();
            type.Set(MediaTypeAttributeKeys.Subtype, VideoFormatGuids.H264).CheckError();
            type.Set(MediaTypeAttributeKeys.AvgBitrate, Settings.BitrateBps).CheckError();
            SetVideoGeometry(type);
            type.Set(MediaTypeAttributeKeys.Mpeg2Profile, profile).CheckError();
            type.Set(MediaTypeAttributeKeys.Mpeg2Level, Settings.Level).CheckError();
            try
            {
                _transform!.SetOutputType(0, type, 0);
                MfProfile = profile;
                ReadSequenceHeader();
                return;
            }
            catch (Exception ex) { last = ex; }
        }
        throw new NotSupportedException($"o MFT recusou o perfil {H264Profiles.Name(Settings.Profile)} ({last?.Message}).");
    }

    private void SetInputType()
    {
        using (var type = MediaFactory.MFCreateMediaType())
        {
            type.Set(MediaTypeAttributeKeys.MajorType, MediaTypeGuids.Video).CheckError();
            type.Set(MediaTypeAttributeKeys.Subtype, VideoFormatGuids.NV12).CheckError();
            SetVideoGeometry(type);
            try { _transform!.SetInputType(0, type, 0); return; }
            catch { /* tenta o tipo que o próprio MFT oferece, abaixo */ }
        }
        for (var index = 0; ; index++)
        {
            IMFMediaType available;
            try { available = _transform!.GetInputAvailableType(0, index); }
            catch { throw new NotSupportedException("o MFT não aceita NV12 neste tamanho e fps."); }
            using (available)
            {
                if (available.GetGUID(MediaTypeAttributeKeys.Subtype) != VideoFormatGuids.NV12) continue;
                SetVideoGeometry(available);
                _transform.SetInputType(0, available, 0);
                return;
            }
        }
    }

    /// <summary>Tamanho, fps, progressivo, pixel quadrado e cor BT.709 de faixa limitada —
    /// a mesma que o <c>GpuFrameProcessor</c> escreve; o encoder repete isso no VUI.</summary>
    private void SetVideoGeometry(IMFMediaType type)
    {
        MediaFactory.MFSetAttributeSize(type, MediaTypeAttributeKeys.FrameSize, (uint)Settings.Width, (uint)Settings.Height).CheckError();
        MediaFactory.MFSetAttributeRatio(type, MediaTypeAttributeKeys.FrameRate, (uint)Settings.ClampedFps, 1).CheckError();
        MediaFactory.MFSetAttributeRatio(type, MediaTypeAttributeKeys.PixelAspectRatio, 1, 1).CheckError();
        type.Set(MediaTypeAttributeKeys.InterlaceMode, InterlaceProgressive).CheckError();
        type.Set(MediaTypeAttributeKeys.VideoNominalRange, NominalRange16To235).CheckError();
        type.Set(MediaTypeAttributeKeys.YuvMatrix, MatrixBt709).CheckError();
        type.Set(MediaTypeAttributeKeys.VideoPrimaries, PrimariesBt709).CheckError();
        type.Set(MediaTypeAttributeKeys.TransferFunction, TransferBt709).CheckError();
    }

    private void ReadSequenceHeader()
    {
        try
        {
            using var current = _transform!.GetOutputCurrentType(0);
            _sequenceHeader = current.GetBlob(MediaTypeAttributeKeys.MpegSequenceHeader);
        }
        catch { _sequenceHeader = []; } // o MFT só preenche depois do primeiro quadro, ou nunca: o IDR traz SPS/PPS
    }

    private void CreateInputTextures()
    {
        var description = new Texture2DDescription
        {
            Width = (uint)Settings.Width,
            Height = (uint)Settings.Height,
            MipLevels = 1,
            ArraySize = 1,
            Format = Format.NV12,
            SampleDescription = new SampleDescription(1, 0),
            Usage = ResourceUsage.Default,
            // VideoEncoder: o Intel QSV exige; quem não conhece a flag recusa, e aí vai sem.
            BindFlags = BindFlags.RenderTarget | BindFlags.ShaderResource | BindFlags.VideoEncoder,
        };
        for (var slot = 0; slot < _textures.Length; slot++)
        {
            try { _textures[slot] = _device.CreateTexture2D(description); }
            catch
            {
                description.BindFlags = BindFlags.RenderTarget | BindFlags.ShaderResource;
                _textures[slot] = _device.CreateTexture2D(description);
            }
        }
    }

    /// <summary>
    /// Entrega um quadro NV12 (do tamanho de <see cref="Settings"/>) ao encoder. Copia
    /// <paramref name="nv12Source"/> para um slot do pool na GPU — a fonte pode ser
    /// reescrita logo depois — e devolve false se o quadro foi descartado (pool cheio:
    /// o encoder está atrás). Chamado da thread de captura.
    /// </summary>
    public bool Encode(ID3D11Texture2D nv12Source, long timestampMicros)
    {
        if (_stopping || _transform is null) return false;
        var description = nv12Source.Description;
        if ((int)description.Width != Settings.Width || (int)description.Height != Settings.Height || description.Format != Format.NV12)
            throw new ArgumentException($"Quadro {description.Width}x{description.Height} {description.Format} não bate com o encoder ({Settings.Width}x{Settings.Height} NV12).");
        lock (_lock)
        {
            var slot = _pool.TryAcquire(timestampMicros);
            if (slot < 0) return false;
            _context.CopyResource(_textures[slot], nv12Source);
            // Fila de um só: um quadro mais novo substitui o que ainda esperava vez no MFT.
            if (_pending is { } stale) _pool.Release(stale.Slot);
            _pending = (slot, timestampMicros);
            FeedPendingLocked();
            return true;
        }
    }

    /// <summary>O próximo quadro sai IDR (com SPS/PPS). Na F1 é o pedido de quadro-chave do WebRTC.</summary>
    public void RequestKeyframe()
    {
        lock (_lock)
        {
            if (_codecApi is null || _stopping) return;
            var hr = _codecApi.SetUInt32(CodecApiProperties.AVEncVideoForceKeyFrame, 1);
            if (hr < 0) _diagnostic?.Invoke($"Encoder H.264: pedido de IDR recusado (0x{hr:X8}).");
        }
    }

    /// <summary>Troca o bitrate alvo em execução (na F1, vem da estimativa de banda da página),
    /// com o buffer do HRD acompanhando.</summary>
    public void SetBitrate(uint bitrateBps)
    {
        if (bitrateBps < 50_000) throw new ArgumentOutOfRangeException(nameof(bitrateBps), "Bitrate abaixo de 50 kbps.");
        lock (_lock)
        {
            if (_codecApi is null || _stopping) return;
            Require(_codecApi.SetUInt32(CodecApiProperties.AVEncCommonMeanBitRate, bitrateBps), "CODECAPI_AVEncCommonMeanBitRate");
            Settings = Settings with { BitrateBps = bitrateBps };
            Optional(_codecApi.SetUInt32(CodecApiProperties.AVEncCommonBufferSize, Settings.VbvBufferBytes), "CODECAPI_AVEncCommonBufferSize");
        }
    }

    private void FeedPendingLocked()
    {
        if (_inputCredits <= 0 || _pending is not { } frame) return;
        _pending = null;
        _inputCredits--;
        using var buffer = MediaFactory.MFCreateDXGISurfaceBuffer(typeof(ID3D11Texture2D).GUID, _textures[frame.Slot], 0, false);
        using (var buffer2D = buffer.QueryInterface<IMF2DBuffer>()) buffer.CurrentLength = buffer2D.ContiguousLength;
        using var sample = MediaFactory.MFCreateSample();
        sample.AddBuffer(buffer);
        sample.SampleTime = frame.TimestampMicros * 10;
        sample.SampleDuration = Settings.FrameDurationHns;
        _transform!.ProcessInput(0, sample, 0);
    }

    private void EventLoop()
    {
        try
        {
            while (true)
            {
                using var mediaEvent = _events!.GetEvent(MfEFlagNone);
                switch (mediaEvent.EventType)
                {
                    case MediaEventTypes.TransformNeedInput:
                        lock (_lock)
                        {
                            _inputCredits++;
                            if (!_stopping) FeedPendingLocked();
                        }
                        break;
                    case MediaEventTypes.TransformHaveOutput:
                        DrainOutput();
                        break;
                    case MediaEventTypes.TransformDrainComplete:
                        _drained.Set();
                        return;
                }
            }
        }
        catch (Exception ex)
        {
            _drained.Set();
            if (_stopping) return; // Shutdown do MFT acorda o GetEvent com MF_E_SHUTDOWN
            _stopping = true;
            Failed?.Invoke(ex);
        }
    }

    private void DrainOutput()
    {
        IMFSample? ownSample = null;
        try
        {
            if (!_providesSamples)
            {
                ownSample = MediaFactory.MFCreateSample();
                using var memory = MediaFactory.MFCreateMemoryBuffer(_outputBufferSize);
                ownSample.AddBuffer(memory);
            }
            var output = new OutputDataBuffer { StreamID = 0, Sample = ownSample! };
            var result = _transform!.ProcessOutput(ProcessOutputFlags.None, 1, ref output, out _);
            if (result.Code == MfETransformNeedMoreInput) return;
            if (result.Code == MfETransformStreamChange)
            {
                // O driver mudou o tipo de saída (ex.: completou o cabeçalho de sequência):
                // aceita o tipo que ele oferece e segue.
                using var offered = _transform.GetOutputAvailableType(0, 0);
                _transform.SetOutputType(0, offered, 0);
                ReadSequenceHeader();
                return;
            }
            result.CheckError();
            var sample = output.Sample;
            try { Publish(sample); }
            finally
            {
                if (!ReferenceEquals(sample, ownSample)) sample?.Dispose();
                output.Events?.Dispose();
            }
        }
        finally { ownSample?.Dispose(); }
    }

    private void Publish(IMFSample sample)
    {
        var timestampMicros = sample.SampleTime / 10;
        lock (_lock) _pool.ReleaseUpTo(timestampMicros);
        byte[] data;
        using (var buffer = sample.ConvertToContiguousBuffer())
        {
            buffer.Lock(out var pointer, out _, out var length);
            try
            {
                data = new byte[length];
                Marshal.Copy(pointer, data, 0, length);
            }
            finally { buffer.Unlock(); }
        }
        if (data.Length == 0) return;
        if (_sequenceHeader.Length == 0 && H264AnnexB.IsIdr(data)) ReadSequenceHeader();
        data = H264AnnexB.EnsureParameterSets(data, _sequenceHeader);
        var accessUnit = new EncodedAccessUnit(Interlocked.Increment(ref _sequence), timestampMicros, H264AnnexB.IsIdr(data), Settings.Width, Settings.Height, data);
        AccessUnitEncoded?.Invoke(accessUnit);
    }

    public void Dispose()
    {
        var wasRunning = _eventThread is not null && !_stopping;
        _stopping = true;
        if (_transform is not null && wasRunning)
        {
            try
            {
                _transform.ProcessMessage(TMessageType.MessageNotifyEndOfStream, UIntPtr.Zero);
                _transform.ProcessMessage(TMessageType.MessageCommandDrain, UIntPtr.Zero);
                _drained.Wait(TimeSpan.FromSeconds(1));
            }
            catch { /* MFT já em erro: o Shutdown abaixo resolve */ }
        }
        // Shutdown acorda o GetEvent bloqueado (MF_E_SHUTDOWN) se o dreno não terminou.
        try { _activate?.ShutdownObject(); } catch { }
        _eventThread?.Join(TimeSpan.FromSeconds(2));
        _eventThread = null;
        lock (_lock)
        {
            _pending = null;
            _pool.Clear();
            _codecApi?.Dispose();
            _codecApi = null;
            _events?.Dispose();
            _events = null;
            _transform?.Dispose();
            _transform = null;
            _activate?.Dispose();
            _activate = null;
            _deviceManager?.Dispose();
            _deviceManager = null;
            for (var slot = 0; slot < _textures.Length; slot++)
            {
                _textures[slot]?.Dispose();
                _textures[slot] = null!;
            }
        }
        if (_mfStarted) { try { MediaFactory.MFShutdown(); } catch { } _mfStarted = false; }
    }
}

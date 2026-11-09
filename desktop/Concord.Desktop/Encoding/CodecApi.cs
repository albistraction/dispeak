using System.Runtime.InteropServices;

namespace Concord.Desktop.Encoding;

/// <summary>GUIDs de <c>codecapi.h</c> (Windows SDK 10.0.26100) usados pelo encoder.</summary>
internal static class CodecApiProperties
{
    public static readonly Guid AVLowLatencyMode = new("9c27891a-ed7a-40e1-88e8-b22727a024ee");          // VT_BOOL
    public static readonly Guid AVEncCommonRateControlMode = new("1c0608e9-370c-4710-8a58-cb6181c42423"); // VT_UI4
    public static readonly Guid AVEncCommonMeanBitRate = new("f7222374-2144-4815-b550-a37f8e12ee52");     // VT_UI4, bits/s
    public static readonly Guid AVEncCommonMaxBitRate = new("9651eae4-39b9-4ebf-85ef-d7f444ec7465");      // VT_UI4, bits/s
    public static readonly Guid AVEncCommonBufferSize = new("0db96574-b6a4-4c8b-8106-3773de0310cd");      // VT_UI4, bytes no H.264
    public static readonly Guid AVEncMPVDefaultBPictureCount = new("8d390aac-dc5c-4200-b57f-814d04babab2"); // VT_UI4
    public static readonly Guid AVEncMPVGOPSize = new("95f31b26-95a4-41aa-9303-246a7fc6eef1");            // VT_UI4
    public static readonly Guid AVEncVideoForceKeyFrame = new("398c1b98-8353-475a-9ef2-8f265d260345");    // VT_UI4

    /// <summary>eAVEncCommonRateControlMode_CBR.</summary>
    public const uint RateControlCbr = 0;
}

/// <summary>
/// <c>ICodecAPI</c> do MFT, chamado pelo vtable (o Vortice não projeta essa interface).
/// Ordem do vtable depois de IUnknown: IsSupported (3), IsModifiable (4),
/// GetParameterRange (5), GetParameterValues (6), GetDefaultValue (7), GetValue (8),
/// SetValue (9). O VARIANT é montado à mão para controlar o VT exato que cada
/// propriedade exige — um VT_I4 onde o driver espera VT_UI4 vira E_INVALIDARG.
/// </summary>
internal sealed unsafe class CodecApi : IDisposable
{
    private static readonly Guid IID_ICodecAPI = new("901db4c7-31ce-41a2-85dc-8fa0bf41b8da");
    private const ushort VT_BOOL = 11;
    private const ushort VT_UI4 = 19;

    // VARIANT em 64 bits (x64/ARM64, os RIDs do app): vt + 3 reservados, união de 16 bytes.
    [StructLayout(LayoutKind.Sequential)]
    private struct Variant
    {
        public ushort Vt;
        public ushort Reserved1, Reserved2, Reserved3;
        public ulong Value;
        public ulong Padding;
    }

    private IntPtr _pointer;

    private CodecApi(IntPtr pointer) => _pointer = pointer;

    public static CodecApi? From(IntPtr unknown)
    {
        var iid = IID_ICodecAPI;
        return Marshal.QueryInterface(unknown, ref iid, out var pointer) >= 0 && pointer != IntPtr.Zero ? new CodecApi(pointer) : null;
    }

    public bool IsSupported(Guid property)
    {
        var fn = (delegate* unmanaged[Stdcall]<IntPtr, Guid*, int>)Slot(3);
        return fn(_pointer, &property) == 0;
    }

    public int SetUInt32(Guid property, uint value) => Set(property, new Variant { Vt = VT_UI4, Value = value });

    public int SetBool(Guid property, bool value) => Set(property, new Variant { Vt = VT_BOOL, Value = value ? 0xFFFFUL : 0UL });

    private int Set(Guid property, Variant value)
    {
        var fn = (delegate* unmanaged[Stdcall]<IntPtr, Guid*, Variant*, int>)Slot(9);
        return fn(_pointer, &property, &value);
    }

    private IntPtr Slot(int index)
    {
        if (_pointer == IntPtr.Zero) throw new ObjectDisposedException(nameof(CodecApi));
        return (*(IntPtr**)_pointer)[index];
    }

    public void Dispose()
    {
        if (_pointer == IntPtr.Zero) return;
        Marshal.Release(_pointer);
        _pointer = IntPtr.Zero;
    }
}

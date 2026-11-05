using System.Drawing;
using System.IO;
using Xunit;

namespace Concord.Desktop.Tests;

/// <summary>
/// O .ico do tema escuro precisa abrir onde o original abre (bandeja via System.Drawing.Icon,
/// em todo tamanho pedido) e não pode ter a perninha de "tinta" quase preta, que some na barra
/// escura — era exatamente o defeito do original lá.
/// </summary>
public class BrandIconTests
{
    private static string Asset(string name)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "Concord.Desktop", "Assets", name))) dir = dir.Parent;
        Assert.NotNull(dir);
        return Path.Combine(dir!.FullName, "Concord.Desktop", "Assets", name);
    }

    [Theory]
    [InlineData(16)]
    [InlineData(20)]
    [InlineData(24)]
    [InlineData(32)]
    [InlineData(48)]
    public void DarkIco_LoadsInEveryTraySize(int size)
    {
        using var icon = new Icon(Asset("concord-dark.ico"), size, size);
        Assert.InRange(icon.Width, 16, size);
    }

    [Fact]
    public void DarkIco_HasNoNearBlackInk()
    {
        using var icon = new Icon(Asset("concord-dark.ico"), 256, 256);
        using var bitmap = icon.ToBitmap();
        var darkest = int.MaxValue;
        for (var y = 0; y < bitmap.Height; y += 2)
            for (var x = 0; x < bitmap.Width; x += 2)
            {
                var c = bitmap.GetPixel(x, y);
                if (c.A >= 250) darkest = Math.Min(darkest, c.R + c.G + c.B);
            }
        Assert.True(darkest < int.MaxValue, "ícone sem pixel opaco");
        // Original: #2A2A25 (soma ≈ 121). A variante escura começa em #586348 (soma ≈ 259).
        Assert.True(darkest > 200, $"perninha quase preta no .ico escuro (soma RGB {darkest})");
    }
}

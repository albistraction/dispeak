using System.Windows;
using System.Windows.Controls.Primitives;
using System.Windows.Media;

namespace Concord.Desktop.Shell;

/// <summary>
/// Item com interruptor do menu da bandeja. O clique não troca o
/// <see cref="ToggleButton.IsChecked"/> sozinho: quem manda no estado é a página
/// (mudo do microfone/áudio), que responde com um <c>shell.audioState</c> novo.
/// </summary>
public sealed class TrayToggleItem : ToggleButton
{
    public static readonly DependencyProperty GlyphProperty =
        DependencyProperty.Register(nameof(Glyph), typeof(Geometry), typeof(TrayToggleItem));

    public Geometry? Glyph
    {
        get => (Geometry?)GetValue(GlyphProperty);
        set => SetValue(GlyphProperty, value);
    }

    protected override void OnToggle() { }
}

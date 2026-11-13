using System.Text;
using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

/// Mensagem acima do limite vira mensagem.txt: o upload decide só pelo conteúdo (UTF-8 válido, sem byte nulo, até 1 MB);
/// a mensagem com anexo "file" só aponta para um .txt.
public class ChatAttachmentRulesTests
{
    static byte[] Utf8(string text) => Encoding.UTF8.GetBytes(text);

    [Fact]
    public void Texto_utf8_passa()
    {
        Assert.True(ChatAttachmentRules.IsAcceptableText(Utf8(new string('a', 4000) + "\nação, coração e emoji 🎬")));
        Assert.True(ChatAttachmentRules.IsAcceptableText(Enumerable.Repeat((byte)'a', ChatAttachmentRules.MaxTextBytes).ToArray()));
    }

    [Fact]
    public void Binario_vazio_ou_grande_demais_e_recusado()
    {
        Assert.False(ChatAttachmentRules.IsAcceptableText([0x68, 0x00, 0x69]));
        Assert.False(ChatAttachmentRules.IsAcceptableText([0xc3, 0x28, 0x41]));
        Assert.False(ChatAttachmentRules.IsAcceptableText([0xff, 0xd8, 0xff, 0xe0]));
        Assert.False(ChatAttachmentRules.IsAcceptableText([]));
        Assert.False(ChatAttachmentRules.IsAcceptableText(Enumerable.Repeat((byte)'a', ChatAttachmentRules.MaxTextBytes + 1).ToArray()));
    }

    [Fact]
    public void Anexo_de_arquivo_so_aponta_para_txt()
    {
        Assert.True(ChatAttachmentRules.IsTextAttachmentUrl("https://cdn.exemplo/concord/u/2026/11/abc.txt"));
        Assert.False(ChatAttachmentRules.IsTextAttachmentUrl("https://cdn.exemplo/concord/u/2026/11/abc.png"));
        Assert.False(ChatAttachmentRules.IsTextAttachmentUrl("https://cdn.exemplo/abc.png?x=.txt"));
        Assert.False(ChatAttachmentRules.IsTextAttachmentUrl("não é url"));
    }
}

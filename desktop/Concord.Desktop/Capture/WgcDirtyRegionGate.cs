namespace Concord.Desktop.Capture;

/// <summary>
/// Decide se um quadro do WGC com regiões sujas informadas (<c>DirtyRegionMode.ReportOnly</c>,
/// Windows 11 24H2+) vale publicar. Sem região suja o conteúdo é igual ao quadro anterior
/// do WGC e é descartado — exceto quando uma mudança anterior ficou sem publicar (o
/// <see cref="FramePacer"/> a recusou): as regiões sujas são relativas ao quadro anterior
/// <i>do WGC</i>, não ao último publicado, então o primeiro quadro depois disso precisa
/// sair mesmo "limpo", senão a imagem ficaria parada no conteúdo velho.
/// <para>Quem entra na transmissão com a janela parada não fica sem imagem: a página
/// reenvia o último quadro a cada 250 ms com a fonte parada (<c>IDLE_REPEAT_MS</c> em
/// <c>frontend/app/desktop-capture-video.ts</c>), e é sobre esse reenvio que o encoder do
/// Chromium gera o quadro-chave pedido. Por isso o descarte aqui não precisa de reforço
/// periódico no nativo — o WGC sem regiões sujas já não entregava nada com a janela parada.</para>
/// Testado em <c>WgcDirtyRegionGateTests</c>.
/// </summary>
public sealed class WgcDirtyRegionGate
{
    private bool _unpublishedChange = true; // o primeiro quadro sempre sai

    /// <summary>O quadro deve seguir para o pacer? <paramref name="dirtyRegionCount"/> null =
    /// o Windows não informa regiões (API ausente): sempre segue.</summary>
    public bool ShouldConsider(int? dirtyRegionCount)
    {
        if (dirtyRegionCount is null) return true;
        if (dirtyRegionCount > 0) _unpublishedChange = true;
        return _unpublishedChange;
    }

    /// <summary>O quadro considerado foi publicado: a mudança pendente saiu.</summary>
    public void Published() => _unpublishedChange = false;

    /// <summary>Recriação do frame pool (tamanho novo): o próximo quadro sai de qualquer forma.</summary>
    public void Reset() => _unpublishedChange = true;
}

// Escolha da camada do simulcast por quem assiste pelo SFU (ADR 0003, adendo de 2026-11-11). Medido no log pareado:
// quem transmite mandava a "f" estável em 1920x1032 e quem assistia recebeu a "h" (960x516) por 142 s seguidos — era o
// SFU escolhendo a camada pela própria estimativa de banda (priorityOrdering "asciibetical"), sem histerese. Agora a
// assinatura pede a "f" com priorityOrdering "none" (o SFU não troca sozinho) e esta decisão, com histerese, é a única
// que desce para a "h": só com problema sustentado na "f", volta depois de um bom tempo calmo, e nunca troca duas
// vezes seguidas perto. Cada troca custa um quadro-chave (o SFU pede um FIR), então trocar pouco é o objetivo.
// Puro, sem DOM: tests/sfu-layer.test.mjs.

export type SfuLayerRid = "f" | "h";

/** Janela em que se contam os segundos com problema na "f"… */
export const SFU_LAYER_WINDOW_MS = 10_000;
/** …e quantos (em ms de leituras com problema) dentro dela descem para a "h". */
export const SFU_LAYER_TROUBLE_MS = 6_000;
/** Calma seguida na "h" por este tempo antes de voltar para a "f". */
export const SFU_LAYER_CALM_MS = 30_000;
/** Nunca duas trocas mais perto que isto (inclui o começo da assinatura). */
export const SFU_LAYER_MIN_DWELL_MS = 15_000;
/** Perda acima disto num segundo conta como problema. */
export const SFU_LAYER_LOSS = 0.02;
/** Pedindo a "f" e recebendo bem menos que a maior resolução já vista (o SFU caiu na "h" porque a "f" sumiu,
 *  ridNotAvailable): por este tempo, pede a "f" de novo, no máximo a cada SFU_LAYER_REASSERT_MS. */
export const SFU_LAYER_LOW_RES_RATIO = 0.75;
export const SFU_LAYER_LOW_RES_MS = 5_000;
export const SFU_LAYER_REASSERT_MS = 15_000;

/** Uma leitura do inbound-rtp de vídeo da assinatura (contadores acumulados) e os pedidos de quadro-chave do resgate. */
export type SfuLayerProbe = { at: number; framesReceived: number; bytesReceived: number; packetsReceived: number; packetsLost: number; nackCount?: number; freezeCount: number; pliCount: number; keyframeRescues: number; frameWidth: number | null };

export type SfuLayerState = {
  preferred: SfuLayerRid;
  changedAt: number;
  /** Instantes (e duração) das leituras com problema dentro da janela. */
  trouble: { at: number; ms: number }[];
  calmSince: number | null;
  last: SfuLayerProbe | null;
  peakWidth: number;
  lowSince: number | null;
  reassertedAt: number;
};

export type SfuLayerReason = "trouble" | "calm" | "reassert";

export function sfuLayerIdle(at: number): SfuLayerState {
  return { preferred: "f", changedAt: at, trouble: [], calmSince: null, last: null, peakWidth: 0, lowSince: null, reassertedAt: Number.NEGATIVE_INFINITY };
}

/** Problema neste intervalo: perda acima do limiar, pedido de quadro-chave (do navegador ou do resgate), bytes chegando
 *  sem nenhum quadro completo, ou congelamento COM sinal de rede (pacote perdido ou retransmissão pedida). Congelamento
 *  sozinho é quem transmite mandando poucos quadros (tela parada, captura que reduziu o ritmo): o navegador conta o
 *  intervalo longo entre quadros como congelamento, mas a camada menor não traria um quadro a mais — no log de
 *  2026-11-11 isso derrubou para 960x386 com perda zero e a imagem nunca mais voltou ao Full HD. Sem byte nenhum é tela
 *  parada, não problema. */
export function sfuLayerTrouble(previous: SfuLayerProbe, next: SfuLayerProbe): boolean {
  const received = next.packetsReceived - previous.packetsReceived, lost = Math.max(0, next.packetsLost - previous.packetsLost);
  const lossy = received + lost > 0 && lost / (received + lost) > SFU_LAYER_LOSS;
  const stuck = next.bytesReceived > previous.bytesReceived && next.framesReceived <= previous.framesReceived;
  const networkSign = lost > 0 || (next.nackCount ?? 0) > (previous.nackCount ?? 0);
  const frozeOnNetwork = next.freezeCount > previous.freezeCount && networkSign;
  return frozeOnNetwork || lossy || next.pliCount > previous.pliCount || next.keyframeRescues > previous.keyframeRescues || stuck;
}

/** Um passo por leitura (~1 s). `request` = a camada a pedir agora ao SFU (null = nada); se o pedido falhar, quem chama
 *  descarta o estado novo e fica com o anterior. */
export function stepSfuLayer(state: SfuLayerState, probe: SfuLayerProbe): { state: SfuLayerState; request: SfuLayerRid | null; reason: SfuLayerReason | null } {
  const previous = state.last;
  // primeira leitura ou contador que voltou (faixa trocada): só guarda a referência
  if (!previous || probe.at <= previous.at || probe.bytesReceived < previous.bytesReceived || probe.framesReceived < previous.framesReceived)
    return { state: { ...state, last: probe }, request: null, reason: null };
  const at = probe.at;
  const bad = sfuLayerTrouble(previous, probe);
  const trouble = [...state.trouble.filter((item) => at - item.at < SFU_LAYER_WINDOW_MS), ...(bad ? [{ at, ms: Math.min(at - previous.at, 2_000) }] : [])];
  const calmSince = bad ? null : state.calmSince ?? at;
  const dwellOk = at - state.changedAt >= SFU_LAYER_MIN_DWELL_MS;
  const width = probe.frameWidth ?? 0;
  const next: SfuLayerState = { ...state, trouble, calmSince, last: probe };
  if (state.preferred === "f") {
    next.peakWidth = Math.max(state.peakWidth, width);
    if (dwellOk && trouble.reduce((sum, item) => sum + item.ms, 0) >= SFU_LAYER_TROUBLE_MS)
      return { state: { ...next, preferred: "h", changedAt: at, trouble: [], calmSince: null, lowSince: null }, request: "h", reason: "trouble" };
    const low = width > 0 && next.peakWidth > 0 && width < next.peakWidth * SFU_LAYER_LOW_RES_RATIO;
    next.lowSince = low ? state.lowSince ?? at : null;
    if (low && at - (next.lowSince as number) >= SFU_LAYER_LOW_RES_MS && at - state.reassertedAt >= SFU_LAYER_REASSERT_MS)
      return { state: { ...next, reassertedAt: at, lowSince: at }, request: "f", reason: "reassert" };
    return { state: next, request: null, reason: null };
  }
  if (dwellOk && calmSince !== null && at - calmSince >= SFU_LAYER_CALM_MS)
    return { state: { ...next, preferred: "f", changedAt: at, trouble: [], calmSince: null, lowSince: null }, request: "f", reason: "calm" };
  return { state: next, request: null, reason: null };
}

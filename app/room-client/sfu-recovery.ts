// Decisões puras da autorrecuperação de UMA sessão SFU
// (app/cloudflare-sfu.ts): classificar transporte e avaliar amostra de
// congelamento de vídeo. Sem imports: pode ser importado isoladamente em
// teste sem carregar o resto da árvore de módulos do app (api-client.ts
// etc.), e sem depender de RTCPeerConnection/getStats reais — só a lógica de
// decisão fica aqui; o cronômetro, os listeners e o parsing de
// RTCStatsReport continuam em cloudflare-sfu.ts. Ver
// tests/sfu-recovery.test.mjs.
//
// Não confundir com app/room-client/sfu-recovery-controller.ts: este arquivo
// decide SE uma sessão está com problema; o controller decide O QUE FAZER
// (fechar, recriar com backoff/epoch, até 3 tentativas, fallback) quando
// room-client.tsx é avisado de que está.

export type SfuTransportPhase = "connected" | "failed" | "disconnected" | "connecting" | null;

/**
 * Traduz o par (connectionState, iceConnectionState) do RTCPeerConnection do
 * SFU num evento de transporte. `null` significa "nada relevante mudou"
 * (ex.: connectionState "closed" depois que a própria sessão já fechou).
 */
export function classifyTransportState(connectionState: string, iceConnectionState: string): SfuTransportPhase {
  if (connectionState === "connected" || iceConnectionState === "connected" || iceConnectionState === "completed") return "connected";
  if (connectionState === "failed" || iceConnectionState === "failed") return "failed";
  if (connectionState === "disconnected" || iceConnectionState === "disconnected") return "disconnected";
  if (connectionState === "connecting" || connectionState === "new") return "connecting";
  return null;
}

/**
 * Depois da janela de tolerância de um `disconnected` isolado, só promove a
 * `failed` se o transporte continuar caído — reconsultando o estado atual em
 * vez do estado no instante em que o timer foi agendado, porque ele pode ter
 * se recomposto durante a espera.
 */
export function stillDownAfterGracePeriod(connectionState: string, iceConnectionState: string): boolean {
  return connectionState === "disconnected" || connectionState === "failed" ||
    iceConnectionState === "disconnected" || iceConnectionState === "failed";
}

export type FreezeSample = { lastFrames: number; lastBytes: number; lastAdvanceAt: number; consecutiveStalls: number; notified: boolean };
export type FreezeProbe = { framesDecoded: number; bytesReceived: number };
export type FreezeEvaluationOptions = {
  /** Tempo mínimo sem avanço de quadro antes de sequer considerar notificar. */
  stallThresholdMs: number;
  /** Quantas leituras seguidas (não só uma) precisam confirmar o travamento — evita reagir a uma amostra isolada de getStats(). */
  minConsecutiveStalls: number;
};

/**
 * Decide se `framesDecoded` parado é congelamento de verdade ou só conteúdo
 * estático legítimo (uma imagem parada reduz/zera a produção de quadros do
 * encoder sozinha, sem que nada esteja quebrado). O sinal que diferencia os
 * dois casos é `bytesReceived`: se os bytes continuam chegando mas o decoder
 * não produz quadro novo, é uma trava real (decodificação/render); se nem os
 * bytes avançam, não é assunto deste watchdog — ou o conteúdo real não
 * mudou (o encoder também para de mandar quando não há nada novo, mas ainda
 * assim envia atualizações periódicas via RTCP/keepalive) ou o transporte já
 * está caído, o que `classifyTransportState`/`connectionstatechange` cobre
 * separadamente. Exige `minConsecutiveStalls` leituras seguidas confirmando
 * antes de notificar — uma única amostra de `getStats()` pode ser um
 * artefato passageiro.
 */
export function evaluateFreezeSample(
  previous: FreezeSample | undefined,
  probe: FreezeProbe,
  nowMs: number,
  options: FreezeEvaluationOptions,
): { sample: FreezeSample; shouldNotify: boolean } {
  const framesAdvanced = !previous || probe.framesDecoded > previous.lastFrames;
  if (framesAdvanced) {
    return { sample: { lastFrames: probe.framesDecoded, lastBytes: probe.bytesReceived, lastAdvanceAt: nowMs, consecutiveStalls: 0, notified: false }, shouldNotify: false };
  }
  const bytesAdvanced = probe.bytesReceived > previous.lastBytes;
  if (!bytesAdvanced) {
    // Sem quadro novo E sem byte novo: não é o cenário que este watchdog
    // cobre (conteúdo real parado ou transporte já caído — outro mecanismo
    // cuida disso). Não acumula `consecutiveStalls` para não disparar um
    // falso positivo quando os bytes voltarem a fluir sem frame ainda.
    return { sample: { ...previous, lastBytes: probe.bytesReceived }, shouldNotify: false };
  }
  const consecutiveStalls = previous.consecutiveStalls + 1;
  const stalledForMs = nowMs - previous.lastAdvanceAt;
  const shouldNotify = stalledForMs >= options.stallThresholdMs && consecutiveStalls >= options.minConsecutiveStalls && !previous.notified;
  return {
    sample: { lastFrames: previous.lastFrames, lastBytes: probe.bytesReceived, lastAdvanceAt: previous.lastAdvanceAt, consecutiveStalls, notified: previous.notified || shouldNotify },
    shouldNotify,
  };
}

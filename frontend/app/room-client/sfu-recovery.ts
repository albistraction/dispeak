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
  // "failed" primeiro: o DTLS pode falhar (connectionState "failed") com o ICE
  // ainda "connected". Com "connected" avaliado antes, por OR, essa sessão
  // morta era tratada como saudável e nunca entrava em recuperação.
  if (connectionState === "failed" || iceConnectionState === "failed") return "failed";
  if (connectionState === "connected" || iceConnectionState === "connected" || iceConnectionState === "completed") return "connected";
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

// O proxy SFU do backend (SfuSessionRegistry) responde 400 com um `code`
// estável quando o REGISTRO que autoriza a sessão sumiu — o caso típico é um
// restart/deploy sem Redis, com a PeerConnection ainda viva no PoP da
// Cloudflare. Isso não é um erro "desta track": quem publica precisa
// republicar numa sessão nova, e quem assiste precisa pedir a republicação.
// O texto em pt-BR é a rede de segurança para um backend antigo sem `code`.
export type SfuProxyFailure = "session-invalid" | "remote-track-unavailable";
export const SFU_SESSION_INVALID_CODE = "sfu_session_invalid";
export const SFU_TRACK_UNAVAILABLE_CODE = "sfu_track_unavailable";

export function classifySfuProxyError(status: number | undefined, code: string | undefined, message: string | undefined): SfuProxyFailure | null {
  if (status !== 400) return null;
  if (code === SFU_SESSION_INVALID_CODE) return "session-invalid";
  if (code === SFU_TRACK_UNAVAILABLE_CODE) return "remote-track-unavailable";
  if (code) return null;
  if (message === "Sessão SFU inválida.") return "session-invalid";
  if (message === "Track remota indisponível nesta sala.") return "remote-track-unavailable";
  return null;
}

/** Erro tipado que CloudflareSfuSession lança no lugar do ApiError cru quando o registro do proxy sumiu (ver classifySfuProxyError). */
export class SfuProxyError extends Error {
  readonly failure: SfuProxyFailure;
  constructor(message: string, failure: SfuProxyFailure) { super(message); this.name = "SfuProxyError"; this.failure = failure; }
}

/** Primeira track pedida que a Cloudflare recusou (errorCode) ou devolveu sem mid; null quando todas vieram. Medido em
 *  2026-11-10: a sessão de quem transmitia caiu na Cloudflare, o app dele seguia anunciando a publicação, e quem assistia
 *  só repetia a assinatura. Agora vira "remote-track-unavailable" e pede a republicação (tests/sfu-track-gone.test.mjs). */
export function rejectedRemoteTrack(requested: number, tracks: readonly { mid?: string; errorCode?: string; errorDescription?: string }[] | undefined): { index: number; description: string | null } | null {
  for (let index = 0; index < requested; index++) {
    const track = tracks?.[index];
    if (!track?.mid || track.errorCode) return { index, description: track?.errorDescription || track?.errorCode || null };
  }
  return null;
}

export function sfuProxyFailureOf(error: unknown): SfuProxyFailure | null {
  return error instanceof SfuProxyError ? error.failure : null;
}

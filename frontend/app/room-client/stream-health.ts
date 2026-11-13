// Saúde da transmissão de tela (2026-10-30): o que o getStats() do sender de
// vídeo diz sobre o gargalo de quem transmite, quando baixar a captura de 60
// para 30 fps e quando a imagem de quem assiste travou. Puro — sem DOM — para
// o teste executar (tests/stream-health.test.mjs). A classificação segue a
// ideia do Fluxer (AGPL-3.0 — nenhum código copiado, só o critério).
import type { StreamStatsSnapshot } from "./stream-stats";

export type ScreenBottleneck = "capture" | "encode" | "network";

/** Captura abaixo desta fração do fps pedido = gargalo na captura (e, acima de 30 fps, candidata a baixar). */
export const CAPTURE_SHORTFALL_RATIO = 0.6;
/** Tempo seguido com a captura abaixo do pedido antes de baixar para 30 fps. */
export const CAPTURE_ADAPT_AFTER_MS = 5000;
export const CAPTURE_FALLBACK_FPS = 30;
/** Janela de leituras (uma a cada SCREEN_TUNE_INTERVAL_MS) que o diagnóstico compara. */
export const SCREEN_HEALTH_WINDOW_MS = 4000;
const MIN_WINDOW_MS = 1500;
/** Um diagnóstico só vira aviso depois de ficar igual por este tempo… */
export const BOTTLENECK_PERSIST_MS = 4000;
/** …e o mesmo aviso não volta antes disto. */
export const BOTTLENECK_REPEAT_MS = 60_000;
const NETWORK_TARGET_RATIO = 0.85;
const NETWORK_SEND_RATIO = 0.65;
const NETWORK_MAX_CPU_READINGS = 3;

export const SCREEN_BOTTLENECK_LABELS: Record<ScreenBottleneck, string> = { capture: "captura", encode: "codificação", network: "rede" };
export const SCREEN_BOTTLENECK_NOTICES: Record<ScreenBottleneck, { title: string; description: string }> = {
  capture: { title: "Seu computador não está conseguindo capturar o jogo rápido o bastante.", description: "Limite o fps do jogo (ex.: fps_max 120) ou use janela em tela cheia em vez de tela cheia exclusiva." },
  encode: { title: "Seu computador não está dando conta de codificar a transmissão.", description: "Feche programas pesados ou transmita a 30 fps." },
  network: { title: "Sua internet não está dando conta da transmissão.", description: "Pause downloads e outras transmissões ou transmita a 30 fps." },
};

/** Quadros/s da captura entre duas leituras, pelo contador media-source.frames; sem ele, o framesPerSecond da leitura mais nova. */
export function captureFpsBetween(previous: StreamStatsSnapshot, next: StreamStatsSnapshot): number | null {
  const elapsedMs = next.timestamp - previous.timestamp;
  if (previous.sourceFrames !== null && next.sourceFrames !== null && elapsedMs > 0 && next.sourceFrames >= previous.sourceFrames) return ((next.sourceFrames - previous.sourceFrames) * 1000) / elapsedMs;
  return next.captureFps;
}

/** Acrescenta a leitura e guarda só a janela. Leitura de outra direção ou com contador que voltou (faixa/sender trocado) recomeça a janela. */
export function pushScreenSample(samples: StreamStatsSnapshot[], next: StreamStatsSnapshot, windowMs = SCREEN_HEALTH_WINDOW_MS): StreamStatsSnapshot[] {
  const last = samples.at(-1);
  const restart = !last || last.direction !== next.direction || next.timestamp <= last.timestamp || next.frames < last.frames || next.bytes < last.bytes;
  return [...(restart ? [] : samples.filter((sample) => next.timestamp - sample.timestamp <= windowMs)), next];
}

/** Captura → codificação → rede, nessa ordem; null = nada a apontar (ou leituras insuficientes). `maxBitrate` é o teto pedido ao sender, em bps.
 *  `expectMotion` falso (Nitidez a 30 fps): tela parada não gera quadro novo e a captura "baixa" não é gargalo, então ela não é julgada. */
export function diagnoseScreenBottleneck(samples: StreamStatsSnapshot[], requestedFps: number, maxBitrate: number | null, expectMotion = true): ScreenBottleneck | null {
  const first = samples[0], last = samples.at(-1);
  if (!first || !last || last.direction !== "outbound") return null;
  const elapsedMs = last.timestamp - first.timestamp;
  if (elapsedMs < MIN_WINDOW_MS || !(requestedFps > 0)) return null;
  const captureFps = captureFpsBetween(first, last);
  if (expectMotion && captureFps !== null && captureFps < requestedFps * CAPTURE_SHORTFALL_RATIO) return "capture";
  const encodedFrames = last.frames - first.frames;
  if (first.totalEncodeTime !== null && last.totalEncodeTime !== null && encodedFrames > 0 && last.totalEncodeTime >= first.totalEncodeTime
    && ((last.totalEncodeTime - first.totalEncodeTime) / encodedFrames) * requestedFps >= 1) return "encode";
  const target = last.targetBitrate;
  const sentBps = ((last.bytes - first.bytes) * 8 * 1000) / elapsedMs;
  const cpuReadings = samples.filter((sample) => sample.qualityLimitationReason === "cpu").length;
  if (target !== null && maxBitrate !== null && maxBitrate > 0 && target < maxBitrate * NETWORK_TARGET_RATIO && sentBps > target * NETWORK_SEND_RATIO && cpuReadings < NETWORK_MAX_CPU_READINGS) return "network";
  return null;
}

/** Leitura nativa (capture.stats) mais velha que isto não vale: o app parou de mandar ou é antigo. */
export const NATIVE_CAPTURE_STATS_STALE_MS = 3000;
export type NativeCaptureReading = { at: number; sourceFps: number };

/** Captura nativa do Concord Desktop: a fonte está gerando quadros o bastante para uma captura
 *  "baixa" ser gargalo? Com o jogo em segundo plano (muitos reduzem o próprio fps) ou a tela sem
 *  mudança, o Windows entrega pouco quadro e isso não é culpa do computador. Sem leitura recente
 *  (app antigo), segue o critério de antes: espera movimento. */
export function nativeSourceExpectsMotion(reading: NativeCaptureReading | null, now: number, requestedFps: number): boolean {
  if (!reading || now - reading.at > NATIVE_CAPTURE_STATS_STALE_MS) return true;
  return reading.sourceFps >= requestedFps * CAPTURE_SHORTFALL_RATIO;
}

export type CaptureAdaptationState = { lowSince: number | null };
export const CAPTURE_ADAPTATION_IDLE: CaptureAdaptationState = { lowSince: null };

/** Baixar para 30 fps? Só com mais de 30 pedidos e a captura abaixo de 60% do pedido por CAPTURE_ADAPT_AFTER_MS seguidos. Leitura sem fps não decide nada. Nunca sobe de volta. */
export function stepCaptureAdaptation(state: CaptureAdaptationState, at: number, captureFps: number | null, requestedFps: number): { state: CaptureAdaptationState; lower: boolean } {
  if (!(requestedFps > CAPTURE_FALLBACK_FPS)) return { state: CAPTURE_ADAPTATION_IDLE, lower: false };
  if (captureFps === null) return { state, lower: false };
  if (captureFps >= requestedFps * CAPTURE_SHORTFALL_RATIO) return { state: CAPTURE_ADAPTATION_IDLE, lower: false };
  const lowSince = state.lowSince ?? at;
  return at - lowSince >= CAPTURE_ADAPT_AFTER_MS ? { state: CAPTURE_ADAPTATION_IDLE, lower: true } : { state: { lowSince }, lower: false };
}

export type BottleneckNoticeState = { candidate: ScreenBottleneck | null; since: number; stable: ScreenBottleneck | null; announcedAt: Partial<Record<ScreenBottleneck, number>> };
export const BOTTLENECK_NOTICE_IDLE: BottleneckNoticeState = { candidate: null, since: 0, stable: null, announcedAt: {} };

/** O diagnóstico só muda (`changed`) depois de BOTTLENECK_PERSIST_MS igual; avisa (`announce`) quando muda para um gargalo que não foi avisado nos últimos BOTTLENECK_REPEAT_MS. */
export function stepBottleneckNotice(state: BottleneckNoticeState, diagnosis: ScreenBottleneck | null, now: number): { state: BottleneckNoticeState; changed: boolean; announce: ScreenBottleneck | null } {
  const next = diagnosis === state.candidate ? state : { ...state, candidate: diagnosis, since: now };
  if (now - next.since < BOTTLENECK_PERSIST_MS || next.candidate === next.stable) return { state: next, changed: false, announce: null };
  const kind = next.candidate;
  const last = kind ? next.announcedAt[kind] : undefined;
  const announce = kind && (last === undefined || now - last >= BOTTLENECK_REPEAT_MS) ? kind : null;
  return { state: { ...next, stable: kind, announcedAt: announce ? { ...next.announcedAt, [announce]: now } : next.announcedAt }, changed: true, announce };
}

/** Marca um gargalo como já avisado (ex.: o aviso de "passou para 30 fps" já explicou a captura). */
export function markBottleneckAnnounced(state: BottleneckNoticeState, kind: ScreenBottleneck, now: number): BottleneckNoticeState {
  return { ...state, announcedAt: { ...state.announcedAt, [kind]: now } };
}

/** Quem assiste: sem quadro novo por mais que isto = "carregando"; mais que STREAM_STALL_FROZEN_MS = travou.
 *  Acima de 1 s de propósito (2026-11-13): com a imagem parada (vídeo pausado na tela transmitida) o navegador de quem
 *  transmite manda só 1 quadro por segundo, e com 700 ms o "carregando" piscava a cada segundo com a conexão perfeita. */
export const STREAM_STALL_LOADING_MS = 1_500;
export const STREAM_STALL_FROZEN_MS = 4000;
export type StreamStallPhase = "playing" | "loading" | "stalled";

export function streamStallPhase(sinceLastFrameMs: number): StreamStallPhase {
  return sinceLastFrameMs > STREAM_STALL_FROZEN_MS ? "stalled" : sinceLastFrameMs > STREAM_STALL_LOADING_MS ? "loading" : "playing";
}

// Vigia do ENVIO (quem transmite pelo SFU). O watchdog de congelamento da
// CloudflareSfuSession só olha o que a sessão RECEBE; quem só transmite nunca
// era avisado de que a própria publicação parou de chegar ao SFU (PoP perdeu a
// sessão, caminho de volta morto) — a UI seguia "ao vivo" sem ninguém ver nada.
//
// O único sinal inequívoco é: os pacotes de vídeo CONTINUAM saindo
// (outbound-rtp.packetsSent andando) e o SFU NÃO confirma nada do que recebeu
// (remote-inbound-rtp.roundTripTimeMeasurements parado) por OUTBOUND_STALL_MS.
// Envio parado NÃO é falha: tela estática com contentHint "detail" (o Chrome em
// "zero-hertz" para de emitir pacotes), captura nativa pausada ou janela
// minimizada param os pacotes de propósito — e, sem pacote, o SFU também não
// tem o que relatar. Os dois parados é ambíguo e fica com o transporte
// (connectionstatechange → "failed"), nunca com este vigia. Revisão de
// 2026-11-01: a versão anterior disparava com só os pacotes parados e virava um
// laço de recuperação a cada 10–15 s com um PDF aberto.
export const OUTBOUND_STALL_MS = 10_000;
export const OUTBOUND_STALL_MIN_READINGS = 3;

export type OutboundProbe = { at: number; packetsSent: number | null; remoteReports: number | null; sending: boolean };
export type OutboundStallState = { packetsSent: number; remoteReports: number; reportsAdvancedAt: number; packetsAtReportsAdvance: number; flowingReadings: number; notified: boolean };

/** Uma leitura por ciclo do afinador. `stalled` só fica verdadeiro UMA vez por episódio (até o SFU voltar a confirmar). */
export function evaluateOutboundStall(previous: OutboundStallState | null, probe: OutboundProbe, thresholdMs = OUTBOUND_STALL_MS, minReadings = OUTBOUND_STALL_MIN_READINGS): { state: OutboundStallState | null; stalled: boolean } {
  // Faixa pausada/mutada/encerrada ou navegador sem um dos contadores: não há como julgar.
  if (!probe.sending || probe.packetsSent === null || probe.remoteReports === null) return { state: null, stalled: false };
  const fresh = (): OutboundStallState => ({ packetsSent: probe.packetsSent!, remoteReports: probe.remoteReports!, reportsAdvancedAt: probe.at, packetsAtReportsAdvance: probe.packetsSent!, flowingReadings: 0, notified: false });
  // Contador que voltou (sender/faixa trocados) é um começo novo, não um travamento.
  if (!previous || probe.packetsSent < previous.packetsSent || probe.remoteReports < previous.remoteReports) return { state: fresh(), stalled: false };
  if (probe.remoteReports !== previous.remoteReports) return { state: fresh(), stalled: false }; // o SFU confirmou: tudo certo
  const packetsFlowingNow = probe.packetsSent > previous.packetsSent;
  const flowingReadings = packetsFlowingNow ? previous.flowingReadings + 1 : previous.flowingReadings;
  const isStalled = probe.at - previous.reportsAdvancedAt >= thresholdMs && flowingReadings >= minReadings && probe.packetsSent > previous.packetsAtReportsAdvance;
  return {
    state: { packetsSent: probe.packetsSent, remoteReports: probe.remoteReports, reportsAdvancedAt: previous.reportsAdvancedAt, packetsAtReportsAdvance: previous.packetsAtReportsAdvance, flowingReadings, notified: previous.notified || isStalled },
    stalled: isStalled && !previous.notified,
  };
}

// Freio ENTRE episódios disparados pelo vigia: mesmo um sinal certo não pode
// virar um laço que fecha a sessão SFU compartilhada (e a imagem de quem
// assiste) a cada poucos segundos. No máximo uma recuperação por janela, que
// começa em 60 s e dobra a cada disparo até 16 min.
export const OUTBOUND_RECOVERY_MIN_GAP_MS = 60_000;
export const OUTBOUND_RECOVERY_MAX_GAP_MS = 16 * 60_000;
export type OutboundRecoveryGate = { nextAllowedAt: number; gapMs: number };
export const OUTBOUND_RECOVERY_GATE_IDLE: OutboundRecoveryGate = { nextAllowedAt: 0, gapMs: OUTBOUND_RECOVERY_MIN_GAP_MS };

/** O vigia disparou em `now`: recupera agora (`allowed`) e empurra a próxima janela, ou ignora este disparo. */
export function stepOutboundRecoveryGate(gate: OutboundRecoveryGate, now: number): { gate: OutboundRecoveryGate; allowed: boolean } {
  if (now < gate.nextAllowedAt) return { gate, allowed: false };
  return { gate: { nextAllowedAt: now + gate.gapMs, gapMs: Math.min(gate.gapMs * 2, OUTBOUND_RECOVERY_MAX_GAP_MS) }, allowed: true };
}

type RawOutboundStat = { type?: string; kind?: string; mediaType?: string; [key: string]: unknown };
const finiteOrNull = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;

/** Os dois contadores do vigia, lidos do relatório do sender de vídeo. Sem o campo no navegador = null (o sinal é ignorado, nunca dispara sozinho). */
export function readOutboundProbe(report: Iterable<RawOutboundStat>, at: number, sending: boolean): OutboundProbe {
  const stats = [...report];
  const isVideoStat = (stat: RawOutboundStat) => stat.kind === "video" || stat.mediaType === "video";
  const outbound = stats.filter((stat) => stat.type === "outbound-rtp" && isVideoStat(stat));
  const remote = stats.filter((stat) => stat.type === "remote-inbound-rtp" && isVideoStat(stat));
  const sum = (items: RawOutboundStat[], key: string) => {
    const values = items.map((item) => finiteOrNull(item[key])).filter((value): value is number => value !== null);
    return values.length ? values.reduce((total, value) => total + value, 0) : null;
  };
  return { at, packetsSent: sum(outbound, "packetsSent"), remoteReports: sum(remote, "roundTripTimeMeasurements"), sending };
}

/** Quem transmite pelo app desktop minimizou a janela: o Windows não entrega quadro dela,
 *  então quem assiste vê este aviso em vez do "Carregando…" sem fim. */
export function streamMinimizedMessage(displayName: string): string {
  return displayName.trim() ? `${displayName.trim()} minimizou a janela transmitida` : "A janela transmitida foi minimizada";
}

/** Sessões cuja janela transmitida está minimizada; devolve o mesmo Set quando nada muda (sem re-render). */
export function withSourceMinimized(current: ReadonlySet<string>, sessionId: string, minimized: boolean): ReadonlySet<string> {
  if (current.has(sessionId) === minimized) return current;
  const next = new Set(current);
  if (minimized) next.add(sessionId);
  else next.delete(sessionId);
  return next;
}

export function streamStallMessage(displayName: string): string {
  return displayName.trim() ? `A transmissão travou — aguardando imagem de ${displayName.trim()}` : "A transmissão travou — aguardando imagem";
}

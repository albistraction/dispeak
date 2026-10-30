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

/** Quem assiste: sem quadro novo por mais que isto = "carregando"; mais que STREAM_STALL_FROZEN_MS = travou. */
export const STREAM_STALL_LOADING_MS = 700;
export const STREAM_STALL_FROZEN_MS = 4000;
export type StreamStallPhase = "playing" | "loading" | "stalled";

export function streamStallPhase(sinceLastFrameMs: number): StreamStallPhase {
  return sinceLastFrameMs > STREAM_STALL_FROZEN_MS ? "stalled" : sinceLastFrameMs > STREAM_STALL_LOADING_MS ? "loading" : "playing";
}

export function streamStallMessage(displayName: string): string {
  return displayName.trim() ? `A transmissão travou — aguardando imagem de ${displayName.trim()}` : "A transmissão travou — aguardando imagem";
}

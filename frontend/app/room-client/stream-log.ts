// Log da transmissão para caçar engasgo: uma linha por segundo, montada a partir de duas leituras do getStats()
// da mesma faixa (mais os contadores do worker de E2EE). Puro, sem DOM (tests/stream-log.test.mjs). Só lê
// estatística local; nada sai do navegador além do que a pessoa copiar e colar.
import type { E2eeCounters } from "./e2ee";

type RawStats = { type?: string; kind?: string; mediaType?: string; id?: string; [key: string]: unknown };

export type StreamLogCounters = {
  direction: "in" | "out";
  timestamp: number;
  codec: string | null;
  implementation: string | null;
  hardware: boolean | null;
  width: number | null;
  height: number | null;
  bytes: number;
  /** recebidos (in) / codificados (out) */
  framesIn: number;
  /** decodificados (in) / enviados (out) */
  framesOut: number;
  framesDropped: number;
  freezeCount: number;
  freezeSeconds: number;
  keyFrames: number;
  pli: number;
  fir: number;
  nack: number;
  packetsLost: number;
  jitterMs: number | null;
  jitterBufferDelay: number;
  jitterBufferEmitted: number;
  /** totalDecodeTime (in) / totalEncodeTime (out), em segundos */
  codecTime: number;
  hugeFrames: number;
  retransmitted: number;
  packetsSent: number;
  packetSendDelay: number;
  sourceFrames: number | null;
  qualityLimitation: string | null;
  layers: string | null;
};

export type StreamLogEntry = Record<string, string | number | boolean | null> & { problem: boolean };

const num = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const opt = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
const isVideo = (stat: RawStats) => stat.kind === "video" || stat.mediaType === "video";

/** Contadores da camada de maior resolução (como o painel). No envio, `layers` resume cada camada: "f 1440x900@33 h 720x450@33". */
export function readStreamLogCounters(report: Iterable<RawStats>): StreamLogCounters | null {
  const stats = [...report];
  const byId = new Map(stats.map((stat) => [stat.id, stat]));
  const rtps = stats.filter((stat) => (stat.type === "outbound-rtp" || stat.type === "inbound-rtp") && isVideo(stat))
    .sort((left, right) => num(right.frameWidth) - num(left.frameWidth));
  const rtp = rtps[0];
  if (!rtp) return null;
  const out = rtp.type === "outbound-rtp";
  const codec = typeof rtp.codecId === "string" ? byId.get(rtp.codecId) : undefined;
  const source = stats.find((stat) => stat.type === "media-source" && isVideo(stat));
  const implementation = out ? rtp.encoderImplementation : rtp.decoderImplementation;
  const hardware = out ? rtp.powerEfficientEncoder : rtp.powerEfficientDecoder;
  const layers = out ? rtps.filter((stat) => stat.type === "outbound-rtp")
    .map((stat) => `${typeof stat.rid === "string" ? stat.rid : "-"} ${opt(stat.frameWidth) ?? "?"}x${opt(stat.frameHeight) ?? "?"}@${opt(stat.framesPerSecond) ?? 0}`).join(" ") : null;
  return {
    direction: out ? "out" : "in",
    timestamp: num(rtp.timestamp),
    codec: typeof codec?.mimeType === "string" ? codec.mimeType.replace(/^video\//i, "") : null,
    implementation: typeof implementation === "string" ? implementation : null,
    hardware: typeof hardware === "boolean" ? hardware : null,
    width: opt(rtp.frameWidth),
    height: opt(rtp.frameHeight),
    bytes: num(out ? rtp.bytesSent : rtp.bytesReceived),
    framesIn: num(out ? rtp.framesEncoded : rtp.framesReceived),
    framesOut: num(out ? rtp.framesSent : rtp.framesDecoded),
    framesDropped: num(rtp.framesDropped),
    freezeCount: num(rtp.freezeCount),
    freezeSeconds: num(rtp.totalFreezesDuration),
    keyFrames: num(out ? rtp.keyFramesEncoded : rtp.keyFramesDecoded),
    pli: num(rtp.pliCount),
    fir: num(rtp.firCount),
    nack: num(rtp.nackCount),
    packetsLost: num(rtp.packetsLost),
    jitterMs: out || opt(rtp.jitter) === null ? null : num(rtp.jitter) * 1000,
    jitterBufferDelay: num(rtp.jitterBufferDelay),
    jitterBufferEmitted: num(rtp.jitterBufferEmittedCount),
    codecTime: num(out ? rtp.totalEncodeTime : rtp.totalDecodeTime),
    hugeFrames: num(rtp.hugeFramesSent),
    retransmitted: num(rtp.retransmittedPacketsSent),
    packetsSent: num(rtp.packetsSent),
    packetSendDelay: num(rtp.totalPacketSendDelay),
    sourceFrames: out ? opt(source?.frames) : null,
    qualityLimitation: out && typeof rtp.qualityLimitationReason === "string" ? rtp.qualityLimitationReason : null,
    layers,
  };
}

const round = (value: number, digits = 0) => { const factor = 10 ** digits; return Math.round(value * factor) / factor; };
const perFrameMs = (seconds: number, frames: number) => frames > 0 ? round((seconds * 1000) / frames, 1) : null;

/** Uma linha do log entre duas leituras. null sem leitura anterior compatível (faixa trocada, contador que voltou). */
export function streamLogEntry(previous: StreamLogCounters | null, next: StreamLogCounters, e2ee: E2eeCounters | null = null, previousE2ee: E2eeCounters | null = null, wallClock = Date.now()): StreamLogEntry | null {
  if (!previous || previous.direction !== next.direction) return null;
  const elapsed = (next.timestamp - previous.timestamp) / 1000;
  if (!(elapsed > 0) || next.bytes < previous.bytes || next.framesIn < previous.framesIn) return null;
  const delta = (key: keyof StreamLogCounters) => Math.max(0, (next[key] as number) - (previous[key] as number));
  const rate = (key: keyof StreamLogCounters) => round(delta(key) / elapsed, 1);
  const e2eeFrames = e2ee && previousE2ee ? Math.max(0, (e2ee.videoFrames ?? 0) - (previousE2ee.videoFrames ?? 0)) : 0;
  const dropped = (key: "droppedNoKey" | "droppedInvalid" | "droppedPlain") => e2ee && previousE2ee ? Math.max(0, (e2ee[key] ?? 0) - (previousE2ee[key] ?? 0)) : 0;
  const crypto = {
    // quadros que a decifragem descartou neste segundo: sem a chave, inválidos ou em claro (todas as faixas da sessão SFU)
    e2eeNoKey: dropped("droppedNoKey"),
    e2eeInvalid: dropped("droppedInvalid"),
    e2eePlain: dropped("droppedPlain"),
    // pedidos de quadro-chave do resgate (keyframe-rescue.ts) neste segundo; kfNoApi = navegador sem como pedir
    kfReq: e2ee && previousE2ee ? Math.max(0, (e2ee.keyframeRequests ?? 0) - (previousE2ee.keyframeRequests ?? 0)) : 0,
    kfNoApi: e2ee && previousE2ee ? Math.max(0, (e2ee.keyframeUnsupported ?? 0) - (previousE2ee.keyframeUnsupported ?? 0)) : 0,
    e2eeMs: e2ee && previousE2ee && e2eeFrames > 0 ? round(((e2ee.videoMs ?? 0) - (previousE2ee.videoMs ?? 0)) / e2eeFrames, 2) : null,
    e2eeMaxMs: e2ee?.videoMaxMs === undefined ? null : round(e2ee.videoMaxMs, 1),
    gapMaxMs: e2ee?.videoGapMaxMs === undefined ? null : round(e2ee.videoGapMaxMs),
  };
  const common = { at: new Date(wallClock).toISOString().slice(11, 19), dir: next.direction, kbps: round((delta("bytes") * 8) / elapsed / 1000), res: next.width && next.height ? `${next.width}x${next.height}` : null };
  if (next.direction === "in") {
    const emitted = delta("jitterBufferEmitted");
    const entry = {
      ...common,
      rx: rate("framesIn"),
      dec: rate("framesOut"),
      drop: delta("framesDropped"),
      freeze: delta("freezeCount"),
      freezeMs: round(delta("freezeSeconds") * 1000),
      key: delta("keyFrames"),
      pli: delta("pli"),
      nack: delta("nack"),
      lost: delta("packetsLost"),
      jitterMs: next.jitterMs === null ? null : round(next.jitterMs, 1),
      bufferMs: emitted > 0 ? round((delta("jitterBufferDelay") * 1000) / emitted) : null,
      decMs: perFrameMs(delta("codecTime"), delta("framesOut")),
      ...crypto,
    };
    return { ...entry, problem: entry.freeze > 0 || entry.drop > 0 || entry.lost > 0 || entry.pli > 0 || entry.e2eeNoKey + entry.e2eeInvalid + entry.e2eePlain > 0 };
  }
  const sent = delta("packetsSent");
  const entry = {
    ...common,
    cap: previous.sourceFrames === null || next.sourceFrames === null ? null : round(Math.max(0, next.sourceFrames - previous.sourceFrames) / elapsed, 1),
    enc: rate("framesIn"),
    sent: rate("framesOut"),
    key: delta("keyFrames"),
    huge: delta("hugeFrames"),
    pli: delta("pli"),
    fir: delta("fir"),
    nack: delta("nack"),
    rtx: delta("retransmitted"),
    encMs: perFrameMs(delta("codecTime"), delta("framesIn")),
    sendDelayMs: sent > 0 ? round((delta("packetSendDelay") * 1000) / sent, 1) : null,
    lim: next.qualityLimitation,
    layers: next.layers,
    ...crypto,
  };
  return { ...entry, problem: (entry.lim !== null && entry.lim !== "none") || entry.huge > 0 || entry.pli > 0 || entry.fir > 0 || entry.e2eeNoKey + entry.e2eeInvalid > 0 };
}

export const STREAM_LOG_LIMIT = 600;

/** Texto para colar: cabeçalho com navegador/codec/implementação e uma linha JSON por segundo. */
export function formatStreamLog(entries: readonly StreamLogEntry[], meta: { userAgent: string; codec: string | null; implementation: string | null; hardware: boolean | null; requestedFps: number | null }): string {
  const header = { log: "dispeak-transmissao", version: 1, generatedAt: new Date().toISOString(), ...meta, seconds: entries.length, problemSeconds: entries.filter((entry) => entry.problem).length };
  return [JSON.stringify(header), ...entries.map((entry) => JSON.stringify(entry))].join("\n");
}

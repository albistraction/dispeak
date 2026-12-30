// Log da transmissão para caçar engasgo: uma linha por segundo, montada a partir de duas leituras do getStats()
// da mesma faixa (mais os contadores do worker de E2EE). Puro, sem DOM (tests/stream-log.test.mjs). Só lê
// estatística local; sai do navegador só o que a pessoa copiar e colar e, com transmissão ruim de verdade, o relatório
// automático (quality-report.ts, ADR 0006) — as mesmas linhas, nunca mídia, IP ou candidato ICE.
import type { DesktopAudioStats } from "../desktop-capture-audio";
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
  /** pacotes RTP recebidos (in); 0 no envio */
  packetsReceived: number;
  /** maior fractionLost (em %) que quem recebe reportou no remote-inbound-rtp de vídeo (out); null sem relatório */
  remoteLossPct: number | null;
  packetSendDelay: number;
  sourceFrames: number | null;
  qualityLimitation: string | null;
  layers: string | null;
  /** Cada camada de vídeo do envio (simulcast "f"/"h"), na ordem de resolução; vazio no recebimento. */
  layerStats: StreamLogLayer[];
  /** availableOutgoingBitrate (out) / availableIncomingBitrate (in) do par de candidatos em uso, em kbps. */
  availableKbps: number | null;
  /** Teto automático da tela em vigor (prioridade da voz / upload), em kbps; null = livre (vale o teto da qualidade). Só no envio. */
  ceilingKbps: number | null;
  /** rid da camada recebida, se o navegador expuser no inbound-rtp (atrás do SFU o Chromium costuma não expor). */
  rid: string | null;
};

export type StreamLogLayer = {
  rid: string;
  width: number | null;
  height: number | null;
  /** framesPerSecond do navegador */
  fps: number | null;
  bytes: number;
  framesEncoded: number;
  /** outbound-rtp.active: false = a camada está desligada no sender. */
  active: boolean | null;
  targetBitrate: number | null;
  limitation: string | null;
  /** qualityLimitationResolutionChanges: trocas de resolução feitas pela adaptação do próprio encoder (acumulado). */
  resolutionChanges: number;
  implementation: string | null;
  hardware: boolean | null;
};

export type StreamLogEntry = Record<string, string | number | boolean | null> & { problem: boolean };

const num = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const opt = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
const str = (value: unknown) => typeof value === "string" ? value : null;
const isVideo = (stat: RawStats) => stat.kind === "video" || stat.mediaType === "video";

function selectedPair(stats: RawStats[], byId: Map<unknown, RawStats>): RawStats | undefined {
  const transport = stats.find((stat) => stat.type === "transport" && typeof stat.selectedCandidatePairId === "string");
  return (transport ? byId.get(transport.selectedCandidatePairId) : undefined)
    ?? stats.find((stat) => stat.type === "candidate-pair" && stat.state === "succeeded" && (stat.nominated === true || stat.selected === true));
}

/** Contadores da camada de maior resolução (como o painel). No envio, `layers` resume cada camada: "f 1440x900@33 h 720x450@33",
 *  e `layerStats` guarda os contadores de cada uma (a linha do log sai com campos por rid: fRes, fKbps, hRes…).
 *  `ceilingKbps`: o teto automático em vigor, que não está no getStats (quem chama passa). */
export function readStreamLogCounters(report: Iterable<RawStats>, ceilingKbps: number | null = null): StreamLogCounters | null {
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
  const outLayers = out ? rtps.filter((stat) => stat.type === "outbound-rtp") : [];
  const layerStats = outLayers.map((stat, index): StreamLogLayer => ({
    rid: str(stat.rid) ?? `l${index}`,
    width: opt(stat.frameWidth),
    height: opt(stat.frameHeight),
    fps: opt(stat.framesPerSecond),
    bytes: num(stat.bytesSent),
    framesEncoded: num(stat.framesEncoded),
    active: typeof stat.active === "boolean" ? stat.active : null,
    targetBitrate: opt(stat.targetBitrate),
    limitation: str(stat.qualityLimitationReason),
    resolutionChanges: num(stat.qualityLimitationResolutionChanges),
    implementation: str(stat.encoderImplementation),
    hardware: typeof stat.powerEfficientEncoder === "boolean" ? stat.powerEfficientEncoder : null,
  }));
  const remoteLoss = out ? stats.filter((stat) => stat.type === "remote-inbound-rtp" && isVideo(stat) && opt(stat.fractionLost) !== null).map((stat) => num(stat.fractionLost)) : [];
  const pair = selectedPair(stats, byId);
  const available = opt(out ? pair?.availableOutgoingBitrate : pair?.availableIncomingBitrate);
  const layers = out ? outLayers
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
    packetsReceived: out ? 0 : num(rtp.packetsReceived),
    remoteLossPct: remoteLoss.length ? round(Math.max(...remoteLoss) * 100, 1) : null,
    packetSendDelay: num(rtp.totalPacketSendDelay),
    sourceFrames: out ? opt(source?.frames) : null,
    qualityLimitation: out && typeof rtp.qualityLimitationReason === "string" ? rtp.qualityLimitationReason : null,
    layers,
    layerStats,
    availableKbps: available === null ? null : Math.round(available / 1000),
    ceilingKbps: out ? ceilingKbps : null,
    rid: out ? null : str(rtp.rid),
  };
}

const round = (value: number, digits = 0) => { const factor = 10 ** digits; return Math.round(value * factor) / factor; };
const perFrameMs = (seconds: number, frames: number) => frames > 0 ? round((seconds * 1000) / frames, 1) : null;
const resolution = (counters: { width: number | null; height: number | null }) => counters.width && counters.height ? `${counters.width}x${counters.height}` : null;

/** Campos por camada do envio, com o rid como prefixo: `fRes`, `fFps` (do navegador), `fEnc` (quadros codificados/s medidos —
 *  0 com a camada parada), `fKbps`, `fTgtKbps` (targetBitrate), `fLim`, `fResChg` (trocas de resolução do encoder neste
 *  segundo), `fActive`, `fImpl`, `fHw`; idem `h…`. Camada sem leitura anterior sai sem as taxas. */
function layerFields(previous: StreamLogLayer[], next: StreamLogLayer[], elapsed: number): Record<string, string | number | boolean | null> {
  const fields: Record<string, string | number | boolean | null> = {};
  for (const layer of next) {
    const before = previous.find((item) => item.rid === layer.rid);
    const valid = before !== undefined && layer.bytes >= before.bytes && layer.framesEncoded >= before.framesEncoded;
    const key = layer.rid;
    fields[`${key}Res`] = resolution(layer);
    fields[`${key}Fps`] = layer.fps;
    fields[`${key}Enc`] = valid ? round((layer.framesEncoded - before.framesEncoded) / elapsed, 1) : null;
    fields[`${key}Kbps`] = valid ? round(((layer.bytes - before.bytes) * 8) / elapsed / 1000) : null;
    fields[`${key}TgtKbps`] = layer.targetBitrate === null ? null : round(layer.targetBitrate / 1000);
    fields[`${key}Lim`] = layer.limitation;
    fields[`${key}ResChg`] = before === undefined ? null : Math.max(0, layer.resolutionChanges - before.resolutionChanges);
    fields[`${key}Active`] = layer.active;
    fields[`${key}Impl`] = layer.implementation;
    fields[`${key}Hw`] = layer.hardware;
  }
  return fields;
}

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
  const common = { at: new Date(wallClock).toISOString().slice(11, 19), dir: next.direction, kbps: round((delta("bytes") * 8) / elapsed / 1000), res: resolution(next) };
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
      // pacotes que chegaram neste segundo: com `lost`, dá a perda em % (quality-report.ts)
      rxPkts: delta("packetsReceived"),
      jitterMs: next.jitterMs === null ? null : round(next.jitterMs, 1),
      bufferMs: emitted > 0 ? round((delta("jitterBufferDelay") * 1000) / emitted) : null,
      decMs: perFrameMs(delta("codecTime"), delta("framesOut")),
      // a resolução recebida mudou neste segundo: com a "f" de quem transmite parada no mesmo instante, foi o SFU trocando de camada
      resChg: resolution(previous) !== resolution(next),
      rid: next.rid,
      availInKbps: next.availableKbps,
      ...crypto,
    };
    return { ...entry, problem: entry.freeze > 0 || entry.drop > 0 || entry.lost > 0 || entry.pli > 0 || entry.e2eeNoKey + entry.e2eeInvalid + entry.e2eePlain > 0 };
  }
  const sent = delta("packetsSent");
  const perLayer = layerFields(previous.layerStats, next.layerStats, elapsed);
  const encoded = next.layerStats.map((layer) => perLayer[`${layer.rid}Enc`]);
  // camada desligada, trocando de resolução pelo encoder ou parada (0 quadros/s enquanto outra codifica) também é problema
  const layerTrouble = next.layerStats.some((layer) => layer.active === false || ((perLayer[`${layer.rid}ResChg`] as number | null) ?? 0) > 0)
    || (encoded.includes(0) && encoded.some((value) => typeof value === "number" && value > 0));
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
    pkts: sent,
    // perda reportada por quem recebe (remote-inbound-rtp.fractionLost, em %)
    rLossPct: next.remoteLossPct,
    encMs: perFrameMs(delta("codecTime"), delta("framesIn")),
    sendDelayMs: sent > 0 ? round((delta("packetSendDelay") * 1000) / sent, 1) : null,
    lim: next.qualityLimitation,
    layers: next.layers,
    availKbps: next.availableKbps,
    ceilKbps: next.ceilingKbps,
    ...perLayer,
    ...crypto,
  };
  return { ...entry, problem: (entry.lim !== null && entry.lim !== "none") || entry.huge > 0 || entry.pli > 0 || entry.fir > 0 || entry.e2eeNoKey + entry.e2eeInvalid > 0 || layerTrouble };
}

export const STREAM_LOG_LIMIT = 600;

/** Estado de quem lê o log segundo a segundo: a leitura anterior de cada fonte (vídeo, E2EE, som da tela). */
export type StreamLogReader = { counters: StreamLogCounters | null; e2ee: E2eeCounters | null; audio: ScreenAudioSnapshot | null; sharedAudio: SharedAudioSnapshot | null };
export const streamLogReaderIdle = (): StreamLogReader => ({ counters: null, e2ee: null, audio: null, sharedAudio: null });

/** Um segundo do log a partir de uma leitura nova: usado pelo painel de depuração e pelo coletor do relatório automático
 *  (quality-report.ts), que leem do mesmo jeito. `audio` undefined = a fonte não tem som de tela (minha tela, webcam).
 *  `sharedAudio`: o som da MINHA tela; undefined = a fonte não é a minha tela. */
export function stepStreamLog(reader: StreamLogReader, counters: StreamLogCounters, e2ee: E2eeCounters | null, audio: ScreenAudioSnapshot | null | undefined, wallClock = Date.now(), sharedAudio?: SharedAudioSnapshot | null): { reader: StreamLogReader; entry: StreamLogEntry | null } {
  const base = streamLogEntry(reader.counters, counters, e2ee, reader.e2ee, wallClock);
  const withShared = base && sharedAudio !== undefined ? { ...base, ...sharedAudioFields(reader.sharedAudio, sharedAudio) } : base;
  const entry = withShared && audio !== undefined ? { ...withShared, ...screenAudioFields(reader.audio, audio, reader.counters ? counters.timestamp - reader.counters.timestamp : 1000) } : withShared;
  return { reader: { counters, e2ee: e2ee ? { ...e2ee } : null, audio: audio === undefined ? reader.audio : audio, sharedAudio: sharedAudio === undefined ? reader.sharedAudio : sharedAudio }, entry };
}

/** Acrescenta a linha e corta o começo além de `limit` (no lugar). */
export function appendStreamLog(log: StreamLogEntry[], entry: StreamLogEntry, limit = STREAM_LOG_LIMIT) {
  log.push(entry);
  if (log.length > limit) log.splice(0, log.length - limit);
}

/** Texto para colar: cabeçalho com navegador/codec/implementação e uma linha JSON por segundo. */
export function formatStreamLog(entries: readonly StreamLogEntry[], meta: { userAgent: string; codec: string | null; implementation: string | null; hardware: boolean | null; requestedFps: number | null }): string {
  const header = { log: "dispeak-transmissao", version: 1, generatedAt: new Date().toISOString(), ...meta, seconds: entries.length, problemSeconds: entries.filter((entry) => entry.problem).length };
  return [JSON.stringify(header), ...entries.map((entry) => JSON.stringify(entry))].join("\n");
}

// ── Áudio da tela assistida no log (2026-11-11: "não sai som") ─────────────────────────────────────────────────────────
// O som da tela toca num <audio> próprio (o <video> é sempre mudo); quando ele cala, o log precisa dizer em que ponto:
// faixa não chegou, chegou sem pacote, chegou em silêncio, o <audio> está pausado/mudo/com faixa velha, ou o autoplay
// travou. Uma foto por segundo vinda de room-client.tsx (readScreenAudioSnapshot) mais o inbound-rtp de áudio.

/** Contadores do inbound-rtp de áudio da faixa da tela. */
export type ScreenAudioInbound = { bytes: number; packets: number; packetsLost: number; audioLevel: number | null; samples: number; concealed: number };

export type ScreenAudioSnapshot = {
  /** faixas de áudio vivas na transmissão / quantas delas estão `muted` (sem mídia chegando) */
  tracks: number;
  tracksMuted: number;
  /** <audio> da tela: inexistente, sem fonte, tocando ou pausado */
  element: "none" | "empty" | "playing" | "paused" | "player";
  elementMuted: boolean | null;
  elementVolume: number | null;
  /** o srcObject do <audio> não tem as faixas vivas atuais (ficou com faixa velha) */
  stale: boolean;
  /** a tela está entre as que tocam som agora (audibleScreenIds) */
  audible: boolean;
  /** volume da transmissão escolhido no Dispeak (0 = mudo) */
  streamVolume: number;
  blocked: boolean;
  /** setSinkId do <audio>: "" = saída padrão */
  sinkId: string | null;
  inbound: ScreenAudioInbound | null;
  /** estado das condições que decidem se a tela tem som (audibleScreensWhy em room-client.tsx) */
  why?: string;
};

export function readScreenAudioInbound(report: Iterable<RawStats>): ScreenAudioInbound | null {
  for (const stat of report) {
    if (stat.type !== "inbound-rtp" || (stat.kind ?? stat.mediaType) !== "audio") continue;
    return {
      bytes: num(stat.bytesReceived), packets: num(stat.packetsReceived), packetsLost: num(stat.packetsLost),
      audioLevel: typeof stat.audioLevel === "number" ? stat.audioLevel : null,
      samples: num(stat.totalSamplesReceived), concealed: num(stat.concealedSamples),
    };
  }
  return null;
}

/** Campos `a*` da linha do log. `aProblem` = a tela devia estar tocando som e algo no caminho não bate. */
export function screenAudioFields(previous: ScreenAudioSnapshot | null, next: ScreenAudioSnapshot | null, elapsedMs: number): Record<string, string | number | boolean | null> {
  if (!next) return { aud: "sem-tela" };
  const seconds = elapsedMs > 0 ? elapsedMs / 1000 : 1;
  const before = previous?.inbound ?? null, now = next.inbound;
  const delta = (key: keyof ScreenAudioInbound) => now && before ? Math.max(0, Number(now[key] ?? 0) - Number(before[key] ?? 0)) : null;
  const bytes = delta("bytes"), samples = delta("samples"), concealed = delta("concealed");
  const fields: Record<string, string | number | boolean | null> = {
    aTracks: next.tracks, aTrackMuted: next.tracksMuted, aEl: next.element, aElMuted: next.elementMuted,
    aElVol: next.elementVolume === null ? null : Math.round(next.elementVolume * 100), aStale: next.stale, aAudible: next.audible,
    aVol: Math.round(next.streamVolume * 100), aBlocked: next.blocked, aSink: next.sinkId === null ? null : next.sinkId === "" ? "padrão" : "outra",
    aKbps: bytes === null ? null : Math.round((bytes * 8) / 1000 / seconds), aLost: delta("packetsLost"),
    aLevel: now?.audioLevel === null || now?.audioLevel === undefined ? null : Math.round(now.audioLevel * 1000) / 1000,
    aConcealPct: samples && concealed !== null ? Math.round((concealed / samples) * 100) : null,
    aWhy: next.why ?? null,
  };
  const shouldPlay = next.streamVolume > 0 && next.tracks > 0;
  fields.aProblem = shouldPlay && (!next.audible || (next.element !== "playing" && next.element !== "player") || next.elementMuted === true || next.stale || next.blocked || bytes === 0);
  return fields;
}

// ── Áudio da MINHA tela no log (2026-12-30: "o áudio pipoca depois de alguns minutos") ─────────────────────────────────
// Separa onde o som falha: no Windows antes do Dispeak (aWinGlitch), na página travada (aLate), na fila entre a captura
// nativa e a transmissão (aGaps) ou no envio (aSrcMs, aLossPct). Só números; o som não entra no log.

export type SharedAudioSnapshot = {
  /** performance do getStats(), em ms */
  timestamp: number;
  bytes: number;
  packets: number;
  /** media-source.totalSamplesDuration (s) e audioLevel: o que a captura entregou ao envio */
  sourceSeconds: number | null;
  level: number | null;
  /** perda reportada por quem recebe (remote-inbound-rtp.fractionLost, 0–1) */
  remoteLoss: number | null;
  /** faixa de áudio `muted`: a captura parou de entregar som */
  trackMuted: boolean;
  /** só na captura nativa do app de Windows */
  native: DesktopAudioStats | null;
};

export function readSharedAudio(report: Iterable<RawStats>, trackMuted: boolean, native: DesktopAudioStats | null): SharedAudioSnapshot | null {
  const audio = [...report].filter((stat) => (stat.kind ?? stat.mediaType) === "audio");
  const rtp = audio.find((stat) => stat.type === "outbound-rtp");
  if (!rtp) return null;
  const source = audio.find((stat) => stat.type === "media-source");
  return {
    timestamp: num(rtp.timestamp), bytes: num(rtp.bytesSent), packets: num(rtp.packetsSent),
    sourceSeconds: opt(source?.totalSamplesDuration), level: opt(source?.audioLevel),
    remoteLoss: opt(audio.find((stat) => stat.type === "remote-inbound-rtp")?.fractionLost), trackMuted, native,
  };
}

/** Campos `a*` da linha de quem transmite. `aProblem` = o som falhou neste segundo em algum ponto deste computador. */
export function sharedAudioFields(previous: SharedAudioSnapshot | null, next: SharedAudioSnapshot | null): Record<string, string | number | boolean | null> {
  if (!next) return { aud: "sem-som" };
  const elapsed = previous ? (next.timestamp - previous.timestamp) / 1000 : 0;
  // contador que voltou = faixa republicada: sem taxa neste segundo
  const rate = (now: number | null, before: number | null | undefined) => now === null || before === null || before === undefined || !(elapsed > 0) || now < before ? null : (now - before) / elapsed;
  const kbps = rate(next.bytes, previous?.bytes), packets = rate(next.packets, previous?.packets), source = rate(next.sourceSeconds, previous?.sourceSeconds);
  const fields: Record<string, string | number | boolean | null> = {
    aKbps: kbps === null ? null : round((kbps * 8) / 1000), aPkts: packets === null ? null : round(packets),
    aSrcMs: source === null ? null : round(source * 1000), aLevel: next.level === null ? null : round(next.level, 3),
    aLossPct: next.remoteLoss === null ? null : round(next.remoteLoss * 100, 1), aTrackMuted: next.trackMuted, aNative: next.native !== null, aProblem: false,
  };
  const now = next.native, before = previous?.native;
  if (!now) return fields;
  const delta = (key: "gaps" | "gapFrames" | "skippedFrames" | "latePolls" | "captured") => before && now[key] >= before[key] ? now[key] - before[key] : 0;
  const glitches = now.windowsGlitches === null ? null : before?.windowsGlitches === null || before === null || before === undefined ? 0 : Math.max(0, now.windowsGlitches - before.windowsGlitches);
  Object.assign(fields, {
    aCapMs: round(delta("captured") / 48), aQueueMs: round(now.queueFrames / 48), aRatePpm: now.correctionPpm,
    aGaps: delta("gaps"), aGapMs: round(delta("gapFrames") / 48), aSkipMs: round(delta("skippedFrames") / 48), aLate: delta("latePolls"), aWinGlitch: glitches,
  });
  fields.aProblem = delta("gaps") > 0 || delta("skippedFrames") > 0 || (glitches ?? 0) > 0;
  return fields;
}

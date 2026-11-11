// Estatísticas de vídeo da transmissão de tela para o painel de depuração
// (só administradores): lê o relatório do getStats() de UMA faixa e calcula
// taxa e quadros por segundo a partir de duas leituras seguidas. Puro — sem
// DOM — para o teste executar (tests/stream-stats.test.mjs).
type RawStats = { type?: string; kind?: string; mediaType?: string; id?: string; timestamp?: number; [key: string]: unknown };

export type StreamStatsSnapshot = {
  direction: "outbound" | "inbound";
  timestamp: number;
  bytes: number;
  /** Bytes enviados somando TODAS as camadas de vídeo (simulcast "f" + "h"); no recebimento, igual a `bytes`. É o que se
   *  compara com availableOutgoingBitrate, que cobre o envio inteiro — `bytes` é só a camada maior. */
  sentBytesAllLayers: number;
  frames: number;
  framesPerSecond: number | null;
  /** Quadros/s que a captura (media-source) entrega ao encoder — só no envio. Abaixo do pedido = o limite está na captura, não no WebRTC. */
  captureFps: number | null;
  width: number | null;
  height: number | null;
  codec: string | null;
  qualityLimitationReason: string | null;
  rttMs: number | null;
  packetsLost: number | null;
  jitterMs: number | null;
  framesDropped: number | null;
  freezeCount: number | null;
  /** Contador de quadros entregues pela captura (media-source.frames) — só no envio. */
  sourceFrames: number | null;
  /** Segundos gastos codificando desde o início (outbound-rtp.totalEncodeTime) — só no envio. */
  totalEncodeTime: number | null;
  /** Alvo atual do controle de banda do WebRTC, em bps (outbound-rtp.targetBitrate) — só no envio. */
  targetBitrate: number | null;
  /** Quem codifica (outbound-rtp.encoderImplementation): "OpenH264"/"libvpx" = software na CPU; MediaFoundation/External = placa de vídeo. Só no envio. */
  encoderImplementation: string | null;
  /** outbound-rtp.powerEfficientEncoder: verdadeiro quando o encoder é de hardware. Só no envio. */
  powerEfficientEncoder: boolean | null;
};

export type StreamStatsView = StreamStatsSnapshot & { bitrateKbps: number | null; fps: number | null };

const num = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;
const isVideo = (stat: RawStats) => stat.kind === "video" || stat.mediaType === "video";

/** Primeiro outbound-rtp (quem transmite) ou inbound-rtp (quem assiste) de vídeo do relatório. Com várias camadas (simulcast), a de maior resolução. */
export function readVideoStats(report: Iterable<RawStats>): StreamStatsSnapshot | null {
  const stats = [...report];
  const byId = new Map(stats.map((stat) => [stat.id, stat]));
  const source = stats.find((stat) => stat.type === "media-source" && isVideo(stat));
  const rtp = stats.filter((stat) => (stat.type === "outbound-rtp" || stat.type === "inbound-rtp") && isVideo(stat))
    .sort((left, right) => (num(right.frameWidth) ?? 0) - (num(left.frameWidth) ?? 0))[0];
  if (!rtp) return null;
  const outbound = rtp.type === "outbound-rtp";
  const bytes = num(outbound ? rtp.bytesSent : rtp.bytesReceived) ?? 0;
  const codec = typeof rtp.codecId === "string" ? byId.get(rtp.codecId) : undefined;
  const mime = typeof codec?.mimeType === "string" ? codec.mimeType.replace(/^video\//i, "") : null;
  const remote = outbound && typeof rtp.remoteId === "string" ? byId.get(rtp.remoteId) : stats.find((stat) => stat.type === "remote-inbound-rtp" && isVideo(stat));
  const pair = stats.find((stat) => stat.type === "candidate-pair" && (stat.nominated === true || stat.selected === true) && stat.state === "succeeded");
  const rtt = num(remote?.roundTripTime) ?? num(pair?.currentRoundTripTime);
  return {
    direction: outbound ? "outbound" : "inbound",
    timestamp: num(rtp.timestamp) ?? 0,
    bytes,
    sentBytesAllLayers: outbound ? stats.filter((stat) => stat.type === "outbound-rtp" && isVideo(stat)).reduce((sum, stat) => sum + (num(stat.bytesSent) ?? 0), 0) : bytes,
    frames: num(outbound ? rtp.framesEncoded : rtp.framesDecoded) ?? 0,
    framesPerSecond: num(rtp.framesPerSecond),
    captureFps: outbound ? num(source?.framesPerSecond) : null,
    width: num(rtp.frameWidth),
    height: num(rtp.frameHeight),
    codec: mime,
    qualityLimitationReason: outbound && typeof rtp.qualityLimitationReason === "string" ? rtp.qualityLimitationReason : null,
    rttMs: rtt === null ? null : rtt * 1000,
    packetsLost: outbound ? null : num(rtp.packetsLost),
    jitterMs: outbound ? null : (num(rtp.jitter) === null ? null : (num(rtp.jitter) as number) * 1000),
    framesDropped: outbound ? null : num(rtp.framesDropped),
    freezeCount: outbound ? null : num(rtp.freezeCount),
    sourceFrames: outbound ? num(source?.frames) : null,
    totalEncodeTime: outbound ? num(rtp.totalEncodeTime) : null,
    targetBitrate: outbound ? num(rtp.targetBitrate) : null,
    encoderImplementation: outbound && typeof rtp.encoderImplementation === "string" ? rtp.encoderImplementation : null,
    powerEfficientEncoder: outbound && typeof rtp.powerEfficientEncoder === "boolean" ? rtp.powerEfficientEncoder : null,
  };
}

/** Taxa (kbps) e fps entre duas leituras. Sem leitura anterior, contador que voltou (faixa trocada) ou intervalo nulo, a taxa fica desconhecida. */
export function computeStreamRates(previous: StreamStatsSnapshot | null, next: StreamStatsSnapshot): StreamStatsView {
  const elapsedMs = previous && previous.direction === next.direction ? next.timestamp - previous.timestamp : 0;
  const valid = previous !== null && elapsedMs > 0 && next.bytes >= previous.bytes && next.frames >= previous.frames;
  const bitrateKbps = valid ? ((next.bytes - previous.bytes) * 8) / elapsedMs : null;
  const measuredFps = valid ? ((next.frames - previous.frames) * 1000) / elapsedMs : null;
  return { ...next, bitrateKbps, fps: next.framesPerSecond ?? measuredFps };
}

/** Envio de vídeo (kbps) somando as camadas, entre a primeira e a última leitura da janela; null sem intervalo ou com contador
 *  que voltou. É o "enviado" que o teto pelo upload (stepUploadCeiling) compara com a estimativa do link, que cobre o envio
 *  inteiro: com simulcast, a camada maior sozinha (`bytes`) subestimava o envio e decidia o teto pelo número errado. */
export function sentKbpsAllLayers(first: StreamStatsSnapshot | undefined, last: StreamStatsSnapshot | undefined): number | null {
  if (!first || !last || first.direction !== last.direction) return null;
  const elapsedMs = last.timestamp - first.timestamp;
  if (!(elapsedMs > 0) || last.sentBytesAllLayers < first.sentBytesAllLayers) return null;
  return ((last.sentBytesAllLayers - first.sentBytesAllLayers) * 8) / elapsedMs;
}

/** Alguma camada de vídeo do envio está na placa de vídeo (powerEfficientEncoder). */
export function outboundUsesHardware(report: Iterable<RawStats>): boolean {
  return [...report].some((stat) => stat.type === "outbound-rtp" && isVideo(stat) && stat.powerEfficientEncoder === true);
}

/** Camada de cima (a maior resolução) codificada por software enquanto havia sinal de hardware: outra camada na placa, ou
 *  hardware já visto nesta publicação (`sawHardware`). Só diagnóstico — o simulcast H.264 pode cair no OpenH264 numa
 *  camada só. null = nada a apontar. */
export function topLayerSoftwareFallback(report: Iterable<RawStats>, sawHardware = false): { top: string | null; others: (string | null)[] } | null {
  const [top, ...others] = [...report].filter((stat) => stat.type === "outbound-rtp" && isVideo(stat))
    .sort((left, right) => (num(right.frameWidth) ?? 0) - (num(left.frameWidth) ?? 0));
  if (!top || top.powerEfficientEncoder !== false) return null;
  if (!sawHardware && !others.some((stat) => stat.powerEfficientEncoder === true)) return null;
  const implementation = (stat: RawStats) => typeof stat.encoderImplementation === "string" ? stat.encoderImplementation : null;
  return { top: implementation(top), others: others.map(implementation) };
}

const QUALITY_LIMITATION_LABELS: Record<string, string> = { none: "nenhuma", cpu: "CPU", bandwidth: "banda", other: "outra" };

/** "OpenH264 · software" / "MediaFoundationVideoEncodeAccelerator · hardware". O navegador só expõe isto a quem está capturando. */
export function formatEncoder(implementation: string | null, powerEfficient: boolean | null): string {
  if (!implementation && powerEfficient === null) return "—";
  const kind = powerEfficient === null ? null : powerEfficient ? "hardware" : "software";
  return [implementation, kind].filter(Boolean).join(" · ");
}

/** Linhas do painel, rótulos em pt-BR (valores ausentes viram "—"). */
export function formatStreamStats(view: StreamStatsView, requestedFps: number | null = null): { label: string; value: string }[] {
  const dash = (value: number | null, format: (value: number) => string) => value === null ? "—" : format(value);
  const rows = [
    { label: "Taxa", value: dash(view.bitrateKbps, (value) => value >= 1000 ? `${(value / 1000).toFixed(2)} Mbps` : `${Math.round(value)} kbps`) },
    { label: "Quadros/s", value: dash(view.fps, (value) => value.toFixed(value < 10 ? 1 : 0)) },
    { label: "Resolução", value: view.width && view.height ? `${view.width}×${view.height}` : "—" },
    { label: "Codec", value: view.codec ?? "—" },
  ];
  if (view.direction === "outbound") {
    rows.push({ label: "Captura", value: dash(view.captureFps, (value) => value.toFixed(value < 10 ? 1 : 0)) });
    if (requestedFps !== null) rows.push({ label: "Pedido", value: `${Math.round(requestedFps)} fps` });
    rows.push({ label: "Encoder", value: formatEncoder(view.encoderImplementation, view.powerEfficientEncoder) });
    rows.push({ label: "Limitação", value: view.qualityLimitationReason ? QUALITY_LIMITATION_LABELS[view.qualityLimitationReason] ?? view.qualityLimitationReason : "—" });
    rows.push({ label: "RTT", value: dash(view.rttMs, (value) => `${Math.round(value)} ms`) });
  } else {
    rows.push({ label: "Pacotes perdidos", value: dash(view.packetsLost, (value) => String(value)) });
    rows.push({ label: "Jitter", value: dash(view.jitterMs, (value) => `${value.toFixed(1)} ms`) });
    rows.push({ label: "Quadros descartados", value: dash(view.framesDropped, (value) => String(value)) });
    rows.push({ label: "Congelamentos", value: dash(view.freezeCount, (value) => String(value)) });
    if (view.rttMs !== null) rows.push({ label: "RTT", value: `${Math.round(view.rttMs)} ms` });
  }
  return rows;
}

export const STREAM_DEBUG_STORAGE_KEY = "dispeak-screen-debug";
export const STREAM_DEBUG_POLL_MS = 1000;

// Relatório automático de transmissão ruim (ADR 0006, decisão do dono em 2026-11-11). Um coletor sem UI em room-client.tsx
// lê o log de estatísticas (stream-log.ts) da tela que a pessoa assiste e da tela que ela transmite, guarda os últimos 60 s
// e, com problema de rede SUSTENTADO e REAL, grava mais 120 s e manda as linhas ao backend, que junta os dois lados num
// e-mail ao dono (no máximo 1 por transmissão e 5 por dia). Só números de RTP/decodificação/codificação: nunca imagem,
// som, IP ou candidato ICE. Mesma filosofia de sfuLayerTrouble (sfu-layer.ts): tela parada de quem transmite gera
// "congelamento" e poucos quadros sem rede ruim nenhuma, e isso não é problema. Puro, sem DOM: tests/quality-report.test.mjs.
import type { StreamLogEntry, StreamLogReader } from "./stream-log";
import type { QualityReportKind } from "./watch-report";

/** Configurações → Voz e vídeo → "Enviar relatório automático quando a transmissão estiver ruim" (ligado por padrão). */
export const QUALITY_REPORT_STORAGE_KEY = "dispeak-stream-quality-report";
/** Janela da detecção, em segundos (linhas do log)… */
export const QUALITY_WINDOW_SECONDS = 30;
/** …e quantos segundos com problema dentro dela disparam o relatório. */
export const QUALITY_TROUBLE_SECONDS = 20;
/** O coletor guarda sempre este tanto de log antes da detecção… */
export const QUALITY_RING_SECONDS = 60;
/** …e grava este tanto depois (total ~3 min). */
export const QUALITY_TAIL_MS = 120_000;
/** Teto de linhas guardadas durante a gravação (anel + cauda + folga). */
export const QUALITY_LOG_LIMIT = QUALITY_RING_SECONDS + QUALITY_TAIL_MS / 1000 + 10;
/** Teto do texto do log enviado (o backend recusa acima de 512 KB). */
export const QUALITY_LOG_MAX_CHARS = 480_000;
/** Perda acima disto num segundo (pacotes perdidos / esperados) é problema — o mesmo limiar de sfu-layer.ts. */
export const QUALITY_LOSS = 0.02;
/** NACK por segundo a partir do qual a retransmissão conta sozinha (1–2 isolados acontecem em rede boa). */
export const QUALITY_NACK_MIN = 3;
/** Bytes chegando sem nenhum quadro decodificado: só conta acima disto (kbps), para não pegar o fiapo da tela parada. */
export const QUALITY_STUCK_KBPS = 64;
/** Resolução recebida abaixo desta fração da maior já vista = caiu para a camada baixa. */
export const QUALITY_LOW_RES_RATIO = 0.75;
/** Quem transmite: fps enviado abaixo desta fração do que a fonte entrega (ou do pedido)… */
export const QUALITY_SENDER_FPS_RATIO = 0.5;
/** …só conta se a fonte entrega pelo menos isto (abaixo é tela parada, não gargalo). */
export const QUALITY_SENDER_MIN_SOURCE_FPS = 10;
/** Perda reportada por quem recebe (remote-inbound-rtp.fractionLost, em %) acima disto é problema. */
export const QUALITY_REMOTE_LOSS_PCT = 5;
/** Retransmissões acima desta fração dos pacotes enviados (e de QUALITY_RTX_MIN por segundo) são problema. */
export const QUALITY_RTX_RATIO = 0.05;
export const QUALITY_RTX_MIN = 5;
/** Banda de saída estimada abaixo desta fração do pico (pico ≥ 1 Mbps), com outro sinal de rede junto. */
export const QUALITY_AVAIL_DROP_RATIO = 0.25;

export type QualityRole = "viewer" | "sender";
export type QualityCause = "loss" | "nack" | "keyframe" | "stuck" | "freeze" | "lowRes" | "limited" | "remoteLoss" | "retransmit" | "bandwidthDrop";

export const QUALITY_CAUSE_LABELS: Record<QualityCause, string> = {
  loss: "perda de pacotes acima de 2 %",
  nack: "retransmissões pedidas (NACK)",
  keyframe: "pedidos de quadro-chave (PLI ou resgate)",
  stuck: "dados chegando sem quadro decodificado",
  freeze: "congelamento com perda",
  lowRes: "resolução caída para a camada baixa com perda",
  limited: "encoder limitado por banda ou CPU com fps bem abaixo do pedido",
  remoteLoss: "perda reportada por quem recebe",
  retransmit: "muitas retransmissões",
  bandwidthDrop: "banda de saída desabando",
};

/** Ligado por padrão: só "0" (a pessoa desligou) desliga. */
export function qualityReportsEnabled(stored: string | null): boolean { return stored !== "0"; }

const n = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const widthOf = (res: unknown) => typeof res === "string" ? Number(res.split("x")[0]) || 0 : 0;

/** O que deu errado num segundo do log de quem assiste ("in"). `peakWidth` = maior largura recebida até aqui. Tela parada
 *  (poucos bytes, poucos quadros, perda≈0, NACK≈0) não dá causa nenhuma: congelamento e camada baixa só contam com sinal de rede. */
export function viewerCauses(entry: StreamLogEntry, peakWidth: number): QualityCause[] {
  const lost = n(entry.lost), received = n(entry.rxPkts), nack = n(entry.nack);
  const networkSign = lost > 0 || nack > 0;
  const causes: QualityCause[] = [];
  if (received + lost > 0 && lost / (received + lost) > QUALITY_LOSS) causes.push("loss");
  if (nack >= QUALITY_NACK_MIN) causes.push("nack");
  if (n(entry.pli) > 0 || n(entry.kfReq) > 0) causes.push("keyframe");
  if (n(entry.kbps) >= QUALITY_STUCK_KBPS && n(entry.dec) === 0) causes.push("stuck");
  if (n(entry.freeze) > 0 && networkSign) causes.push("freeze");
  const width = widthOf(entry.res);
  if (networkSign && width > 0 && peakWidth > 0 && width < peakWidth * QUALITY_LOW_RES_RATIO) causes.push("lowRes");
  return causes;
}

/** O que deu errado num segundo do log de quem transmite ("out"). Tela parada (a fonte quase não muda, codifica pouco e
 *  sem limitação) não dá causa: a limitação só conta com a fonte entregando quadros e o envio bem abaixo dela. */
export function senderCauses(entry: StreamLogEntry, requestedFps: number | null, peakAvailKbps: number): QualityCause[] {
  const causes: QualityCause[] = [];
  const limited = entry.lim === "bandwidth" || entry.lim === "cpu";
  const offered = [typeof entry.cap === "number" ? entry.cap : null, requestedFps].filter((value): value is number => typeof value === "number" && value > 0);
  const target = offered.length ? Math.min(...offered) : 0;
  if (limited && target >= QUALITY_SENDER_MIN_SOURCE_FPS && n(entry.sent) < target * QUALITY_SENDER_FPS_RATIO) causes.push("limited");
  if (n(entry.rLossPct) > QUALITY_REMOTE_LOSS_PCT) causes.push("remoteLoss");
  const packets = n(entry.pkts), rtx = n(entry.rtx);
  if (packets > 0 && rtx >= QUALITY_RTX_MIN && rtx / packets > QUALITY_RTX_RATIO) causes.push("retransmit");
  const available = typeof entry.availKbps === "number" ? entry.availKbps : null;
  const corroborated = limited || n(entry.rLossPct) > QUALITY_LOSS * 100 || causes.includes("retransmit");
  if (available !== null && peakAvailKbps >= 1000 && available < peakAvailKbps * QUALITY_AVAIL_DROP_RATIO && corroborated) causes.push("bandwidthDrop");
  return causes;
}

/** A pessoa está de fato vendo a tela: aba visível, chamada não minimizada (sala de texto) e o player mostrando esta fonte
 *  com retângulo na página — ou o Picture-in-Picture dela aberto (visível mesmo com a aba escondida). */
export function viewerSeesScreen(view: { documentHidden: boolean; callMinimized: boolean; playerShowsSource: boolean; playerHasRect: boolean; pictureInPicture: boolean }): boolean {
  if (view.pictureInPicture && view.playerShowsSource) return true;
  return !view.documentHidden && !view.callMinimized && view.playerShowsSource && view.playerHasRect;
}

/** Gravação em curso de um relatório: a parte sai em `endsAt` (ou antes, se a fonte acabar). `answer` = a pedido do outro lado. */
export type QualityRecording = { reportId: string; role: QualityRole; roomId: string; summary: string; endsAt: number; answer: boolean; kind?: QualityReportKind };

/** Uma fonte que o coletor acompanha: a tela que eu transmito ("out") ou a que assisto ("in"). A chave da transmissão é
 *  quem transmite + id do stream dele (`broadcasterUserId:streamId`), a mesma dos dois lados e do backend. */
export type QualitySource = {
  direction: "in" | "out";
  trackId: string;
  broadcasterUserId: string;
  streamId: string;
  /** sessão de sinalização de quem transmite (só "in"): o datachannel por onde vai o pedido */
  senderSessionId: string;
  /** chamada (sala de voz/conversa) em que a fonte foi vista: a rota do envio */
  roomId: string;
  reader: StreamLogReader;
  log: StreamLogEntry[];
  watch: QualityWatch;
  recording: QualityRecording | null;
  meta: { codec: string | null; implementation: string | null; hardware: boolean | null };
};

export const qualityBroadcastKey = (source: Pick<QualitySource, "broadcasterUserId" | "streamId">) => `${source.broadcasterUserId}:${source.streamId}`;

export type QualityWatch = { marks: QualityCause[][]; peakWidth: number; peakAvailKbps: number; fired: boolean };
export const qualityWatchIdle = (): QualityWatch => ({ marks: [], peakWidth: 0, peakAvailKbps: 0, fired: false });

export type QualityFinding = { role: QualityRole; troubleSeconds: number; windowSeconds: number; causes: Partial<Record<QualityCause, number>> };

/** Um passo por linha do log (~1 s). Quem assiste fora de vista (`watching` falso) zera a janela: só conta a tela à vista.
 *  Dispara uma vez só (`fired`): depois disso, esta transmissão não gera outro relatório nesta página. */
export function stepQualityWatch(state: QualityWatch, entry: StreamLogEntry | null, options: { watching: boolean; requestedFps: number | null }): { state: QualityWatch; finding: QualityFinding | null } {
  if (!entry || state.fired) return { state, finding: null };
  const incoming = entry.dir === "in";
  if (incoming && !options.watching) return { state: { ...state, marks: [] }, finding: null };
  const causes = incoming ? viewerCauses(entry, state.peakWidth) : senderCauses(entry, options.requestedFps, state.peakAvailKbps);
  const marks = [...state.marks, causes].slice(-QUALITY_WINDOW_SECONDS);
  const next: QualityWatch = {
    ...state, marks,
    peakWidth: incoming ? Math.max(state.peakWidth, widthOf(entry.res)) : state.peakWidth,
    peakAvailKbps: incoming ? state.peakAvailKbps : Math.max(state.peakAvailKbps, n(entry.availKbps)),
  };
  const troubled = marks.filter((item) => item.length > 0);
  if (troubled.length < QUALITY_TROUBLE_SECONDS) return { state: next, finding: null };
  const counts: Partial<Record<QualityCause, number>> = {};
  for (const item of troubled) for (const cause of item) counts[cause] = (counts[cause] ?? 0) + 1;
  return { state: { ...next, fired: true }, finding: { role: incoming ? "viewer" : "sender", troubleSeconds: troubled.length, windowSeconds: marks.length, causes: counts } };
}

const median = (values: number[]) => { if (!values.length) return null; const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)]; };

/** Números-chave das últimas linhas (mediana), para o resumo do e-mail. */
export function qualityKeyNumbers(entries: readonly StreamLogEntry[]): string {
  const window = entries.slice(-QUALITY_WINDOW_SECONDS);
  if (!window.length) return "sem linhas no log";
  const pick = (key: string) => median(window.map((entry) => entry[key]).filter((value): value is number => typeof value === "number"));
  const resolutions = window.map((entry) => entry.res).filter((value): value is string => typeof value === "string");
  const parts = [`resolução ${resolutions.at(-1) ?? "?"}`, `${pick("kbps") ?? "?"} kbps`];
  if (window[0].dir === "in") parts.push(`${pick("dec") ?? "?"} fps decodificados`, `${pick("lost") ?? 0} pacotes perdidos/s`, `${pick("nack") ?? 0} NACK/s`, `${pick("pli") ?? 0} PLI/s`, `banda de entrada ${pick("availInKbps") ?? "?"} kbps`);
  else parts.push(`${pick("sent") ?? "?"} fps enviados`, `captura ${pick("cap") ?? "?"} fps`, `limitação ${window.at(-1)?.lim ?? "?"}`, `${pick("rtx") ?? 0} retransmissões/s`, `perda remota ${pick("rLossPct") ?? "?"} %`, `banda de saída ${pick("availKbps") ?? "?"} kbps`);
  return `mediana dos últimos ${window.length} s: ${parts.join(", ")}`;
}

/** Resumo em pt-BR do motivo, para o e-mail. */
export function qualitySummary(finding: QualityFinding, entries: readonly StreamLogEntry[]): string {
  const who = finding.role === "viewer" ? "Quem assiste" : "Quem transmite";
  const causes = (Object.entries(finding.causes) as [QualityCause, number][]).sort((left, right) => right[1] - left[1]).map(([cause, seconds]) => `${QUALITY_CAUSE_LABELS[cause]} (${seconds} s)`);
  return `${who} detectou ${finding.troubleSeconds} de ${finding.windowSeconds} s com problema: ${causes.join("; ")}. ${qualityKeyNumbers(entries)}.`;
}

/** Resumo da parte enviada a pedido do outro lado. */
export function qualityAnswerSummary(role: QualityRole, entries: readonly StreamLogEntry[]): string {
  return `Parte de ${role === "viewer" ? "quem assiste" : "quem transmite"}, enviada a pedido do outro lado. ${qualityKeyNumbers(entries)}.`;
}

/** `kind`: "quality" (transmissão ruim) ou "watch_failed" (clicou em Assistir e não abriu, watch-report.ts). */
export type QualityReportBody = { reportId: string; role: QualityRole; broadcasterUserId: string; streamId: string; summary: string; log: string; kind: QualityReportKind };

/** Corpo do POST /api/calls/{roomId}/quality-reports: o log no formato do "Copiar log" (`format` = formatStreamLog com o
 *  cabeçalho de quem envia), cortado pelo começo até caber. */
export function qualityReportBody(input: Omit<QualityReportBody, "log" | "kind"> & { kind?: QualityReportKind; entries: readonly StreamLogEntry[]; format: (entries: readonly StreamLogEntry[]) => string }): QualityReportBody {
  let entries = input.entries;
  let log = input.format(entries);
  while (log.length > QUALITY_LOG_MAX_CHARS && entries.length > 1) { entries = entries.slice(Math.ceil(entries.length / 10)); log = input.format(entries); }
  return { reportId: input.reportId, role: input.role, broadcasterUserId: input.broadcasterUserId, streamId: input.streamId, summary: input.summary.slice(0, 1000), log, kind: input.kind ?? "quality" };
}

/** Mensagem do datachannel que pede a parte do outro lado; null se não for uma válida. `kind` ausente (cliente antigo) =
 *  "quality"; "watch_failed" = quem assiste não conseguiu abrir a transmissão e pede a foto de quem transmite. */
export function parseQualityReportRequest(data: unknown): { reportId: string; streamId: string; kind: QualityReportKind } | null {
  const value = data as { type?: unknown; reportId?: unknown; streamId?: unknown; kind?: unknown } | null;
  if (!value || value.type !== "quality_report_request") return null;
  if (typeof value.reportId !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(value.reportId)) return null;
  if (typeof value.streamId !== "string" || !value.streamId || value.streamId.length > 128) return null;
  if (value.kind !== undefined && value.kind !== "quality" && value.kind !== "watch_failed") return null;
  return { reportId: value.reportId, streamId: value.streamId, kind: value.kind === "watch_failed" ? "watch_failed" : "quality" };
}

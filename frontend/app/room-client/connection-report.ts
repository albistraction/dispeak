// Relatório automático de "chamada presa sem conexão" (ADR 0006, extensão de 2026-12-02, pedido do dono). Um EPISÓDIO
// começa quando a chamada sai de "conectada com presença confirmada" e termina quando volta a confirmar. Enquanto dura,
// room-client.tsx guarda linhas JSONL (dir "conn") com a fase da reconexão, tentativas, códigos de fechamento, status do
// pedido de entrada, retomada, contagem de pares por estado, visibilidade e navigator.onLine. Quando termina e foi longo
// (≥ 45 s) ou exigiu reinício do zero, a linha do tempo vai ao backend pela rota do relatório de qualidade
// (kind "connection"), uma vez por episódio. NUNCA IP, candidato ICE, SDP, token ou URL. Puro: tests/connection-report.test.mjs.
import type { StreamLogEntry } from "./stream-log";

/** Episódio reportável a partir desta duração (ou com reinício do zero pelo vigia). */
export const CONNECTION_REPORT_MIN_SECONDS = 45;
/** Teto de linhas do episódio (as mais antigas saem; ~300 bytes por linha cabe com folga nos 512 KB do backend). */
export const CONNECTION_LOG_LIMIT = 1200;
/** Sem mudança, uma linha a cada este tanto (o vigia roda a cada 5 s). */
export const CONNECTION_LOG_IDLE_MS = 5_000;

export type ConnectionResume = "resumed" | "new" | "expired" | null;

/** Foto da conexão num instante, lida dos refs pelo room-client. Só estados e números. */
export type ConnectionProbe = {
  now: number;
  /** fase da tentativa (voice-signal-connection.ts) e da sinalização agregada (connection-recovery.ts) */
  phase: string;
  signaling: string;
  attempt: number;
  /** WebSocket.readyState do socket atual (null = nenhum) */
  ws: number | null;
  closeCode: number | null;
  /** motivo do último fechamento (local ou do backend); só sai se passar por safeCloseReason */
  closeReason: string | null;
  /** status HTTP da última falha do pedido de entrada (null = nenhuma; 0 = rede) */
  ticketStatus: number | null;
  resume: ConnectionResume;
  /** itens da fila de sinalização que passaram do prazo neste episódio */
  queueTimeouts: number;
  hardReset: boolean;
  presenceConfirmed: boolean;
  /** contagem de pares WebRTC por connectionState */
  peers: Record<string, number>;
  visible: boolean;
  online: boolean;
};

export type ConnectionEpisode = { key: string; roomId: string; startedAt: number; log: StreamLogEntry[]; hardReset: boolean; lastLoggedAt: number };

/** Chave aleatória do episódio (vira o `streamId` "conexao-<chave>"). */
export function startConnectionEpisode(now: number, key: string, roomId: string): ConnectionEpisode {
  return { key: key.replace(/[^A-Za-z0-9-]/g, "").slice(0, 64) || "episodio", roomId, startedAt: now, log: [], hardReset: false, lastLoggedAt: 0 };
}

/** Motivo de fechamento só entra se for texto curto de letras e espaços ("Retomada expirada", "sem atividade"): sem
 *  dígito, barra, dois-pontos ou igual, não há como carregar IP, URL, candidato, SDP ou token. O resto vira null. */
export function safeCloseReason(reason: string | null | undefined): string | null {
  const trimmed = (reason ?? "").replace(/\s+/g, " ").trim();
  return /^[\p{L} _.,'-]{1,80}$/u.test(trimmed) ? trimmed : null;
}

const PEER_STATES = new Set(["new", "connecting", "connected", "disconnected", "failed", "closed"]);

/** Uma linha do episódio. Os campos são fixos: nada vindo da rede entra sem passar por número/estado conhecido, e o
 *  motivo do fechamento passa por safeCloseReason. */
export function connectionLogEntry(episode: Pick<ConnectionEpisode, "startedAt">, probe: ConnectionProbe): StreamLogEntry {
  const peers: Record<string, number> = {};
  for (const [state, count] of Object.entries(probe.peers)) if (PEER_STATES.has(state) && Number.isFinite(count) && count > 0) peers[state] = Math.round(count);
  return {
    at: new Date(probe.now).toISOString().slice(11, 19), dir: "conn", t: Math.max(0, Math.round((probe.now - episode.startedAt) / 1000)),
    phase: probe.phase, signaling: probe.signaling, attempt: probe.attempt, ws: probe.ws,
    closeCode: probe.closeCode, closeReason: safeCloseReason(probe.closeReason),
    ticketStatus: probe.ticketStatus, resume: probe.resume, queueTimeouts: probe.queueTimeouts, hardReset: probe.hardReset,
    presence: probe.presenceConfirmed, peers: Object.entries(peers).map(([state, count]) => `${state}:${count}`).join(",") || null,
    visible: probe.visible, online: probe.online, problem: probe.signaling !== "connected" || !probe.presenceConfirmed,
  };
}

const sameLine = (left: StreamLogEntry, right: StreamLogEntry) => {
  for (const key of Object.keys(right)) if (key !== "at" && key !== "t" && left[key] !== right[key]) return false;
  return true;
};

/** Acrescenta a linha se algo mudou ou se passou CONNECTION_LOG_IDLE_MS desde a última; guarda só as últimas CONNECTION_LOG_LIMIT. */
export function appendConnectionLog(episode: ConnectionEpisode, entry: StreamLogEntry, now: number): boolean {
  const last = episode.log.at(-1);
  if (last && sameLine(last, entry) && now - episode.lastLoggedAt < CONNECTION_LOG_IDLE_MS) return false;
  episode.log.push(entry);
  episode.lastLoggedAt = now;
  if (entry.hardReset === true) episode.hardReset = true;
  if (episode.log.length > CONNECTION_LOG_LIMIT) episode.log.splice(0, episode.log.length - CONNECTION_LOG_LIMIT);
  return true;
}

/** O episódio que acabou vira relatório: longo (≥ 45 s) ou com reinício do zero, relatório ligado e ainda não enviado. */
export function connectionEpisodeReportable(input: { startedAt: number; endedAt: number; hardReset: boolean; enabled: boolean; alreadyReported: boolean }): boolean {
  if (!input.enabled || input.alreadyReported) return false;
  return input.hardReset || input.endedAt - input.startedAt >= CONNECTION_REPORT_MIN_SECONDS * 1000;
}

export const connectionReportStreamId = (key: string) => `conexao-${key}`.slice(0, 128);

/** Resumo em pt-BR para o e-mail: quanto durou, quantas tentativas, como terminou. */
export function connectionEpisodeSummary(episode: Pick<ConnectionEpisode, "startedAt" | "hardReset" | "log">, endedAt: number): string {
  const seconds = Math.max(0, Math.round((endedAt - episode.startedAt) / 1000));
  const attempts = Math.max(0, ...episode.log.map((entry) => typeof entry.attempt === "number" ? entry.attempt : 0));
  const codes = [...new Set(episode.log.map((entry) => entry.closeCode).filter((code): code is number => typeof code === "number"))].slice(0, 8);
  const statuses = [...new Set(episode.log.map((entry) => entry.ticketStatus).filter((status): status is number => typeof status === "number"))].slice(0, 8);
  const timeouts = Math.max(0, ...episode.log.map((entry) => typeof entry.queueTimeouts === "number" ? entry.queueTimeouts : 0));
  const hidden = episode.log.some((entry) => entry.visible === false);
  const offline = episode.log.some((entry) => entry.online === false);
  const resume = episode.log.map((entry) => entry.resume).filter((value): value is string => typeof value === "string").at(-1);
  const resumeLabel = resume === "resumed" ? "retomou a mesma sessão" : resume === "new" ? "entrou com sessão nova" : resume === "expired" ? "a retomada expirou" : "sem decisão de retomada";
  const parts = [
    `${seconds} s sem conexão confirmada`, `${attempts} tentativa(s)`,
    `fechamentos: ${codes.length ? codes.join(", ") : "nenhum"}`, `falhas do pedido de entrada: ${statuses.length ? statuses.join(", ") : "nenhuma"}`,
    resumeLabel, `itens da fila vencidos: ${timeouts}`, episode.hardReset ? "o vigia refez a conexão do zero" : "sem reinício do zero",
    hidden ? "a página ficou em segundo plano" : "página visível", offline ? "o navegador ficou sem rede" : "navegador com rede",
  ];
  return `A chamada ficou presa sem conexão e voltou. ${parts.join("; ")}.`.slice(0, 1000);
}

/** Texto do log enviado: cabeçalho próprio (nunca URL, IP ou token) + uma linha JSON por entrada. */
export function formatConnectionLog(entries: readonly StreamLogEntry[], meta: { userAgent: string }): string {
  const header = { log: "dispeak-conexao", version: 1, generatedAt: new Date().toISOString(), userAgent: meta.userAgent.slice(0, 300), lines: entries.length, problemLines: entries.filter((entry) => entry.problem).length };
  return [JSON.stringify(header), ...entries.map((entry) => JSON.stringify(entry))].join("\n");
}

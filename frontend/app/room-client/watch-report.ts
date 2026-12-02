// Relatório automático de "clicou em Assistir e a transmissão nunca abriu" (ADR 0006, extensão de 2026-11-12, decisão do
// dono). Enquanto o pedido de Assistir uma TELA está em "Conectando…" (live-watch.ts), room-client.tsx guarda uma linha de
// diagnóstico por segundo; se o pedido termina em erro SEM ser "a transmissão acabou", a parte de quem assiste vai ao
// backend pela mesma rota do relatório de qualidade (kind "watch_failed") e o pedido da parte de quem transmite sai pelo
// datachannel (quality_report_request com kind). Só números e estados técnicos: nunca imagem, som, quadro, IP, candidato
// ICE (só o TIPO do par escolhido), SDP ou token. Pura, sem DOM: tests/watch-report.test.mjs.
import type { LiveWatchState } from "./live-watch";
import type { StreamLogEntry } from "./stream-log";

type RawStats = { type?: string; id?: string; [key: string]: unknown };

/** "connection" (2026-12-02): a chamada da própria pessoa ficou presa sem conexão (connection-report.ts). */
export type QualityReportKind = "quality" | "watch_failed" | "connection";
/** Linhas guardadas do "Conectando…" (2 tentativas de 12 s = ~24 linhas; folga para o "Tentar de novo"). */
export const WATCH_LOG_LIMIT = 90;
/** Teto da mensagem de erro da assinatura no SFU no log. */
export const WATCH_ERROR_MAX_CHARS = 160;

/** Foto de um segundo do "Conectando…", lida dos refs pelo room-client. Nada aqui carrega endereço, SDP ou token. */
export type WatchProbe = {
  now: number;
  startedAt: number;
  attempt: number;
  /** entrou na sala de voz / sinalização confirmada (signal_ready) / WebSocket aberto */
  voiceJoined: boolean;
  signalReady: boolean;
  wsOpen: boolean;
  /** sessões conhecidas de quem transmite (presença) e quantas dizem transmitir a tela */
  sessions: number;
  sessionsSharing: number;
  /** anúncio da tela de quem transmite: existe, transporte, exige quadro cifrado (e2ee) e quantas faixas no SFU */
  announced: boolean;
  transport: "mesh" | "sfu" | null;
  e2ee: boolean | null;
  sfuTracks: number;
  /** malha P2P com a sessão anunciada (ou a primeira conhecida): RTCPeerConnection e datachannel */
  pc: string | null;
  ice: string | null;
  dc: string | null;
  /** tipo do par de candidatos escolhido ("relay/host"), nunca o endereço */
  pair: string | null;
  /** sessão SFU de quem assiste e a assinatura desta transmissão */
  sfuSession: string | null;
  subscribe: string | null;
  subscribeError: string | null;
  subscribeTries: number;
  meshFallback: boolean;
  /** a faixa de vídeo já chegou (mesmo que o player ainda não tenha aberto) */
  receiving: boolean;
};

const ADDRESS_PATTERN = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b|\[?(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{0,4}\]?(?::\d+)?/gi;

/** Mensagem de erro da assinatura no SFU, sem nada que identifique rede ou sessão: URL, IP, e qualquer sequência longa
 *  de hex/base64 (id de sessão, token) viram marcadores; cortada em WATCH_ERROR_MAX_CHARS. */
export function sanitizeDiagnosticError(error: unknown): string | null {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : null;
  if (!raw) return null;
  const clean = raw.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<url>").replace(ADDRESS_PATTERN, "<ip>")
    .replace(/[A-Za-z0-9+/_=-]{24,}/g, "<id>").replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, WATCH_ERROR_MAX_CHARS) : null;
}

/** Tipo do par de candidatos escolhido num relatório getStats ("relay/host" = local/remoto). Lê SÓ o campo do tipo;
 *  endereço, porta e protocolo nunca saem daqui. */
export function selectedPairType(stats: Iterable<RawStats>): string | null {
  const list = [...stats];
  const byId = new Map(list.map((stat) => [stat.id, stat]));
  const transport = list.find((stat) => stat.type === "transport" && typeof stat.selectedCandidatePairId === "string");
  const pair = (transport ? byId.get(transport.selectedCandidatePairId as string) : undefined)
    ?? list.find((stat) => stat.type === "candidate-pair" && stat.state === "succeeded" && (stat.nominated === true || stat.selected === true));
  if (!pair) return null;
  const kind = (id: unknown) => { const value = byId.get(id as string)?.candidateType; return value === "host" || value === "srflx" || value === "prflx" || value === "relay" ? value : "?"; };
  return `${kind(pair.localCandidateId)}/${kind(pair.remoteCandidateId)}`;
}

/** Uma linha do log de quem assiste (dir "watch"), no mesmo formato JSONL do log de estatísticas. */
export function watchLogEntry(probe: WatchProbe): StreamLogEntry {
  return {
    at: new Date(probe.now).toISOString().slice(11, 19), dir: "watch", t: Math.max(0, Math.round((probe.now - probe.startedAt) / 1000)), attempt: probe.attempt,
    voice: probe.voiceJoined, ready: probe.signalReady, ws: probe.wsOpen, sessions: probe.sessions, sharing: probe.sessionsSharing,
    announced: probe.announced, transport: probe.transport, e2ee: probe.e2ee, sfuTracks: probe.sfuTracks,
    pc: probe.pc, ice: probe.ice, dc: probe.dc, pair: probe.pair,
    sfu: probe.sfuSession, sub: probe.subscribe, subErr: probe.subscribeError ? probe.subscribeError.slice(0, WATCH_ERROR_MAX_CHARS) : null, subTries: probe.subscribeTries,
    mesh: probe.meshFallback, rx: probe.receiving, problem: !probe.receiving,
  };
}

/** Acrescenta a linha guardando só as últimas WATCH_LOG_LIMIT. */
export function appendWatchLog(log: StreamLogEntry[], entry: StreamLogEntry) {
  log.push(entry);
  if (log.length > WATCH_LOG_LIMIT) log.splice(0, log.length - WATCH_LOG_LIMIT);
}

/** O pedido de Assistir que deve virar relatório: TELA de outra pessoa, terminou em erro que NÃO é "a transmissão acabou",
 *  relatório ligado e ainda não enviado para esta transmissão nesta página. */
export function watchFailureReportable(state: LiveWatchState, input: { enabled: boolean; localUserId: string; alreadyReported: boolean }): boolean {
  if (!input.enabled || input.alreadyReported || state.phase !== "failed" || state.reason === "ended") return false;
  return state.request.kind === "screen" && state.request.userId !== input.localUserId;
}

/** A chave da transmissão no relatório: o streamId anunciado por quem transmite; sem anúncio, uma chave estável por
 *  página e por pessoa (`sem-anuncio-<página>`), então no máximo um relatório desses por pessoa por página. */
export function watchReportStreamId(announcedStreamId: string | null | undefined, pageKey: string): string {
  return announcedStreamId ? announcedStreamId.slice(0, 128) : `sem-anuncio-${pageKey}`.slice(0, 128);
}

/** Resumo em pt-BR da parte de quem assiste: onde o caminho parou na última linha. */
export function watchFailureSummary(entries: readonly StreamLogEntry[]): string {
  const last = entries.at(-1);
  if (!last) return "Quem assiste clicou em Assistir e a transmissão não abriu; nenhuma linha de diagnóstico foi registrada.";
  const yes = (value: unknown) => value === true ? "sim" : value === false ? "não" : "?";
  const parts = [
    `${last.t ?? "?"} s esperando, tentativa ${last.attempt ?? "?"}`,
    `na sala de voz: ${yes(last.voice)}`, `sinalização pronta: ${yes(last.ready)}`,
    `anúncio da tela: ${last.announced ? `sim (${last.transport ?? "?"}, e2ee ${yes(last.e2ee)}, ${last.sfuTracks ?? 0} faixa(s) no SFU)` : "não"}`,
    `malha com quem transmite: ${last.pc ?? "sem conexão"} / ICE ${last.ice ?? "?"} / canal ${last.dc ?? "?"}${last.pair ? ` / par ${last.pair}` : ""}`,
    `SFU: sessão ${last.sfu ?? "nenhuma"}, assinatura ${last.sub ?? "não começou"}${last.subErr ? ` (${last.subErr})` : ""}`,
    `pedido por P2P: ${yes(last.mesh)}`, `vídeo chegou: ${yes(last.rx)}`,
  ];
  return `Quem assiste clicou em Assistir e a transmissão não abriu. Última leitura: ${parts.join("; ")}.`;
}

/** Foto do lado de quem transmite quando o pedido chega (dir "sender-state"): está transmitindo, o anúncio, a publicação
 *  no SFU e se a criptografia ponta a ponta está ligada. */
export type SenderWatchSnapshot = { now: number; sharing: boolean; announcing: boolean; announcedStreamMatches: boolean; sfuPublished: boolean; sfuSession: string | null; recovering: boolean; meshBridge: boolean; e2ee: boolean; meshViewers: number };
export function senderWatchEntry(snapshot: SenderWatchSnapshot): StreamLogEntry {
  return {
    at: new Date(snapshot.now).toISOString().slice(11, 19), dir: "sender-state", sharing: snapshot.sharing, announcing: snapshot.announcing, sameStream: snapshot.announcedStreamMatches,
    sfuPublished: snapshot.sfuPublished, sfu: snapshot.sfuSession, recovering: snapshot.recovering, meshBridge: snapshot.meshBridge, e2ee: snapshot.e2ee, meshViewers: snapshot.meshViewers,
    problem: !snapshot.sharing || !snapshot.sfuPublished,
  };
}

export function senderWatchSummary(snapshot: SenderWatchSnapshot, outboundSeconds: number): string {
  const yes = (value: boolean) => value ? "sim" : "não";
  return `Parte de quem transmite, enviada a pedido de quem não conseguiu assistir. Transmitindo: ${yes(snapshot.sharing)}; anúncio da mesma transmissão: ${yes(snapshot.announcedStreamMatches)}; publicado no SFU: ${yes(snapshot.sfuPublished)} (sessão ${snapshot.sfuSession ?? "nenhuma"}${snapshot.recovering ? ", recuperando" : ""}); e2ee: ${yes(snapshot.e2ee)}; ${outboundSeconds ? `${outboundSeconds} s de log de envio anexados` : "sem log de envio da tela"}.`;
}

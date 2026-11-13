/* Quem está assistindo cada tela (2026-11-12), como o "olho + número" do Discord/Fluxer. Só metadado de presença: cada
   participante diz, pelo datachannel P2P "concord-control" que já existe com cada par da voz, quais telas está
   assistindo agora (`watch_state`, a lista inteira, idempotente). O backend não vê nem repassa (ARQ-01), nenhuma mídia
   muda de caminho e o E2EE do SFU (ADR 0004) fica igual. A lista vai de novo a cada canal que abre, então quem entra
   depois já recebe; um par que sai some da contagem com ele. Puro, para o teste (tests/stream-viewers.test.mjs). */

/** Por sessão de voz de quem assiste: a pessoa e os streamIds das telas que ela tem abertas. */
export type ScreenWatchers = Readonly<Record<string, { userId: string; streams: readonly string[] }>>;
export type StreamViewer = { userId: string; displayName: string; avatarUrl?: string | null; accentColor?: string };

export const EMPTY_SCREEN_WATCHERS: ScreenWatchers = Object.freeze({});
/** Telas assistidas ao mesmo tempo que uma sessão pode anunciar (o resto do pedido é descartado). */
export const MAX_WATCHED_STREAMS = 8;
const MAX_STREAM_ID_LENGTH = 180;
/** Sessão que caiu e voltou dentro disto (ICE restart, recriação do par) não toca "começou a assistir" de novo. */
export const VIEWER_REJOIN_QUIET_MS = 15_000;

/** O streamId de uma transmissão remota (`${sessionId}:${streamId}`, o id de RemoteBroadcast/anúncio). */
export function streamIdOfBroadcast(broadcastId: string): string {
  const separator = broadcastId.indexOf(":");
  return separator < 0 ? broadcastId : broadcastId.slice(separator + 1);
}

/** As telas que EU estou assistindo agora (telas remotas abertas), em ordem estável — o que vai no `watch_state`. */
export function watchedScreenStreamIds(broadcasts: readonly { id: string; kind: "screen" | "camera" }[]): string[] {
  return [...new Set(broadcasts.filter((item) => item.kind === "screen").map((item) => streamIdOfBroadcast(item.id)))].sort().slice(0, MAX_WATCHED_STREAMS);
}

/** Valida o `streams` recebido de um par (vem da rede: nunca confiar no formato). null = mensagem inválida, ignorar. */
export function normalizeWatchState(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const streams = raw.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= MAX_STREAM_ID_LENGTH);
  return [...new Set(streams)].sort().slice(0, MAX_WATCHED_STREAMS);
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item, index) => item === b[index]);

/** Aplica o `watch_state` de uma sessão. Devolve o MESMO objeto quando nada muda (o setState não re-renderiza). */
export function applyWatchState(watchers: ScreenWatchers, sessionId: string, userId: string, streams: readonly string[]): ScreenWatchers {
  const current = watchers[sessionId];
  if (!streams.length) return current ? dropWatcherSession(watchers, sessionId) : watchers;
  if (current && current.userId === userId && sameList(current.streams, streams)) return watchers;
  return { ...watchers, [sessionId]: { userId, streams: [...streams] } };
}

/** A sessão saiu da voz (ou o par foi recriado): some de todas as contagens. */
export function dropWatcherSession(watchers: ScreenWatchers, sessionId: string): ScreenWatchers {
  if (!watchers[sessionId]) return watchers;
  const next = { ...watchers };
  delete next[sessionId];
  return next;
}

/** Sessões assistindo a tela `streamId`. */
export function watcherSessions(watchers: ScreenWatchers, streamId: string): string[] {
  return Object.keys(watchers).filter((sessionId) => watchers[sessionId].streams.includes(streamId)).sort();
}

/** Quem entrou e quem saiu da plateia da tela `streamId` entre dois estados (para o som de quem transmite). */
export function viewerChanges(before: ScreenWatchers, after: ScreenWatchers, streamId: string): { joined: string[]; left: string[] } {
  const was = new Set(watcherSessions(before, streamId));
  const now = new Set(watcherSessions(after, streamId));
  return { joined: [...now].filter((sessionId) => !was.has(sessionId)), left: [...was].filter((sessionId) => !now.has(sessionId)) };
}

/** Pessoas (uma por usuário, mesmo com duas abas) assistindo `streamId`, mais eu quando também assisto. Nunca o próprio
 *  dono da tela. `lookup` resolve nome e avatar; quem ainda não é conhecido aparece como "Participante". */
export function streamViewers(watchers: ScreenWatchers, streamId: string, options: { ownerUserId: string; self?: StreamViewer | null; lookup(userId: string): StreamViewer | undefined }): StreamViewer[] {
  const userIds = new Set(watcherSessions(watchers, streamId).map((sessionId) => watchers[sessionId].userId));
  if (options.self) userIds.add(options.self.userId);
  userIds.delete(options.ownerUserId);
  return [...userIds]
    .map((userId) => (options.self?.userId === userId ? options.self : options.lookup(userId)) ?? { userId, displayName: "Participante" })
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));
}

/** "1 pessoa assistindo" / "3 pessoas assistindo". */
export function viewerCountLabel(count: number): string {
  return `${count} ${count === 1 ? "pessoa assistindo" : "pessoas assistindo"}`;
}

/** Toca "alguém começou a assistir"? Não quando a mesma sessão saiu há pouco só porque o par foi recriado. */
export function shouldAnnounceViewer(droppedAt: number | undefined, now: number): boolean {
  return droppedAt === undefined || now - droppedAt > VIEWER_REJOIN_QUIET_MS;
}

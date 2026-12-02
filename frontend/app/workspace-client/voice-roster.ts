// Presença de voz "quente" da sidebar (fora da sala ativa), reconciliada por
// SESSÃO — não só por usuário. Extraído de workspace-client.tsx para ser
// testável sem React/DOM (ver tests/voice-roster.test.mjs), no mesmo espírito
// de app/room-client/connection-recovery.ts.
//
// Bug real corrigido: o código antigo guardava só `Map<userId, {member,
// receivedAt}>` — todo evento de saída (seja da malha da sala ativa via
// onVoicePresenceRemove, seja do hub via voice_roster_changed) apagava o
// USUÁRIO INTEIRO. Com duas abas/dispositivos da mesma conta (ou uma sessão
// antiga em linger sobrepondo uma nova depois de reconectar), a saída de UMA
// sessão removia a pessoa inteira da sidebar mesmo com outra sessão dela
// ainda ativa — o "pisca-pisca" relatado em produção.
//
// `refreshVoiceRoster` (snapshot de /api/voice/presence) também só ADICIONAVA
// participantes antes — nunca removia fantasma nenhum. `reconcileVoiceRosterSnapshot`
// corrige isso sem apagar uma sessão que chegou por push DEPOIS do snapshot
// ter sido gerado (ver `fetchStartedAt`).
import type { VoiceMember } from "./types";

export type VoiceRosterEntry = { member: VoiceMember; receivedAt: number };
// Chave externa é sempre userId (a sidebar agrega por CONTA, não por sala);
// a chave interna é a sessão (sessionId da malha/roster, ou um slot único
// para payloads antigos/degradados sem sessionId — ver sessionKeyFor).
export type VoiceRosterStore = Map<string, Map<string, VoiceRosterEntry>>;

export function createVoiceRosterStore(): VoiceRosterStore {
  return new Map();
}

// Sessão sem identidade (payload antigo/degradado, sem sessionId — ex.: uma
// réplica do backend ainda não atualizada durante um deploy misto) cai num
// slot único por usuário, preservando o comportamento anterior ("última
// escrita vence") só para esse caso de borda, sem quebrar compatibilidade.
const NO_SESSION_KEY = "__no_session__";
export function sessionKeyFor(sessionId: string | undefined | null): string {
  return sessionId && sessionId.length > 0 ? sessionId : NO_SESSION_KEY;
}

/** Registra/atualiza UMA sessão do usuário — nunca apaga as demais sessões dele. */
export function upsertVoiceSession(store: VoiceRosterStore, member: VoiceMember, now: number): void {
  const key = sessionKeyFor(member.sessionId);
  let sessions = store.get(member.userId);
  if (!sessions) { sessions = new Map(); store.set(member.userId, sessions); }
  sessions.set(key, { member, receivedAt: now });
}

/**
 * Remove uma sessão específica do usuário. Sem `sessionId` (chamado pela
 * saída LOCAL explícita — ver leaveVoice — ou por um payload degradado sem
 * identidade de sessão), remove TODAS as sessões dele: nesse caminho
 * específico já sabemos que não há mais nada a preservar.
 */
export function removeVoiceSession(store: VoiceRosterStore, userId: string, sessionId?: string): void {
  const sessions = store.get(userId);
  if (!sessions) return;
  if (sessionId) sessions.delete(sessionKeyFor(sessionId));
  else sessions.clear();
  if (sessions.size === 0) store.delete(userId);
}

export function hasAnyActiveSession(store: VoiceRosterStore, userId: string): boolean {
  return (store.get(userId)?.size ?? 0) > 0;
}

/** A sessão mais recentemente atualizada representa o usuário na sidebar (agregada por conta, não por sala). */
function pickRepresentative(sessions: Map<string, VoiceRosterEntry>): VoiceMember {
  let best: VoiceRosterEntry | null = null;
  for (const entry of sessions.values()) if (!best || entry.receivedAt > best.receivedAt) best = entry;
  // `sessions` nunca é criado vazio (ver upsertVoiceSession) nem mantido vazio
  // (removeVoiceSession apaga a entrada do Map externo assim que esvazia) —
  // best sempre existe para quem chega até aqui.
  return best!.member;
}

/** Uma linha por usuário (a sessão mais recente representa a conta), ordenada por entrada — mesmo shape que a UI já espera. */
export function deriveVisibleMembers(store: VoiceRosterStore): VoiceMember[] {
  const members: VoiceMember[] = [];
  for (const sessions of store.values()) if (sessions.size > 0) members.push(pickRepresentative(sessions));
  return members.sort((left, right) => Date.parse(left.joinedAt) - Date.parse(right.joinedAt));
}

export type ReconcileSnapshotOptions = {
  now: number;
  /** Instante em que a busca do snapshot autoritativo começou — uma sessão local recebida DEPOIS disso (por um push concorrente) nunca é apagada pela reconciliação, mesmo que o snapshot (mais velho) não a contenha. */
  fetchStartedAt: number;
  /** Usuário saiu explicitamente há pouco (departedPresenceRef) — não ressuscita mesmo se o snapshot, por atraso do backend, ainda o contiver. */
  isRecentlyDeparted(userId: string): boolean;
};

/**
 * Reconciliação autoritativa de um snapshot completo (`/api/voice/presence`):
 * remove quem não está mais lá (nunca deixa fantasma) e aplica quem está,
 * sem apagar uma sessão mais nova que chegou por push depois do snapshot ter
 * sido gerado.
 *
 * Limitação conhecida e deliberada (documentada em vez de forçar uma correção
 * arriscada no formato do endpoint): o REST devolve um registro por USUÁRIO
 * já agregado no backend (GroupBy + mais recente vence), não por sessão —
 * então esta função só decide "este usuário deveria estar visível ou não",
 * nunca reconstrói a lista completa de sessões dele a partir do snapshot.
 * Isso já basta para nunca deixar fantasma nem apagar uma sessão nova, mas
 * não é um roster por-sessão globalmente autoritativo (exigiria o endpoint
 * devolver uma linha por sessão, não por usuário — ver relatório da tarefa).
 */
export function reconcileVoiceRosterSnapshot(store: VoiceRosterStore, snapshotMembers: VoiceMember[], options: ReconcileSnapshotOptions): void {
  const snapshotUserIds = new Set(snapshotMembers.map((member) => member.userId));
  for (const userId of [...store.keys()]) {
    if (snapshotUserIds.has(userId) || options.isRecentlyDeparted(userId)) continue;
    const sessions = store.get(userId);
    const newerThanSnapshot = sessions && [...sessions.values()].some((entry) => entry.receivedAt >= options.fetchStartedAt);
    if (newerThanSnapshot) continue; // uma sessão push chegou depois do snapshot ter sido gerado — não é fantasma
    store.delete(userId);
  }
  for (const member of snapshotMembers) {
    if (options.isRecentlyDeparted(member.userId)) continue;
    // A mesma sessão já recebeu um push DEPOIS de a busca começar (ex.: voice_roster_changed com screenSharing:false
    // chegando durante o GET): o snapshot é mais velho e não pode sobrescrevê-lo — era um caminho do "Ao vivo" fantasma.
    const existing = store.get(member.userId)?.get(sessionKeyFor(member.sessionId));
    if (existing && existing.receivedAt >= options.fetchStartedAt) continue;
    // Gravado com o instante em que a busca COMEÇOU (a idade real do dado), nunca com `now`: um push que chegou durante
    // o GET continua mais novo que o snapshot para qualquer reconciliação seguinte.
    upsertVoiceSession(store, member, options.fetchStartedAt);
  }
}

// Segunda linha de defesa contra evento fora de ordem (ver VoiceRosterChange.Revision
// no backend) — complementar à entrega ordenada por consumidor único
// (VoiceRosterBridge): mesmo que algo reordene no transporte, uma revisão
// menor ou igual à já aplicada PARA AQUELE CANAL nunca regride o estado.
//
// A revisão só é comparável dentro da MESMA época (`rosterEpoch`, um valor por
// processo do backend). Bug real corrigido: a numeração recomeça em 1 depois de
// um restart/deploy, e o cliente que já tinha visto a revisão 40 descartava
// todo Joined/Left novo como "atrasado" — quem entrava não aparecia e quem
// saía virava fantasma até recarregar a página. Época nova = numeração nova.
// Uma entrada por (canal, época): duas origens intercaladas (réplicas diferentes, ou um evento
// atrasado do processo antigo chegando depois do novo) nunca apagam a numeração uma da outra.
export type RevisionTracker = Map<string, Map<string, number>>;
const NO_EPOCH = ""; // backend antigo, sem rosterEpoch: uma única numeração por canal, como antes
export function createRevisionTracker(): RevisionTracker {
  return new Map();
}
/** true = evento deve ser descartado (revisão já vista ou mais antiga, na mesma época). */
export function isStaleRevision(tracker: RevisionTracker, channelId: string, revision: number | undefined, epoch?: string): boolean {
  if (revision === undefined) return false; // payload sem revisão (ex.: snapshot REST) — não se aplica
  const last = tracker.get(channelId)?.get(epoch ?? NO_EPOCH);
  return last !== undefined && revision <= last;
}
export function recordAppliedRevision(tracker: RevisionTracker, channelId: string, revision: number | undefined, epoch?: string): void {
  if (revision === undefined) return;
  let byEpoch = tracker.get(channelId);
  if (!byEpoch) { byEpoch = new Map(); tracker.set(channelId, byEpoch); }
  const key = epoch ?? NO_EPOCH;
  const last = byEpoch.get(key);
  if (last === undefined || revision > last) byEpoch.set(key, revision);
  // Poucas épocas vivas por canal (uma por réplica/deploy): guarda só as 8 mais recentes inseridas.
  while (byEpoch.size > 8) byEpoch.delete(byEpoch.keys().next().value as string);
}
/** Esquece as revisões (de um canal ou de todos): o resync autoritativo por REST recomeça a contagem — o próximo evento push nunca é descartado por uma revisão de antes da queda. */
export function resetRevisions(tracker: RevisionTracker, channelId?: string): void {
  if (channelId === undefined) tracker.clear();
  else tracker.delete(channelId);
}

/** RT-01: a saída da presença de voz leva a sessão DESTA aba (`?sessionId=`), para o backend não derrubar outra aba/dispositivo da mesma conta. Sem sessão confirmada, cai no comportamento antigo (todas as sessões). */
export function voicePresenceLeavePath(sessionId: string | null | undefined, base = "/api/voice/presence"): string {
  return sessionId ? `${base}?sessionId=${encodeURIComponent(sessionId)}` : base;
}

// Cronômetro da CHAMADA (não de quem está conectado), como na lista de
// canais: começa quando a sala passa de 0 para 1 participante,
// não zera quando alguém sai e outro continua, só quando a sala esvazia. O
// backend manda `callStartedAt` por membro (o mesmo valor para todo o canal);
// o MAIS RECENTE conhecido vence — um membro que não recebeu atualização desde
// uma chamada anterior (ex.: vaga em linger) carrega o início velho, e o
// menor seguraria o cronômetro sem zerar. Sem nenhum (servidor antigo, linha
// fria), cai no menor `joinedAt` dos membros atuais.
export function callStartedAtByChannel(members: VoiceMember[]): Map<string, number> {
  const known = new Map<string, number>();
  const fallback = new Map<string, number>();
  for (const member of members) {
    const callStartedAt = member.callStartedAt ? Date.parse(member.callStartedAt) : Number.NaN;
    if (Number.isFinite(callStartedAt)) known.set(member.channelId, Math.max(known.get(member.channelId) ?? -Infinity, callStartedAt));
    const joinedAt = Date.parse(member.joinedAt);
    if (Number.isFinite(joinedAt)) fallback.set(member.channelId, Math.min(fallback.get(member.channelId) ?? Infinity, joinedAt));
  }
  for (const [channelId, joinedAt] of fallback) if (!known.has(channelId)) known.set(channelId, joinedAt);
  return known;
}

/** `m:ss` abaixo de 1 hora, `h:mm:ss` a partir dela; relógio adiantado em relação ao servidor nunca dá negativo. */
export function formatCallElapsed(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

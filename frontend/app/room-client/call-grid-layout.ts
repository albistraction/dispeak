// Lógica pura da grade da chamada (quadradinhos 16:9 de participantes e
// transmissões). Fica fora de call-grid.tsx para ser testável sem React/DOM —
// ver tests/call-grid-layout.test.mjs.

import type { StreamViewer } from "./stream-viewers";

export const CALL_GRID_GAP = 8;
export const CALL_GRID_ASPECT = 16 / 9;

export type CallGridLayout = { columns: number; rows: number; tileWidth: number; tileHeight: number };

/** Testa toda contagem de colunas de 1 a `count` e fica com a que dá o MAIOR quadradinho 16:9 que ainda cabe na largura e na altura; empate fica com menos colunas. */
export function bestGridLayout(count: number, width: number, height: number, gap = CALL_GRID_GAP, aspect = CALL_GRID_ASPECT): CallGridLayout {
  if (count <= 0 || width <= 0 || height <= 0) return { columns: 0, rows: 0, tileWidth: 0, tileHeight: 0 };
  let best = { columns: 1, rows: count, tileWidth: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const tileWidth = Math.min((width - gap * (columns - 1)) / columns, ((height - gap * (rows - 1)) / rows) * aspect);
    if (tileWidth > best.tileWidth) best = { columns, rows, tileWidth };
  }
  /* arredonda para baixo: um pixel a mais quebraria a linha no flex-wrap */
  const tileWidth = Math.max(0, Math.floor(best.tileWidth));
  return { columns: best.columns, rows: best.rows, tileWidth, tileHeight: Math.floor(tileWidth / aspect) };
}

/* Grade no comportamento do Fluxer (reimplementado, nada copiado): espaço e margem encolhem com a quantidade e com a área,
   quadradinho nunca abaixo de 220 de largura — o que não cabe sai da grade e vira o contador "+K" na última vaga. */
export const CALL_TILE_MIN_WIDTH = 220;
/** Sozinho na chamada o quadradinho não cresce além disto: um 16:9 de tela inteira com uma pessoa só fica vazio. */
export const CALL_SOLO_MAX_WIDTH = 720;

/** Espaço entre quadradinhos pela quantidade: ≥40 → 4, ≥24 → 6, ≥12 → 8, ≥6 → 10, senão 12. */
export function callGridGap(count: number) { return count >= 40 ? 4 : count >= 24 ? 6 : count >= 12 ? 8 : count >= 6 ? 10 : 12; }

/** Margem da grade: lateral 12 (8 até 759 de largura, 6 até 419); vertical 14 (10 até 519 de altura, 8 até 359). */
export function callGridPadding(width: number, height: number) { return { x: width <= 419 ? 6 : width <= 759 ? 8 : 12, y: height <= 359 ? 8 : height <= 519 ? 10 : 14 }; }

/** `slots` vagas desenhadas; com transbordo a última vaga é o contador e `visibleCount` = slots − 1 quadradinhos de verdade. */
export type CallGridFit = CallGridLayout & { gap: number; paddingX: number; paddingY: number; slots: number; visibleCount: number; hiddenCount: number };

/** Maior grade 16:9 que cabe em `width`×`height` (já descontada a margem) com quadradinhos de pelo menos `minWidth`: tenta N, N−1, N−2… vagas.
 *  Nem duas cabem no mínimo: desenha até duas do tamanho que der (um quadradinho + "+K"), para nunca sumir com tudo. */
export function fitCallGrid(count: number, width: number, height: number, minWidth = CALL_TILE_MIN_WIDTH, soloMaxWidth = CALL_SOLO_MAX_WIDTH): CallGridFit {
  const padding = callGridPadding(width, height);
  const innerWidth = width - padding.x * 2, innerHeight = height - padding.y * 2;
  const empty: CallGridFit = { columns: 0, rows: 0, tileWidth: 0, tileHeight: 0, gap: callGridGap(count), paddingX: padding.x, paddingY: padding.y, slots: 0, visibleCount: 0, hiddenCount: 0 };
  if (count <= 0 || innerWidth <= 0 || innerHeight <= 0) return empty;
  let slots = count;
  while (slots > 0 && bestGridLayout(slots, innerWidth, innerHeight, callGridGap(slots)).tileWidth < minWidth) slots--;
  if (slots < 2) slots = Math.min(count, 2);
  const gap = callGridGap(slots);
  const fitted = bestGridLayout(slots, innerWidth, innerHeight, gap);
  const layout = slots === 1 && fitted.tileWidth > soloMaxWidth ? { ...fitted, tileWidth: soloMaxWidth, tileHeight: Math.floor(soloMaxWidth / CALL_GRID_ASPECT) } : fitted;
  const visibleCount = slots === count ? count : slots - 1;
  return { ...layout, gap, paddingX: padding.x, paddingY: padding.y, slots, visibleCount, hiddenCount: count - visibleCount };
}

/** Fundo sólido do quadradinho de quem aparece só com avatar: a cor de destaque da pessoa escurecida (35% por padrão),
 *  para o avatar e a pílula de nome contrastarem. Cor inválida cai na da marca. */
export function tileBackgroundColor(accent?: string | null, darken = 0.35): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(accent?.trim() ?? "")?.[1] ?? "68806e";
  const channel = (offset: number) => Math.round(parseInt(hex.slice(offset, offset + 2), 16) * (1 - Math.min(1, Math.max(0, darken)))).toString(16).padStart(2, "0");
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

/* Tons foscos e sem verde para o fundo de quem não escolheu cor de destaque: azul acinzentado, ameixa, ferrugem, ardósia, areia. */
export const TILE_FALLBACK_PALETTE = ["#3f4f66", "#5b3f63", "#6e4332", "#2e5266", "#6b5b43", "#63343f", "#44476b", "#70503f", "#384a5c", "#5a4552", "#4b4468", "#58525f"] as const;

/** Cor estável de um usuário sem cor de destaque: hash FNV-1a do id escolhe um tom da paleta (mesmo id, mesma cor em qualquer máquina). */
export function hashedTileColor(userId: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < userId.length; index++) { hash ^= userId.charCodeAt(index); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return TILE_FALLBACK_PALETTE[hash % TILE_FALLBACK_PALETTE.length];
}

/** Fundo do quadradinho só com avatar: a cor de destaque escurecida quando a pessoa tem uma válida; senão o tom estável do id. */
export function participantTileColor(userId: string, accent?: string | null): string {
  return /^#[0-9a-f]{6}$/i.test(accent?.trim() ?? "") ? tileBackgroundColor(accent) : hashedTileColor(userId);
}

/** Cabeçalho e barra da chamada somem depois de 3 s sem mexer o mouse (e na hora, quando o mouse sai do palco),
 *  com ou sem transmissão/webcam na tela (pedido do dono, 2026-12-20). */
export const CALL_STAGE_IDLE_MS = 3000;

export type CallGridParticipant ={ userId: string; displayName: string; avatarUrl?: string | null; accentColor?: string; speaking: boolean; muted: boolean; deafened: boolean; /** tocando um som do soundboard agora (anel azul, vence o de fala) */ playingSound?: boolean };
/** `stream` nulo = tela anunciada que esta pessoa ainda não está assistindo (capa com "Assistir", nada baixado). */
/** `sourceMinimized`: tela remota de alguém que minimizou a janela transmitida no app desktop. */
/** `viewers` (só tela): quem está assistindo agora (stream-viewers.ts) — o olho com o número no quadradinho. */
export type CallGridSource = { id: string; userId: string; displayName: string; kind: "screen" | "camera"; stream: MediaStream | null; local: boolean; sourceMinimized?: boolean; viewers?: readonly StreamViewer[] };
/** `focusId` é o mesmo id que o player usa (`selectedBroadcastId`); `null` = quadradinho só de presença, sem nada para ampliar. */
export type CallGridTile =
  | { kind: "participant"; id: string; focusId: string | null; participant: CallGridParticipant; camera: CallGridSource | null }
  | { kind: "stream"; id: string; focusId: string; source: CallGridSource }
  | { kind: "sync"; id: "sync"; focusId: "sync"; title: string };

/** Sessão sincronizada, depois telas (e webcams sem dono na chamada), depois uma vaga por participante — a webcam de quem está na chamada ocupa o quadradinho da própria pessoa, em vez de duplicá-la. */
export function buildCallTiles(participants: CallGridParticipant[], sources: CallGridSource[], syncTitle: string | null): CallGridTile[] {
  const tiles: CallGridTile[] = [];
  if (syncTitle !== null) tiles.push({ kind: "sync", id: "sync", focusId: "sync", title: syncTitle });
  const participantIds = new Set(participants.map((participant) => participant.userId));
  for (const source of sources) if (source.kind === "screen" || !participantIds.has(source.userId)) tiles.push({ kind: "stream", id: source.id, focusId: source.id, source });
  for (const participant of participants) {
    const camera = sources.find((source) => source.kind === "camera" && source.userId === participant.userId) ?? null;
    tiles.push({ kind: "participant", id: `participant:${participant.userId}`, focusId: camera?.id ?? null, participant, camera });
  }
  return tiles;
}

/** Priorizar quem está falando: quem parou de falar há menos de 4,5 s ainda tem prioridade 1. */
export const SPEAKER_RECENT_MS = 4500;

/** Prioridade de fala de um participante: 3 = transmitindo tela, 2 = falando agora, 1 = falou nos últimos 4,5 s, 0 = resto. */
export function speakerPriority(state: { streaming: boolean; speaking: boolean; lastSpokeAt?: number }, now: number): 0 | 1 | 2 | 3 {
  if (state.streaming) return 3;
  if (state.speaking) return 2;
  return state.lastSpokeAt !== undefined && now - state.lastSpokeAt < SPEAKER_RECENT_MS ? 1 : 0;
}

/** `promotions`: ordem em que cada participante com prioridade > 0 foi promovido (estável enquanto ele não volta a 0 — a grade não fica pulando). */
export type SpeakerRanks = { priorities: ReadonlyMap<string, 1 | 2 | 3>; promotions: ReadonlyMap<string, number>; nextSeq: number };
export const EMPTY_SPEAKER_RANKS: SpeakerRanks = { priorities: new Map(), promotions: new Map(), nextSeq: 0 };

/** Recalcula as prioridades em `now`. Quem continua promovido mantém o número; quem volta a 0 perde; quem entra pega o próximo.
 *  Sem mudança devolve o mesmo objeto (o setState não re-renderiza a sala). */
export function rankSpeakers(previous: SpeakerRanks, userIds: readonly string[], state: { speaking: ReadonlySet<string>; streaming: ReadonlySet<string>; lastSpokeAt: ReadonlyMap<string, number> }, now: number): SpeakerRanks {
  const priorities = new Map<string, 1 | 2 | 3>(), promotions = new Map<string, number>();
  let nextSeq = previous.nextSeq;
  for (const userId of userIds) {
    const priority = speakerPriority({ streaming: state.streaming.has(userId), speaking: state.speaking.has(userId), lastSpokeAt: state.lastSpokeAt.get(userId) }, now);
    if (priority === 0) continue;
    priorities.set(userId, priority);
    promotions.set(userId, previous.promotions.get(userId) ?? nextSeq++);
  }
  const same = priorities.size === previous.priorities.size && [...priorities].every(([userId, priority]) => previous.priorities.get(userId) === priority && previous.promotions.get(userId) === promotions.get(userId));
  return same ? previous : { priorities, promotions, nextSeq };
}

/** Menor espera até alguém sair da prioridade 1 (falou há menos de 4,5 s e parou); null = ninguém para expirar. */
export function nextSpeakerExpiry(speaking: ReadonlySet<string>, lastSpokeAt: ReadonlyMap<string, number>, now: number): number | null {
  let wait: number | null = null;
  for (const [userId, at] of lastSpokeAt) {
    const left = at + SPEAKER_RECENT_MS - now;
    if (!speaking.has(userId) && left > 0 && (wait === null || left < wait)) wait = left;
  }
  return wait;
}

/** Ordem da grade e da fileira de membros: telas (e sessão/webcams sem dono) primeiro, depois participantes, sempre estável dentro do grupo.
 *  `showNonVideo` falso tira quem está sem webcam. Com `ranks` (Priorizar quem está falando), participantes com prioridade > 0 sobem na ordem
 *  em que foram promovidos; empate e prioridade 0 ficam na ordem normal. */
export function arrangeCallTiles(tiles: CallGridTile[], options: { showNonVideo?: boolean; ranks?: SpeakerRanks | null } = {}): CallGridTile[] {
  const visible = options.showNonVideo === false ? tiles.filter((tile) => tile.kind !== "participant" || tile.camera !== null) : tiles;
  const media = visible.filter((tile) => tile.kind !== "participant");
  const people = visible.filter((tile) => tile.kind === "participant");
  const ranks = options.ranks;
  if (ranks) {
    const order = (tile: CallGridTile) => tile.kind === "participant" ? ranks.promotions.get(tile.participant.userId) ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
    people.sort((left, right) => order(left) - order(right));
  }
  return [...media, ...people];
}

export type CallStreamTile = Extract<CallGridTile, { kind: "stream" }>;

/** "Só transmissões": `screens` são todas as telas ativas (o seletor); `shown` são as que ocupam a grade — as assistidas que não
 *  foram escondidas e a que está conectando. Sem nenhuma tela de outra pessoa escolhida, as capas entram também, para escolher ali. */
export function splitViewTiles(tiles: readonly CallGridTile[], options: { hiddenIds: ReadonlySet<string>; connectingUserId: string | null }): { screens: CallStreamTile[]; shown: CallStreamTile[] } {
  const screens = tiles.filter((tile): tile is CallStreamTile => tile.kind === "stream" && tile.source.kind === "screen");
  const chosen = (tile: CallStreamTile) => tile.source.stream ? !options.hiddenIds.has(tile.id) : tile.source.userId === options.connectingUserId;
  const choosing = !screens.some((tile) => !tile.source.local && chosen(tile));
  return { screens, shown: screens.filter((tile) => chosen(tile) || (choosing && !tile.source.stream)) };
}

/** Destaque ao entrar no Foco sem nada fixado: a primeira tela transmitida; senão quem falou por último; senão o primeiro participante. */
export function pickDefaultFocusTile(tiles: readonly CallGridTile[], lastSpeakerId: string | null): CallGridTile | null {
  return tiles.find((tile) => tile.kind === "stream" && tile.source.kind === "screen")
    ?? (lastSpeakerId ? tiles.find((tile) => tile.kind === "participant" && tile.participant.userId === lastSpeakerId) : undefined)
    ?? tiles.find((tile) => tile.kind === "participant")
    ?? tiles[0] ?? null;
}

/* Fileira de membros do Foco: altura padrão clamp(86, 13% da área, 112); o divisor ajusta entre 64 e 40% da área (setas: 16, Shift: 64). */
export const MEMBERS_ROW_MIN_HEIGHT = 64;
export const MEMBERS_ROW_MAX_RATIO = 0.4;
export const MEMBERS_ROW_KEY_STEP = 16;
export const MEMBERS_ROW_KEY_BIG_STEP = 64;
export function defaultMembersRowHeight(areaHeight: number) { return Math.round(Math.min(112, Math.max(86, areaHeight * 0.13))); }
export function membersRowBounds(areaHeight: number) { return { min: MEMBERS_ROW_MIN_HEIGHT, max: Math.max(MEMBERS_ROW_MIN_HEIGHT, Math.floor(areaHeight * MEMBERS_ROW_MAX_RATIO)) }; }
export function clampMembersRowHeight(height: number, areaHeight: number) { const { min, max } = membersRowBounds(areaHeight); return Math.round(Math.min(max, Math.max(min, height))); }
/** Teclado no divisor (fica acima da fileira): ↑ aumenta a fileira, ↓ diminui, Home/End vão ao mínimo/máximo. Outra tecla = null. */
export function membersRowKeyHeight(key: string, shift: boolean, height: number, areaHeight: number): number | null {
  const step = shift ? MEMBERS_ROW_KEY_BIG_STEP : MEMBERS_ROW_KEY_STEP;
  const { min, max } = membersRowBounds(areaHeight);
  if (key === "ArrowUp") return clampMembersRowHeight(height + step, areaHeight);
  if (key === "ArrowDown") return clampMembersRowHeight(height - step, areaHeight);
  if (key === "Home") return min;
  if (key === "End") return max;
  return null;
}

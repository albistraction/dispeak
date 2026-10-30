// Lógica pura da grade da chamada (quadradinhos 16:9 de participantes e
// transmissões). Fica fora de call-grid.tsx para ser testável sem React/DOM —
// ver tests/call-grid-layout.test.mjs.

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

/** Fundo sólido do quadradinho de quem aparece só com avatar: a cor de destaque da pessoa escurecida (35% por padrão),
 *  para o avatar e a pílula de nome contrastarem — como o fundo na cor do perfil do Discord. Cor inválida cai na da marca. */
export function tileBackgroundColor(accent?: string | null, darken = 0.35): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(accent?.trim() ?? "")?.[1] ?? "68806e";
  const channel = (offset: number) => Math.round(parseInt(hex.slice(offset, offset + 2), 16) * (1 - Math.min(1, Math.max(0, darken)))).toString(16).padStart(2, "0");
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

/** Barra da chamada some depois de 3 s sem mexer o mouse, mas só quando há transmissão/webcam na tela (como no Discord). */
export const CALL_STAGE_IDLE_MS = 3000;
export const callStageAutoHides = (sourceCount: number) => sourceCount > 0;

export type CallGridParticipant ={ userId: string; displayName: string; avatarUrl?: string | null; accentColor?: string; speaking: boolean; muted: boolean; deafened: boolean; /** tocando um som do soundboard agora (anel azul, vence o de fala) */ playingSound?: boolean };
/** `stream` nulo = tela anunciada que esta pessoa ainda não está assistindo (capa com "Assistir", nada baixado). */
export type CallGridSource = { id: string; userId: string; displayName: string; kind: "screen" | "camera"; stream: MediaStream | null; local: boolean };
/** `focusId` é o mesmo id que o player usa (`selectedBroadcastId`); `null` = quadradinho só de presença, sem nada para ampliar. */
export type CallGridTile =
  | { kind: "participant"; id: string; focusId: string | null; participant: CallGridParticipant; camera: CallGridSource | null }
  | { kind: "stream"; id: string; focusId: string; source: CallGridSource }
  | { kind: "sync"; id: "sync"; focusId: "sync"; title: string };

/** Sessão sincronizada, depois telas (e webcams sem dono na chamada), depois uma vaga por participante — a webcam de quem está na chamada ocupa o quadradinho da própria pessoa, como no Discord, em vez de duplicá-la. */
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

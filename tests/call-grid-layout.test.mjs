import assert from "node:assert/strict";
import test from "node:test";
import { CALL_GRID_GAP, bestGridLayout, buildCallTiles } from "../frontend/app/room-client/call-grid-layout.ts";

test("bestGridLayout: um quadradinho ocupa o painel inteiro em 16:9", () => {
  assert.deepEqual(bestGridLayout(1, 1600, 900, 8), { columns: 1, rows: 1, tileWidth: 1600, tileHeight: 900 });
});

test("bestGridLayout: dois quadradinhos num painel largo ficam lado a lado", () => {
  const layout = bestGridLayout(2, 1600, 900, 8);
  assert.equal(layout.columns, 2);
  assert.equal(layout.rows, 1);
  assert.equal(layout.tileWidth, 796);
});

test("bestGridLayout: três ou quatro num painel 16:9 viram 2x2 (a última linha centraliza no flex)", () => {
  for (const count of [3, 4]) {
    const layout = bestGridLayout(count, 1600, 900, 8);
    assert.equal(layout.columns, 2, `count=${count}`);
    assert.equal(layout.rows, 2, `count=${count}`);
    assert.equal(layout.tileWidth, 792);
    assert.equal(layout.tileHeight, 445);
  }
});

test("bestGridLayout: painel estreito empilha, painel baixo enfileira", () => {
  assert.equal(bestGridLayout(3, 400, 1000, 8).columns, 1);
  const wide = bestGridLayout(4, 2000, 200, 8);
  assert.equal(wide.columns, 4);
  assert.equal(wide.rows, 1);
  assert.equal(wide.tileWidth, 355);
  assert.equal(wide.tileHeight, 199);
});

test("bestGridLayout: sem espaço ou sem quadradinho não desenha nada", () => {
  assert.deepEqual(bestGridLayout(0, 800, 600), { columns: 0, rows: 0, tileWidth: 0, tileHeight: 0 });
  assert.deepEqual(bestGridLayout(3, 0, 600), { columns: 0, rows: 0, tileWidth: 0, tileHeight: 0 });
  assert.deepEqual(bestGridLayout(3, 800, 0), { columns: 0, rows: 0, tileWidth: 0, tileHeight: 0 });
});

test("bestGridLayout: sempre cabe e é o maior possível entre todas as colunas", () => {
  for (let count = 1; count <= 16; count++) {
    for (const [width, height] of [[1280, 720], [900, 1100], [1920, 480], [640, 640], [333, 777]]) {
      const layout = bestGridLayout(count, width, height, CALL_GRID_GAP);
      assert.equal(layout.columns * layout.rows >= count, true);
      assert.ok(layout.columns * layout.tileWidth + (layout.columns - 1) * CALL_GRID_GAP <= width, `largura ${count} ${width}x${height}`);
      assert.ok(layout.rows * layout.tileHeight + (layout.rows - 1) * CALL_GRID_GAP <= height, `altura ${count} ${width}x${height}`);
      for (let columns = 1; columns <= count; columns++) {
        const rows = Math.ceil(count / columns);
        const candidate = Math.min((width - CALL_GRID_GAP * (columns - 1)) / columns, ((height - CALL_GRID_GAP * (rows - 1)) / rows) * (16 / 9));
        assert.ok(Math.floor(candidate) <= layout.tileWidth, `${columns} colunas dariam um quadradinho maior (${count} ${width}x${height})`);
      }
    }
  }
});

const participant = (userId, overrides = {}) => ({ userId, displayName: userId, speaking: false, muted: false, deafened: false, ...overrides });
const source = (id, userId, kind) => ({ id, userId, displayName: userId, kind, stream: { id }, local: false });

test("buildCallTiles: sessão, telas e uma vaga por participante, com a webcam no quadradinho do dono", () => {
  const tiles = buildCallTiles(
    [participant("ana"), participant("bia", { speaking: true })],
    [source("s1:tela", "ana", "screen"), source("s2:cam", "bia", "camera"), source("s3:cam", "fora", "camera")],
    "Filme",
  );
  assert.deepEqual(tiles.map((tile) => tile.id), ["sync", "s1:tela", "s3:cam", "participant:ana", "participant:bia"]);
  assert.deepEqual(tiles.map((tile) => tile.focusId), ["sync", "s1:tela", "s3:cam", null, "s2:cam"]);
  const bia = tiles.find((tile) => tile.id === "participant:bia");
  assert.equal(bia.kind, "participant");
  assert.equal(bia.camera.id, "s2:cam");
  assert.equal(bia.participant.speaking, true);
});

test("buildCallTiles: sem sessão nem chamada sobram só as transmissões", () => {
  const tiles = buildCallTiles([], [source("local-camera", "eu", "camera")], null);
  assert.deepEqual(tiles.map((tile) => [tile.kind, tile.focusId]), [["stream", "local-camera"]]);
});

test("hashedTileColor: estável por id, varia entre ids e sempre devolve hex da paleta sem verde", async () => {
  const { hashedTileColor, participantTileColor, TILE_FALLBACK_PALETTE } = await import("../frontend/app/room-client/call-grid-layout.ts");
  assert.equal(hashedTileColor("user-1"), hashedTileColor("user-1"));
  const colors = new Set(Array.from({ length: 40 }, (_, index) => hashedTileColor(`user-${index}`)));
  assert.ok(colors.size >= 6, "ids diferentes caem em tons diferentes");
  for (const color of colors) { assert.match(color, /^#[0-9a-f]{6}$/); assert.ok(TILE_FALLBACK_PALETTE.includes(color)); }
  for (const color of TILE_FALLBACK_PALETTE) {
    const [r, g, b] = [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16));
    assert.ok(!(g > r && g > b), `${color} não pode ser esverdeado`);
  }
  assert.equal(participantTileColor("user-1", "#ffffff"), "#a6a6a6", "cor de destaque da pessoa vence");
  assert.equal(participantTileColor("user-1", null), hashedTileColor("user-1"));
  assert.equal(participantTileColor("user-1", "roxo"), hashedTileColor("user-1"));
});

test("fitCallGrid: sozinho o quadradinho não passa de 720 de largura", async () => {
  const { fitCallGrid } = await import("../frontend/app/room-client/call-grid-layout.ts");
  assert.equal(fitCallGrid(1, 2400, 1400).tileWidth, 720);
  assert.equal(fitCallGrid(1, 600, 900).tileWidth, 584);
  assert.ok(fitCallGrid(2, 2400, 1400).tileWidth > 720, "com duas pessoas a grade continua preenchendo o espaço");
});

test("tileBackgroundColor: cor de destaque escurecida e fallback da marca", async () => {
  const { tileBackgroundColor } = await import("../frontend/app/room-client/call-grid-layout.ts");
  assert.equal(tileBackgroundColor("#ffffff"), "#a6a6a6");
  assert.equal(tileBackgroundColor("#FFFFFF", 0), "#ffffff");
  assert.equal(tileBackgroundColor("roxo"), tileBackgroundColor("#68806e"));
});

// Grade e Foco no comportamento do Fluxer (2026-10-30): reimplementação, nada copiado.
const layoutModule = await import("../frontend/app/room-client/call-grid-layout.ts");

test("callGridGap e callGridPadding: espaço pela quantidade, margem pela área", () => {
  const { callGridGap, callGridPadding } = layoutModule;
  assert.deepEqual([1, 5, 6, 11, 12, 23, 24, 39, 40, 80].map(callGridGap), [12, 12, 10, 10, 8, 8, 6, 6, 4, 4]);
  assert.deepEqual(callGridPadding(1600, 900), { x: 12, y: 14 });
  assert.deepEqual(callGridPadding(760, 520), { x: 12, y: 14 });
  assert.deepEqual(callGridPadding(759, 519), { x: 8, y: 10 });
  assert.deepEqual(callGridPadding(420, 360), { x: 8, y: 10 });
  assert.deepEqual(callGridPadding(419, 359), { x: 6, y: 8 });
});

test("fitCallGrid: desconta a margem, usa o espaço da quantidade e fica com a maior área", () => {
  const { fitCallGrid } = layoutModule;
  // 1600×900 → 1576×872 úteis; um quadradinho limitado pela altura
  assert.deepEqual(fitCallGrid(1, 1600, 900), { columns: 1, rows: 1, tileWidth: 720, tileHeight: 405, gap: 12, paddingX: 12, paddingY: 14, slots: 1, visibleCount: 1, hiddenCount: 0 });
  const four = fitCallGrid(4, 1600, 900);
  assert.equal(four.columns, 2);
  assert.equal(four.tileWidth, 764);
  const twelve = fitCallGrid(12, 1280, 720);
  assert.deepEqual([twelve.columns, twelve.rows, twelve.gap, twelve.tileWidth, twelve.hiddenCount], [4, 3, 8, 308, 0]);
  assert.equal(fitCallGrid(0, 800, 600).slots, 0);
  assert.equal(fitCallGrid(3, 10, 10).slots, 0, "sem área útil depois da margem não desenha nada");
});

test("fitCallGrid: o que não cabe com 220 de largura vira o contador +K na última vaga", () => {
  const { fitCallGrid, bestGridLayout, callGridGap, callGridPadding, CALL_TILE_MIN_WIDTH } = layoutModule;
  const fit = fitCallGrid(30, 1000, 600);
  assert.deepEqual([fit.slots, fit.visibleCount, fit.hiddenCount, fit.columns, fit.rows, fit.tileWidth], [16, 15, 15, 4, 4, 238]);
  for (const [count, width, height] of [[30, 1000, 600], [9, 700, 400], [25, 1920, 1080], [50, 1280, 720], [7, 600, 500]]) {
    const result = fitCallGrid(count, width, height);
    const padding = callGridPadding(width, height);
    assert.ok(result.tileWidth >= CALL_TILE_MIN_WIDTH, `${count} em ${width}×${height}: nunca abaixo do mínimo`);
    assert.equal(result.visibleCount + result.hiddenCount, count);
    assert.ok(result.columns * result.tileWidth + (result.columns - 1) * result.gap <= width - padding.x * 2);
    assert.ok(result.rows * result.tileHeight + (result.rows - 1) * result.gap <= height - padding.y * 2);
    if (result.hiddenCount > 0) {
      assert.equal(result.visibleCount, result.slots - 1, "a última vaga é o +K");
      assert.ok(bestGridLayout(result.slots + 1, width - padding.x * 2, height - padding.y * 2, callGridGap(result.slots + 1)).tileWidth < CALL_TILE_MIN_WIDTH, "uma vaga a mais já não caberia");
    }
  }
  // área minúscula: um quadradinho + "+K", nunca a grade vazia; dois cabem pequenos sem contador
  assert.deepEqual([fitCallGrid(5, 300, 200).visibleCount, fitCallGrid(5, 300, 200).hiddenCount], [1, 4]);
  assert.deepEqual([fitCallGrid(2, 300, 200).visibleCount, fitCallGrid(2, 300, 200).hiddenCount], [2, 0]);
  assert.deepEqual([fitCallGrid(1, 150, 100).visibleCount, fitCallGrid(1, 150, 100).hiddenCount], [1, 0]);
});

const screenTile = (id, userId, watched = true) => ({ kind: "stream", id, focusId: id, source: { id, userId, displayName: userId, kind: "screen", stream: watched ? { id } : null, local: false } });
const personTile = (userId, camera = null) => ({ kind: "participant", id: `participant:${userId}`, focusId: camera?.id ?? null, participant: participant(userId), camera });

test("pickDefaultFocusTile: primeira tela, senão quem falou por último, senão o primeiro participante", () => {
  const { pickDefaultFocusTile } = layoutModule;
  const people = [personTile("ana"), personTile("bia"), personTile("caio")];
  assert.equal(pickDefaultFocusTile([screenTile("s1", "caio", false), screenTile("s2", "ana"), ...people], "bia").id, "s1", "tela vence (mesmo não assistida: entra como capa)");
  assert.equal(pickDefaultFocusTile(people, "bia").id, "participant:bia");
  assert.equal(pickDefaultFocusTile(people, null).id, "participant:ana");
  assert.equal(pickDefaultFocusTile(people, "saiu").id, "participant:ana");
  assert.equal(pickDefaultFocusTile([{ kind: "sync", id: "sync", focusId: "sync", title: "Filme" }], null).id, "sync");
  assert.equal(pickDefaultFocusTile([], "ana"), null);
});

test("splitViewTiles: só telas, e na grade apenas as escolhidas lado a lado", () => {
  const { splitViewTiles } = layoutModule;
  const ids = (list) => list.map((tile) => tile.id);
  const split = (tiles, hidden = [], connectingUserId = null) => splitViewTiles(tiles, { hiddenIds: new Set(hidden), connectingUserId });
  const camera = { kind: "stream", id: "cam", focusId: "cam", source: { id: "cam", userId: "fora", displayName: "fora", kind: "camera", stream: { id: "cam" }, local: false } };
  const others = [{ kind: "sync", id: "sync", focusId: "sync", title: "Filme" }, camera, personTile("ana")];
  const mine = screenTile("local-screen", "eu");
  mine.source.local = true;
  const none = split([...others, screenTile("s1", "ana", false), screenTile("s2", "bia", false)]);
  assert.deepEqual(ids(none.screens), ["s1", "s2"], "sessão, webcam e participante ficam de fora");
  assert.deepEqual(ids(none.shown), ["s1", "s2"], "nada escolhido: as capas aparecem para escolher");
  const tiles = [screenTile("s1", "ana"), screenTile("s2", "bia"), screenTile("s3", "caio", false)];
  assert.deepEqual(ids(split(tiles).shown), ["s1", "s2"], "assistidas lado a lado; a não assistida fica só no seletor");
  assert.deepEqual(ids(split(tiles, ["s1"]).shown), ["s2"]);
  assert.deepEqual(ids(split(tiles, [], "caio").shown), ["s1", "s2", "s3"], "a que está conectando já ocupa a vaga");
  assert.deepEqual(ids(split([mine, screenTile("s1", "ana", false)]).shown), ["local-screen", "s1"], "a minha tela não conta como escolha");
  assert.deepEqual(ids(split([mine], ["local-screen"]).shown), []);
  assert.deepEqual(split(others), { screens: [], shown: [] });
});

test("fitCallGrid: em Só transmissões uma tela sozinha ocupa a área toda", () => {
  assert.equal(layoutModule.fitCallGrid(1, 1600, 900, undefined, Infinity).tileWidth, 1550);
});

test("Só transmissões no código: o Assistir abre na grade e a tela escondida fica muda", async () => {
  const { readFile } = await import("node:fs/promises");
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  assert.match(room, /requestLiveWatch\(tile\.source\.userId, "screen", true\)/);
  assert.match(room, /if \(state\.request\.inGrid\) \{ cancelLiveWatch\(\); return true; \}/);
  assert.match(room, /const liveWatchActive = liveWatch\.phase !== "idle" && !liveWatch\.request\.inGrid && !focusedBroadcast;/);
  assert.match(room, /\.filter\(\(id\) => !\(streamsOnly && callGridActive && !callViewMinimized && hiddenSplitIds\.has\(id\) && !poppedOutIds\.has\(id\)\)\)/);
  assert.match(room, /aria-pressed=\{streamsOnly\} onClick=\{toggleStreamsOnly\} aria-label="Só transmissões"/);
});

test("arrangeCallTiles: telas primeiro, ordem estável e sem quem está sem vídeo quando pedido", () => {
  const { arrangeCallTiles } = layoutModule;
  const camera = { id: "s9:cam", userId: "bia", displayName: "bia", kind: "camera", stream: { id: "cam" }, local: false };
  const tiles = [screenTile("s1", "caio"), personTile("ana"), personTile("bia", camera), personTile("caio")];
  assert.deepEqual(arrangeCallTiles([personTile("ana"), screenTile("s1", "caio")]).map((tile) => tile.id), ["s1", "participant:ana"]);
  assert.deepEqual(arrangeCallTiles(tiles).map((tile) => tile.id), ["s1", "participant:ana", "participant:bia", "participant:caio"]);
  assert.deepEqual(arrangeCallTiles(tiles, { showNonVideo: false }).map((tile) => tile.id), ["s1", "participant:bia"]);
  assert.deepEqual(arrangeCallTiles([personTile("ana")], { showNonVideo: false }), []);
});

test("rankSpeakers: Priorizar quem está falando sobe na ordem de promoção, sem ficar pulando", () => {
  const { arrangeCallTiles, rankSpeakers, speakerPriority, nextSpeakerExpiry, EMPTY_SPEAKER_RANKS, SPEAKER_RECENT_MS } = layoutModule;
  assert.equal(SPEAKER_RECENT_MS, 4500);
  assert.equal(speakerPriority({ streaming: true, speaking: true }, 0), 3);
  assert.equal(speakerPriority({ streaming: false, speaking: true }, 0), 2);
  assert.equal(speakerPriority({ streaming: false, speaking: false, lastSpokeAt: 1000 }, 1000 + 4499), 1);
  assert.equal(speakerPriority({ streaming: false, speaking: false, lastSpokeAt: 1000 }, 1000 + 4500), 0);
  assert.equal(speakerPriority({ streaming: false, speaking: false }, 0), 0);
  const ids = ["ana", "bia", "caio", "duda"];
  const tiles = ids.map((id) => personTile(id));
  const order = (ranks) => arrangeCallTiles(tiles, { ranks }).map((tile) => tile.participant.userId);
  const lastSpokeAt = new Map();
  const none = new Set();
  // caio começa a falar
  lastSpokeAt.set("caio", 0);
  let ranks = rankSpeakers(EMPTY_SPEAKER_RANKS, ids, { speaking: new Set(["caio"]), streaming: none, lastSpokeAt }, 0);
  assert.deepEqual(order(ranks), ["caio", "ana", "bia", "duda"]);
  // ana também: entra DEPOIS de caio (promovida depois), não pela ordem normal
  lastSpokeAt.set("ana", 1000);
  ranks = rankSpeakers(ranks, ids, { speaking: new Set(["caio", "ana"]), streaming: none, lastSpokeAt }, 1000);
  assert.deepEqual(order(ranks), ["caio", "ana", "bia", "duda"]);
  // caio para (prioridade 2 → 1): continua na frente, a ordem não pula
  lastSpokeAt.set("caio", 2000);
  ranks = rankSpeakers(ranks, ids, { speaking: new Set(["ana"]), streaming: none, lastSpokeAt }, 2000);
  assert.equal(ranks.priorities.get("caio"), 1);
  assert.deepEqual(order(ranks), ["caio", "ana", "bia", "duda"]);
  assert.equal(nextSpeakerExpiry(new Set(["ana"]), lastSpokeAt, 2000), 4500);
  // sem mudança devolve o mesmo objeto (o setState não re-renderiza a sala)
  assert.equal(rankSpeakers(ranks, ids, { speaking: new Set(["ana"]), streaming: none, lastSpokeAt }, 3000), ranks);
  // 4,5 s depois caio volta à ordem normal
  ranks = rankSpeakers(ranks, ids, { speaking: new Set(["ana"]), streaming: none, lastSpokeAt }, 2000 + 4500);
  assert.deepEqual(order(ranks), ["ana", "bia", "caio", "duda"]);
  // quem transmite tela (3) também é promovido, na vez dele
  ranks = rankSpeakers(ranks, ids, { speaking: new Set(["ana"]), streaming: new Set(["duda"]), lastSpokeAt }, 7000);
  assert.deepEqual(order(ranks), ["ana", "duda", "bia", "caio"]);
  // desligado (ranks null) = ordem normal
  assert.deepEqual(order(null), ids);
});

test("fileira de membros: altura padrão, limites do divisor e teclado", () => {
  const { defaultMembersRowHeight, membersRowBounds, clampMembersRowHeight, membersRowKeyHeight } = layoutModule;
  assert.equal(defaultMembersRowHeight(500), 86);
  assert.equal(defaultMembersRowHeight(700), 91);
  assert.equal(defaultMembersRowHeight(1000), 112);
  assert.deepEqual(membersRowBounds(500), { min: 64, max: 200 });
  assert.deepEqual(membersRowBounds(100), { min: 64, max: 64 }, "área pequena nunca deixa o máximo abaixo do mínimo");
  assert.equal(clampMembersRowHeight(30, 500), 64);
  assert.equal(clampMembersRowHeight(500, 500), 200);
  assert.equal(clampMembersRowHeight(120.4, 500), 120);
  assert.equal(membersRowKeyHeight("ArrowUp", false, 100, 500), 116);
  assert.equal(membersRowKeyHeight("ArrowUp", true, 100, 500), 164);
  assert.equal(membersRowKeyHeight("ArrowDown", false, 100, 500), 84);
  assert.equal(membersRowKeyHeight("ArrowDown", true, 100, 500), 64);
  assert.equal(membersRowKeyHeight("ArrowUp", true, 190, 500), 200);
  assert.equal(membersRowKeyHeight("Home", false, 100, 500), 64);
  assert.equal(membersRowKeyHeight("End", false, 100, 500), 200);
  assert.equal(membersRowKeyHeight("Enter", false, 100, 500), null);
});

test("grade e Foco no código: +K, divisor acessível, preferências lembradas e configurações de Voz e vídeo", async () => {
  const { readFile } = await import("node:fs/promises");
  const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
  const grid = await read("frontend/app/room-client/call-grid.tsx");
  const room = await read("frontend/app/room-client.tsx");
  const workspace = await read("frontend/app/workspace-client.tsx");
  const hook = await read("frontend/app/room-client/use-call-speaker-ranks.ts");
  // grade: ResizeObserver + fitCallGrid, margem e espaço vindos do cálculo, +K abre o Foco
  assert.match(grid, /const fit = fitCallGrid\(tiles\.length \+ \(trailing \? 1 : 0\), size\.width, size\.height, undefined, streamsOnly \? Infinity : undefined\);/);
  assert.match(grid, /style=\{\{ padding: `\$\{fit\.paddingY\}px \$\{fit\.paddingX\}px` \}\}/);
  assert.match(grid, /className="call-grid-overflow [^"]*"[^>]*onClick=\{onShowOverflow\}><span[^>]*>\+\{fit\.hiddenCount\}<\/span>/);
  // quadradinho inteiro é botão: fixa ou solta (Enter/Espaço nativos do <button>)
  assert.match(grid, /\{onSelect && <button type="button" className="call-tile-focus [^"]*" aria-label=\{`\$\{selectVerb\} \$\{label\}\$\{presence\}`\} aria-pressed=\{selected\} onClick=\{\(\) => onSelect\(tile\)\} \/>\}/);
  // divisor: separator com valor/mínimo/máximo, setas e altura lembrada com try/catch
  assert.match(grid, /role="separator" aria-orientation="horizontal" aria-label="Altura da fileira de membros" aria-controls=\{rowId\} aria-valuenow=\{height\} aria-valuemin=\{bounds\.min\} aria-valuemax=\{bounds\.max\} tabIndex=\{0\}/);
  assert.match(grid, /membersRowKeyHeight\(event\.key, event\.shiftKey, height, area\.height\)/);
  assert.match(grid, /const MEMBERS_ROW_HEIGHT_KEY = "dispeak-call-members-row-height";/);
  assert.match(grid, /const MEMBERS_ROW_HIDDEN_KEY = "dispeak-call-members-row-hidden";/);
  assert.match(grid, /try \{ localStorage\.setItem\(MEMBERS_ROW_HEIGHT_KEY, String\(next\)\); \} catch/);
  assert.match(grid, /\{hidden \? "Mostrar membros" : "Esconder membros"\}/);
  // Foco: destaque sem player para participante sem webcam, clicar de novo solta, "Modo foco" no cabeçalho
  assert.match(room, /const pinnedTile = callGridOpen && isConnectedToVoice && !focusedBroadcast && !liveWatchActive && pinnedTileId \? callTiles\.find\(\(tile\) => tile\.id === pinnedTileId\) \?\? null : null;/);
  assert.match(room, /if \(tile\.id === pinnedTile\?\.id && tile\.kind === "participant"\) \{ showCallGrid\(\); return; \}/);
  assert.match(room, /aria-label="Modo foco"/);
  assert.match(room, /className="call-spotlight absolute inset-0 z-\[5\] grid place-items-center bg-black p-2 \[container-type:size\]"/);
  assert.match(room, /pickDefaultFocusTile\(displayTiles\.length \? displayTiles : callTiles, lastSpeakerRef\.current\)/);
  assert.match(room, /const displayTiles = arrangeCallTiles\(callTiles, \{ showNonVideo: showNonVideoParticipants, ranks: speakerRanks \}\);/);
  // prioridade de fala: setState só fora do corpo do efeito, com cleanup
  assert.match(hook, /let active = true;/);
  assert.match(hook, /return \(\) => \{ active = false; window\.clearTimeout\(timer\); \};/);
  assert.match(hook, /if \(!enabled\) return;/);
  // configurações de Voz e vídeo: dois interruptores lembrados no localStorage
  assert.match(workspace, /const CALL_PRIORITIZE_SPEAKERS_KEY = "dispeak-call-prioritize-speakers";/);
  assert.match(workspace, /const CALL_SHOW_NON_VIDEO_KEY = "dispeak-call-show-non-video";/);
  assert.match(workspace, /label: "Priorizar quem está falando"/);
  assert.match(workspace, /label: "Mostrar participantes sem vídeo"/);
  assert.match(workspace, /localStorage\.getItem\(CALL_SHOW_NON_VIDEO_KEY\) !== "0"/, "ligado por padrão");
  assert.equal((workspace.match(/prioritizeSpeakers=\{callPrioritizeSpeakers\} showNonVideoParticipants=\{callShowNonVideo\}/g) ?? []).length, 2);
});

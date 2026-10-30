import assert from "node:assert/strict";
import test from "node:test";
import { CALL_GRID_GAP, bestGridLayout, buildCallTiles } from "../app/room-client/call-grid-layout.ts";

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

test("tileBackgroundColor: cor de destaque escurecida e fallback da marca", async () => {
  const { tileBackgroundColor, callStageAutoHides } = await import("../app/room-client/call-grid-layout.ts");
  assert.equal(tileBackgroundColor("#ffffff"), "#a6a6a6");
  assert.equal(tileBackgroundColor("#FFFFFF", 0), "#ffffff");
  assert.equal(tileBackgroundColor("roxo"), tileBackgroundColor("#68806e"));
  assert.equal(callStageAutoHides(0), false);
  assert.equal(callStageAutoHides(1), true);
});

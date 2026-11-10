import assert from "node:assert/strict";
import test from "node:test";
import { MINIPLAYER_CORNER_KEY, MINIPLAYER_INSETS, clampMiniplayer, cornerFromKey, cornerPosition, isDrag, miniplayerSize, nearestCorner, parseMiniplayerCorner } from "../frontend/app/room-client/miniplayer-position.ts";

const viewport = { width: 1600, height: 900 };

test("miniplayer: 16:9 entre 240 e 400 de largura e nunca maior que a janela", () => {
  assert.deepEqual(miniplayerSize(viewport), { width: 352, height: 198 });
  assert.equal(miniplayerSize({ width: 4000, height: 2000 }).width, 400);
  assert.equal(miniplayerSize({ width: 800, height: 600 }).width, 240);
  assert.ok(miniplayerSize({ width: 200, height: 400 }).width <= 200 - 16);
});

test("miniplayer: arrastar para fora da janela prende o miniplayer inteiro dentro dela", () => {
  const size = { width: 352, height: 198 };
  assert.deepEqual(clampMiniplayer({ x: -500, y: -40 }, size, viewport), { x: 8, y: 8 });
  assert.deepEqual(clampMiniplayer({ x: 5000, y: 5000 }, size, viewport), { x: 1600 - 352 - 8, y: 900 - 198 - 8 });
  assert.deepEqual(clampMiniplayer({ x: 300.4, y: 200.6 }, size, viewport), { x: 300, y: 201 });
  // janela menor que o miniplayer: fica colado na borda de cima/esquerda, sem posição negativa
  assert.deepEqual(clampMiniplayer({ x: 100, y: 100 }, size, { width: 300, height: 150 }), { x: 8, y: 8 });
});

test("miniplayer: os cantos respeitam cabeçalho e composer", () => {
  const size = { width: 352, height: 198 };
  assert.deepEqual(cornerPosition("bottom-right", size, viewport), { x: 1600 - 352 - MINIPLAYER_INSETS.right, y: 900 - 198 - MINIPLAYER_INSETS.bottom });
  assert.deepEqual(cornerPosition("top-left", size, viewport), { x: MINIPLAYER_INSETS.left, y: MINIPLAYER_INSETS.top });
});

test("miniplayer: ao soltar encaixa no canto mais próximo do centro", () => {
  const size = { width: 300, height: 170 };
  assert.equal(nearestCorner({ x: 10, y: 10 }, size, viewport), "top-left");
  assert.equal(nearestCorner({ x: 1200, y: 20 }, size, viewport), "top-right");
  assert.equal(nearestCorner({ x: 100, y: 700 }, size, viewport), "bottom-left");
  assert.equal(nearestCorner({ x: 1250, y: 700 }, size, viewport), "bottom-right");
});

test("miniplayer: setas levam ao canto vizinho e o canto salvo inválido volta ao padrão", () => {
  assert.equal(MINIPLAYER_CORNER_KEY, "dispeak-miniplayer-corner");
  assert.equal(cornerFromKey("bottom-right", "ArrowUp"), "top-right");
  assert.equal(cornerFromKey("bottom-right", "ArrowLeft"), "bottom-left");
  assert.equal(cornerFromKey("top-left", "ArrowDown"), "bottom-left");
  assert.equal(cornerFromKey("top-left", "ArrowRight"), "top-right");
  assert.equal(cornerFromKey("top-left", "ArrowUp"), null);
  assert.equal(cornerFromKey("top-left", "Enter"), null);
  assert.equal(parseMiniplayerCorner("top-left"), "top-left");
  assert.equal(parseMiniplayerCorner("meio"), "bottom-right");
  assert.equal(parseMiniplayerCorner(null), "bottom-right");
});

test("miniplayer: clique não vira arraste", () => {
  assert.equal(isDrag({ x: 0, y: 0 }, { x: 2, y: 2 }), false);
  assert.equal(isDrag({ x: 0, y: 0 }, { x: 6, y: 0 }), true);
});

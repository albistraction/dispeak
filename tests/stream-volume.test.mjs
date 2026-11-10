import assert from "node:assert/strict";
import test from "node:test";
import { STREAM_VOLUMES_LIMIT, STREAM_VOLUMES_STORAGE_KEY, defaultStreamVolumeFrom, parseStreamVolumes, serializeStreamVolumes, streamVolumeKey, streamVolumeOf, toggledStreamVolume, volumeFromKey, volumeFromPointer, volumePercent, withStreamVolume } from "../frontend/app/room-client/stream-volume.ts";

test("volume por transmissão: chave por pessoa e tipo, não pelo id da captura", () => {
  assert.equal(STREAM_VOLUMES_STORAGE_KEY, "dispeak-stream-volumes");
  assert.equal(streamVolumeKey({ userId: "u1", kind: "screen" }), "screen:u1");
  assert.notEqual(streamVolumeKey({ userId: "u1", kind: "screen" }), streamVolumeKey({ userId: "u2", kind: "screen" }));
});

test("volume por transmissão: lê só valores válidos e aguenta lixo no armazenamento", () => {
  assert.deepEqual(parseStreamVolumes(null), {});
  assert.deepEqual(parseStreamVolumes("não é json"), {});
  assert.deepEqual(parseStreamVolumes("[0.5]"), {});
  assert.deepEqual(parseStreamVolumes(JSON.stringify({ "screen:a": 0.4, "screen:b": 2, "screen:c": -1, "screen:d": "0.3", "screen:e": 0 })), { "screen:a": 0.4, "screen:e": 0 });
});

test("volume por transmissão: sem valor salvo usa o padrão (nunca nasce zerado)", () => {
  assert.equal(streamVolumeOf({}, "screen:a"), 1);
  assert.equal(streamVolumeOf({}, "screen:a", 0.7), 0.7);
  assert.equal(streamVolumeOf({ "screen:a": 0 }, "screen:a", 0.7), 0, "mudo salvo continua mudo");
});

test("volume por transmissão: gravar mantém as outras telas, prende em 0–1 e respeita o limite", () => {
  const first = withStreamVolume({}, "screen:a", 0.333);
  assert.deepEqual(first, { "screen:a": 0.33 });
  const second = withStreamVolume(first, "screen:b", 7);
  assert.deepEqual(second, { "screen:a": 0.33, "screen:b": 1 });
  assert.deepEqual(parseStreamVolumes(serializeStreamVolumes(second)), second);
  let many = {};
  for (let index = 0; index < STREAM_VOLUMES_LIMIT + 5; index += 1) many = withStreamVolume(many, `screen:${index}`, 0.5);
  assert.equal(Object.keys(many).length, STREAM_VOLUMES_LIMIT);
  assert.equal(many["screen:0"], undefined, "a mais antiga sai primeiro");
  assert.equal(many[`screen:${STREAM_VOLUMES_LIMIT + 4}`], 0.5);
});

test("volume por transmissão: o mudo lembra o volume anterior e desmutar nunca volta a 0", () => {
  assert.deepEqual(toggledStreamVolume(0.6, 1), { volume: 0, remembered: 0.6 });
  assert.deepEqual(toggledStreamVolume(0, 0.6), { volume: 0.6, remembered: 0.6 });
  assert.deepEqual(toggledStreamVolume(0, 0), { volume: 0.1, remembered: 0 });
});

test("slider vertical de volume: teclado no padrão WAI-ARIA", () => {
  assert.equal(volumeFromKey("ArrowUp", 0.5), 0.55);
  assert.equal(volumeFromKey("ArrowRight", 0.5), 0.55);
  assert.equal(volumeFromKey("ArrowDown", 0.5), 0.45);
  assert.equal(volumeFromKey("PageUp", 0.95), 1, "preso no máximo");
  assert.equal(volumeFromKey("PageDown", 0.05), 0, "preso no mínimo");
  assert.equal(volumeFromKey("Home", 0.5), 0);
  assert.equal(volumeFromKey("End", 0.5), 1);
  assert.equal(volumeFromKey("Enter", 0.5), null);
});

test("slider vertical de volume: a base da trilha é 0% e o topo 100%", () => {
  const track = { top: 100, height: 100 };
  assert.equal(volumeFromPointer(200, track), 0);
  assert.equal(volumeFromPointer(100, track), 1);
  assert.equal(volumeFromPointer(150, track), 0.5);
  assert.equal(volumeFromPointer(40, track), 1, "acima da trilha prende no máximo");
  assert.equal(volumeFromPointer(260, track), 0, "abaixo da trilha prende no mínimo");
  assert.equal(volumeFromPointer(150, { top: 0, height: 0 }), 0);
  assert.equal(volumePercent(0.456), 46);
});

// Regressão: o volume padrão das telas vinha do player de sessão; um filme mutado (dispeak-screen-volume = "0")
// fazia toda transmissão nova nascer muda, e só o PiP do navegador (que desmuta o <video>) trazia o som.
test("volume padrão de tela nova: filme mutado não deixa transmissão muda", () => {
  assert.equal(defaultStreamVolumeFrom("0"), 1);
  assert.equal(defaultStreamVolumeFrom(null), 1);
  assert.equal(defaultStreamVolumeFrom(""), 1);
  assert.equal(defaultStreamVolumeFrom("abc"), 1);
  assert.equal(defaultStreamVolumeFrom("7"), 1);
  assert.equal(defaultStreamVolumeFrom("0.6"), 0.6);
});

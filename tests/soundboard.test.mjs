import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SOUNDBOARD_PREFS, fetchAndDecodeSound, isSoundboardSoundUrl, normalizeSoundboardPrefs, playSoundboardBuffer, soundboardRingMs } from "../frontend/app/room-client/soundboard.ts";
import { SOUNDBOARD_TONES, soundboardTone, soundboardToneIndex } from "../frontend/app/workspace-client/soundboard-tones.ts";

test("fetchAndDecodeSound busca e decodifica uma vez só, reaproveitando o cache na segunda chamada com a mesma URL", async () => {
  let fetchCalls = 0;
  let decodeCalls = 0;
  const fakeContext = { decodeAudioData: async (buf) => { decodeCalls += 1; return { fakeBuffer: true, byteLength: buf.byteLength }; } };
  const fakeFetch = async () => { fetchCalls += 1; return { ok: true, arrayBuffer: async () => new ArrayBuffer(12) }; };
  const cache = new Map();

  const first = await fetchAndDecodeSound("https://instants.test/som.mp3", "http://api.test", fakeContext, cache, fakeFetch);
  assert.equal(fetchCalls, 1);
  assert.equal(decodeCalls, 1);
  assert.deepEqual(first, { fakeBuffer: true, byteLength: 12 });

  const second = await fetchAndDecodeSound("https://instants.test/som.mp3", "http://api.test", fakeContext, cache, fakeFetch);
  assert.equal(fetchCalls, 1, "não deve rebuscar a mesma URL");
  assert.equal(decodeCalls, 1, "não deve redecodificar a mesma URL");
  assert.equal(second, first, "devolve exatamente o AudioBuffer do cache");
});

test("fetchAndDecodeSound propaga erro quando o proxy responde mal, sem poluir o cache", async () => {
  const fakeContext = { decodeAudioData: async () => { throw new Error("não deveria decodificar"); } };
  const fakeFetch = async () => ({ ok: false, arrayBuffer: async () => new ArrayBuffer(0) });
  const cache = new Map();
  await assert.rejects(() => fetchAndDecodeSound("https://instants.test/quebrado.mp3", "http://api.test", fakeContext, cache, fakeFetch), /Som indisponível/);
  assert.equal(cache.size, 0);
});

test("playSoundboardBuffer toca só na saída local (nunca na malha), com o volume pedido, e devolve a duração em ms", () => {
  const calls = [];
  const fakeSource = { buffer: null, connect(target) { calls.push(["source.connect", target]); }, disconnect() { calls.push(["source.disconnect"]); }, start() { calls.push(["source.start"]); }, onended: null };
  const fakeGain = { gain: { value: 0 }, connect(target) { calls.push(["gain.connect", target]); }, disconnect() { calls.push(["gain.disconnect"]); } };
  const fakeDestination = { name: "ctx-destination" };
  const context = { createBufferSource: () => fakeSource, createGain: () => fakeGain, destination: fakeDestination };
  const buffer = { duration: 1.2 };

  const durationMs = playSoundboardBuffer(buffer, context, 0.5);

  assert.equal(durationMs, 1200);
  assert.equal(fakeSource.buffer, buffer);
  assert.equal(fakeGain.gain.value, 0.5);
  const gainTargets = calls.filter(([name]) => name === "gain.connect").map(([, target]) => target);
  assert.deepEqual(gainTargets, [fakeDestination], "só o alto-falante local — o som não entra no microfone");
  assert.ok(calls.some(([name]) => name === "source.start"));
  fakeSource.onended();
  assert.ok(calls.some(([name]) => name === "gain.disconnect"));
  assert.ok(calls.some(([name]) => name === "source.disconnect"));
});

test("playSoundboardBuffer com volume zero não toca nada e limita volume acima de 1", () => {
  let started = 0;
  const fakeGain = { gain: { value: 0 }, connect() {}, disconnect() {} };
  const context = { createBufferSource: () => ({ connect() {}, disconnect() {}, start() { started += 1; } }), createGain: () => fakeGain, destination: {} };
  assert.equal(playSoundboardBuffer({ duration: 1 }, context, 0), 0);
  assert.equal(started, 0);
  playSoundboardBuffer({ duration: 1 }, context, 3);
  assert.equal(fakeGain.gain.value, 1);
});

test("isSoundboardSoundUrl só aceita MP3 do MyInstants por https", () => {
  assert.equal(isSoundboardSoundUrl("https://www.myinstants.com/media/sounds/dog.mp3"), true);
  assert.equal(isSoundboardSoundUrl("https://myinstants.com/media/sounds/dog.mp3"), true);
  assert.equal(isSoundboardSoundUrl("http://www.myinstants.com/media/sounds/dog.mp3"), false);
  assert.equal(isSoundboardSoundUrl("https://evil.example/dog.mp3"), false);
  assert.equal(isSoundboardSoundUrl("https://www.myinstants.com.evil.example/dog.mp3"), false);
  assert.equal(isSoundboardSoundUrl(42), false);
  assert.equal(isSoundboardSoundUrl("não é url"), false);
});

test("soundboardRingMs segue a duração do som com piso e teto, e cai em 2 s sem duração", () => {
  assert.equal(soundboardRingMs(undefined), 2000);
  assert.equal(soundboardRingMs(Number.NaN), 2000);
  assert.equal(soundboardRingMs(-5), 2000);
  assert.equal(soundboardRingMs(300), 1200);
  assert.equal(soundboardRingMs(4321), 4321);
  assert.equal(soundboardRingMs(120000), 15000);
});

test("normalizeSoundboardPrefs aceita só volume 0–1 e mudo booleano, com padrão de 70%", () => {
  assert.deepEqual(DEFAULT_SOUNDBOARD_PREFS, { volume: 0.7, muted: false });
  assert.deepEqual(normalizeSoundboardPrefs(null), { volume: 0.7, muted: false });
  assert.deepEqual(normalizeSoundboardPrefs("lixo"), { volume: 0.7, muted: false });
  assert.deepEqual(normalizeSoundboardPrefs({ volume: 0.3, muted: true }), { volume: 0.3, muted: true });
  assert.deepEqual(normalizeSoundboardPrefs({ volume: 9, muted: "sim" }), { volume: 1, muted: false });
  assert.deepEqual(normalizeSoundboardPrefs({ volume: "alto" }), { volume: 0.7, muted: false });
});

test("soundboardToneIndex é determinístico, fica dentro da paleta e espalha sons diferentes", () => {
  assert.equal(soundboardToneIndex("dog-fart"), soundboardToneIndex("dog-fart"));
  assert.equal(soundboardTone("dog-fart"), SOUNDBOARD_TONES[soundboardToneIndex("dog-fart")]);
  const used = new Set();
  for (let index = 0; index < 200; index++) {
    const tone = soundboardToneIndex(`som-${index}`);
    assert.ok(Number.isInteger(tone) && tone >= 0 && tone < SOUNDBOARD_TONES.length);
    used.add(tone);
  }
  assert.equal(used.size, SOUNDBOARD_TONES.length, "200 sons precisam usar todas as cores da paleta");
  assert.equal(soundboardToneIndex("", 8), soundboardToneIndex("", 8));
  assert.equal(soundboardToneIndex("qualquer", 0), 0);
});

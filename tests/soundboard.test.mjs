import assert from "node:assert/strict";
import test from "node:test";
import { fetchAndDecodeSound, playSoundboardSound } from "../app/room-client/soundboard.ts";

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

test("playSoundboardSound devolve false sem lançar quando não há supressor (fallback nativo do navegador)", () => {
  const buffer = {};
  assert.equal(playSoundboardSound(buffer, null), false);
});

test("playSoundboardSound conecta no destino da malha WebRTC E no destino local, e inicia a reprodução", () => {
  const calls = [];
  const fakeSource = { buffer: null, connect(target) { calls.push(["source.connect", target]); }, disconnect() { calls.push(["source.disconnect"]); }, start() { calls.push(["source.start"]); }, onended: null };
  const fakeGain = { gain: { value: 0 }, connect(target) { calls.push(["gain.connect", target]); }, disconnect() { calls.push(["gain.disconnect"]); } };
  const fakeCtxDestination = { name: "ctx-destination" };
  const fakeSuppressorDestination = { name: "suppressor-destination" };
  const fakeSuppressor = {
    context: { createBufferSource: () => fakeSource, createGain: () => fakeGain, destination: fakeCtxDestination },
    destination: fakeSuppressorDestination,
  };
  const buffer = { duration: 1.2 };

  const played = playSoundboardSound(buffer, fakeSuppressor, 0.5);

  assert.equal(played, true);
  assert.equal(fakeSource.buffer, buffer);
  assert.equal(fakeGain.gain.value, 0.5);
  const gainConnectTargets = calls.filter(([name]) => name === "gain.connect").map(([, target]) => target);
  assert.ok(gainConnectTargets.includes(fakeSuppressorDestination), "precisa conectar no destino da malha WebRTC (todo mundo ouve)");
  assert.ok(gainConnectTargets.includes(fakeCtxDestination), "precisa conectar no destino local (quem clicou também ouve)");
  assert.ok(calls.some(([name]) => name === "source.start"), "precisa iniciar a reprodução");

  fakeSource.onended();
  assert.ok(calls.some(([name]) => name === "gain.disconnect"));
  assert.ok(calls.some(([name]) => name === "source.disconnect"));
});

test("playSoundboardSound usa volume padrão de 0.7 quando não informado", () => {
  const fakeGain = { gain: { value: 0 }, connect() {}, disconnect() {} };
  const fakeSource = { buffer: null, connect() {}, disconnect() {}, start() {}, onended: null };
  const fakeSuppressor = { context: { createBufferSource: () => fakeSource, createGain: () => fakeGain, destination: {} }, destination: {} };
  playSoundboardSound({}, fakeSuppressor);
  assert.equal(fakeGain.gain.value, 0.7);
});

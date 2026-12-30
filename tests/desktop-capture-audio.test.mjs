import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { RING_READER_WORKLET_SOURCE, parseRingLayout, readNewFrames, readWindowsGlitches } from "../frontend/app/desktop-capture-audio.ts";

const layout = { capacityFrames: 4, sampleRate: 48000, channels: 2, headerBytes: 16 };

function makeBuffers(writeFrame, frames) {
  const header = new DataView(new ArrayBuffer(16));
  header.setUint32(0, writeFrame, true);
  const data = new Float32Array(layout.capacityFrames * layout.channels);
  data.set(frames);
  return { header, data };
}

test("parseRingLayout lê additionalData já desserializado pelo WebView2 (não é uma string JSON)", () => {
  assert.deepEqual(parseRingLayout({ capacityFrames: 48000, sampleRate: 48000, channels: 2, headerBytes: 16 }), {
    capacityFrames: 48000, sampleRate: 48000, channels: 2, headerBytes: 16,
  });
});

test("parseRingLayout rejeita layout incompleto", () => {
  assert.throws(() => parseRingLayout({ capacityFrames: 48000 }));
});

test("readNewFrames não retorna nada quando o produtor ainda não escreveu", () => {
  const { header, data } = makeBuffers(0, []);
  const result = readNewFrames(header, data, layout, 0);
  assert.equal(result.samples.length, 0);
  assert.equal(result.nextReadFrame, 0);
});

test("readNewFrames lê exatamente os quadros novos, na ordem certa", () => {
  // 2 quadros estéreo escritos nas posições 0 e 1 do ring
  const { header, data } = makeBuffers(2, [0.1, -0.1, 0.2, -0.2]);
  const result = readNewFrames(header, data, layout, 0);
  assert.deepEqual(Array.from(result.samples).map((sample) => Number(sample.toFixed(6))), [0.1, -0.1, 0.2, -0.2]);
  assert.equal(result.nextReadFrame, 2);
});

test("readNewFrames lida com o ring dando a volta", () => {
  // capacidade 4 quadros; escreveu do índice 3 ao 5 (volta pro início em 4%4=0)
  const data = new Float32Array(layout.capacityFrames * layout.channels);
  data.set([9, 9], 3 * 2); // quadro 3 (índice físico 3)
  data.set([1, 1], 0 * 2); // quadro 4 (índice físico 0, deu a volta)
  data.set([2, 2], 1 * 2); // quadro 5 (índice físico 1)
  const header = new DataView(new ArrayBuffer(16));
  header.setUint32(0, 6, true);
  const result = readNewFrames(header, data, layout, 3);
  assert.deepEqual(Array.from(result.samples), [9, 9, 1, 1, 2, 2]);
  assert.equal(result.nextReadFrame, 6);
});

test("readNewFrames detecta overrun e pula para o quadro mais recente em vez de devolver lixo", () => {
  const { header, data } = makeBuffers(100, [1, 1, 2, 2, 3, 3, 4, 4]);
  // consumidor ficou muito para trás (lastReadFrame=0, capacidade=4, writeFrame=100)
  const result = readNewFrames(header, data, layout, 0);
  assert.equal(result.samples.length, layout.capacityFrames * layout.channels);
  assert.equal(result.nextReadFrame, 100);
});

// Executa a MESMA string que vai para o AudioWorklet, com a captura e o AudioContext em relógios diferentes (ppm).
function loadReader() {
  let Reader = null;
  const messages = [];
  vm.runInNewContext(RING_READER_WORKLET_SOURCE, {
    sampleRate: 48000,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (message) => messages.push(message) }; } },
    registerProcessor: (name, processorClass) => { assert.equal(name, "dispeak-ring-reader"); Reader = processorClass; },
  });
  const reader = new Reader();
  return { reader, messages, push: (samples) => reader.port.onmessage({ data: samples }) };
}

function playWithDrift({ ppm, minutes, frequency = 440, pausedAt = () => false }) {
  const { reader, messages, push } = loadReader();
  const out = [new Float32Array(128), new Float32Array(128)];
  const step = 128 / 48000 / (1 + ppm / 1e6);
  let sent = 0, nextPoll = 0, seed = 1, last = 0, maxJump = 0, worstQueue = 0;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let time = 0; time < minutes * 60; time += step) {
    if (time >= nextPoll && !pausedAt(time)) {
      const ready = Math.floor(time / 0.01) * 480;
      const chunk = new Float32Array((ready - sent) * 2);
      for (let i = 0; i < ready - sent; i++) chunk[i * 2] = chunk[i * 2 + 1] = 0.5 * Math.sin((2 * Math.PI * frequency * (sent + i)) / 48000);
      if (ready > sent) push(chunk);
      sent = ready;
      nextPoll = time + 0.01 + random() * 0.004;
    }
    reader.process([], [out]);
    if (time > 1) { for (const sample of out[0]) { maxJump = Math.max(maxJump, Math.abs(sample - last)); last = sample; } worstQueue = Math.max(worstQueue, reader.write - reader.read); }
    else last = out[0][127];
  }
  return { stats: messages.at(-1), maxJump, worstQueue };
}

// Regressão (2026-12-30): o som da transmissão pipocava depois de alguns minutos e só reabrir resolvia.
for (const ppm of [400, -400]) test(`fila de áudio: relógios ${ppm} ppm diferentes por 5 min não pipocam nem acumulam atraso`, () => {
  const { stats, maxJump, worstQueue } = playWithDrift({ ppm, minutes: 5 });
  assert.equal(stats.gaps, 0);
  assert.equal(stats.skippedFrames, 0);
  assert.ok(maxJump < 0.04, `onda contínua: um tom de 440 Hz a 0,5 nunca salta tanto entre amostras (${maxJump})`);
  assert.ok(worstQueue < 48 * 120, `a fila fica curta (${worstQueue} quadros)`);
  assert.ok(Math.abs(stats.correctionPpm + ppm) < 150, `a correção segue a diferença dos relógios (${stats.correctionPpm})`);
});

test("fila de áudio: página travada por 150 ms conta uma falha só e volta com mais folga", () => {
  const { stats } = playWithDrift({ ppm: 100, minutes: 1, pausedAt: (time) => time > 20 && time < 20.15 });
  assert.equal(stats.gaps, 1);
  assert.ok(stats.gapFrames > 0 && stats.gapFrames < 48 * 200);
});

test("fila de áudio: a fonte calada por muito tempo não é falha, e som mais curto que a folga ainda sai", () => {
  const { reader, messages, push } = loadReader();
  const out = [new Float32Array(128), new Float32Array(128)];
  let heard = 0;
  for (const blocks of [400, 400]) {
    push(new Float32Array(960 * 2).fill(0.5)); // 20 ms
    for (let block = 0; block < blocks; block++) { reader.process([], [out]); if (out[0][64] > 0.4) heard++; }
  }
  assert.ok(heard >= 12, `os dois sons tocaram (${heard} blocos)`);
  assert.equal(messages.at(-1).gaps, 0);
});

test("readWindowsGlitches: só o app que tem o contador no cabeçalho informa", () => {
  const header = new DataView(new ArrayBuffer(32));
  header.setUint32(16, 7, true);
  assert.equal(readWindowsGlitches(header, { ...layout, headerBytes: 32 }), 7);
  assert.equal(readWindowsGlitches(new DataView(new ArrayBuffer(16)), layout), null);
});

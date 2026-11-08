import assert from "node:assert/strict";
import test from "node:test";
import { parseRingLayout, readNewFrames } from "../frontend/app/desktop-capture-audio.ts";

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

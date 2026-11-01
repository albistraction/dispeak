import assert from "node:assert/strict";
import test from "node:test";
import { framesToRead, isSlottedLayout, isVideoLayoutData, parseVideoLayout, readFrameHeader, readSlotFrame, slotStillHolds } from "../app/desktop-capture-video.ts";

test("parseVideoLayout lê additionalData já desserializado pelo WebView2 (não é uma string JSON)", () => {
  assert.deepEqual(parseVideoLayout({ headerBytes: 16, capacityBytes: 8294400 }), { headerBytes: 16, capacityBytes: 8294400 });
});

test("parseVideoLayout rejeita layout incompleto", () => {
  assert.throws(() => parseVideoLayout({ headerBytes: 16 }));
});

test("readFrameHeader lê contador, largura, altura e o timestamp real de captura do cabeçalho", () => {
  const header = new DataView(new ArrayBuffer(24));
  header.setUint32(0, 42, true);
  header.setInt32(4, 1920, true);
  header.setInt32(8, 1080, true);
  header.setBigInt64(16, 123456789n, true);
  assert.deepEqual(readFrameHeader(header), { frameCounter: 42, width: 1920, height: 1080, timestampMicros: 123456789n });
});

// Layout versão 2 (desktop/Concord.Desktop/Bridge/VideoSharedBufferLayout.cs):
// simula a escrita do nativo com os mesmos offsets para travar o contrato.
const HEADER_BYTES = 128;
const layoutV2 = { kind: "video", version: 2, headerBytes: HEADER_BYTES, slotCount: 3, slotBytes: 64, totalBytes: HEADER_BYTES + 3 * 64 };

function writeLikeNative(view, frame, { width = 2, height = 2, stride = 16, timestamp = BigInt(frame) * 1000n, finish = true } = {}) {
  const meta = 16 + 32 * (frame % 3);
  view.setUint32(meta, frame, true); // beginFrame antes dos pixels
  if (!finish) return;
  view.setInt32(meta + 8, width, true);
  view.setInt32(meta + 12, height, true);
  view.setInt32(meta + 16, stride, true);
  view.setBigInt64(meta + 24, timestamp, true);
  view.setUint32(meta + 4, frame, true); // endFrame depois dos pixels
  view.setUint32(0, frame, true); // latestFrame
}

test("parseVideoLayout aceita a versão 2 em slots e isVideoLayoutData separa vídeo do ring de áudio", () => {
  assert.deepEqual(parseVideoLayout(layoutV2), { version: 2, headerBytes: HEADER_BYTES, slotCount: 3, slotBytes: 64, totalBytes: HEADER_BYTES + 192 });
  assert.equal(isSlottedLayout(parseVideoLayout(layoutV2)), true);
  assert.equal(isSlottedLayout(parseVideoLayout({ headerBytes: 24, capacityBytes: 100 })), false);
  assert.throws(() => parseVideoLayout({ ...layoutV2, totalBytes: 10 }));
  assert.throws(() => parseVideoLayout({ ...layoutV2, slotCount: 1 }));
  assert.equal(isVideoLayoutData(layoutV2), true);
  assert.equal(isVideoLayoutData({ headerBytes: 24, capacityBytes: 100 }), true);
  assert.equal(isVideoLayoutData({ capacityFrames: 9600, sampleRate: 48000, channels: 2, headerBytes: 16 }), false);
});

test("framesToRead entrega todos os quadros não lidos que ainda estão intactos, em ordem", () => {
  assert.deepEqual(framesToRead(0, 0, 3), []);
  assert.deepEqual(framesToRead(1, 0, 3), [1]);
  assert.deepEqual(framesToRead(5, 5, 3), []);
  // Tick atrasado (thread principal ocupada): dois quadros novos, nenhum perdido.
  assert.deepEqual(framesToRead(7, 5, 3), [6, 7]);
  // Muito atrasado: o slot do quadro 8 está sendo reescrito com o 11, então só 9 e 10.
  assert.deepEqual(framesToRead(10, 5, 3), [9, 10]);
});

test("readSlotFrame lê o quadro do slot n % 3 com stride e offset de pixels", () => {
  const view = new DataView(new ArrayBuffer(layoutV2.totalBytes));
  for (let frame = 1; frame <= 4; frame++) writeLikeNative(view, frame);
  const layout = parseVideoLayout(layoutV2);
  assert.deepEqual(readSlotFrame(view, layout, 4), { frame: 4, width: 2, height: 2, stride: 16, timestampMicros: 4000n, pixelOffset: HEADER_BYTES + 64 });
  assert.equal(readSlotFrame(view, layout, 3)?.pixelOffset, HEADER_BYTES);
  assert.equal(readSlotFrame(view, layout, 1), null); // o slot 1 já guarda o quadro 4
  writeLikeNative(view, 5, { stride: 4 }); // stride menor que largura·4: inválido
  assert.equal(readSlotFrame(view, layout, 5), null);
});

test("seq-lock: quadro sobrescrito durante a cópia é descartado em vez de sair rasgado", () => {
  const view = new DataView(new ArrayBuffer(layoutV2.totalBytes));
  const layout = parseVideoLayout(layoutV2);
  writeLikeNative(view, 2);
  assert.ok(readSlotFrame(view, layout, 2));
  assert.equal(slotStillHolds(view, layout, 2), true);
  // Enquanto o JS copiava o quadro 2, o nativo começou o 5 no mesmo slot (5 % 3 = 2).
  writeLikeNative(view, 5, { finish: false });
  assert.equal(slotStillHolds(view, layout, 2), false);
});

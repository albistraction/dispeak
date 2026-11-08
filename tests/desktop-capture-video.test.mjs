import assert from "node:assert/strict";
import test from "node:test";
import { IDLE_REPEAT_MS, idleRepeatDue, repeatTimestampMicros, framesToRead, isSlottedLayout, isVideoLayoutData, nativeFrameBytes, nativeVideoFrameInit, parseVideoLayout, readFrameHeader, readSlotFrame, slotStillHolds } from "../frontend/app/desktop-capture-video.ts";
import { STREAM_STALL_LOADING_MS } from "../frontend/app/room-client/stream-health.ts";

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

function writeLikeNative(view, frame, { width = 2, height = 2, stride = 16, timestamp = BigInt(frame) * 1000n, finish = true, format } = {}) {
  const meta = 16 + 32 * (frame % 3);
  view.setUint32(meta, frame, true); // beginFrame antes dos pixels
  if (!finish) return;
  view.setInt32(meta + 8, width, true);
  view.setInt32(meta + 12, height, true);
  view.setInt32(meta + 16, stride, true);
  if (format !== undefined) view.setInt32(meta + 20, format, true); // versão 3: 0 = BGRA, 1 = NV12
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
  assert.deepEqual(readSlotFrame(view, layout, 4), { frame: 4, width: 2, height: 2, stride: 16, timestampMicros: 4000n, pixelOffset: HEADER_BYTES + 64, format: "BGRA", byteLength: 32 });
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

// Versão 3: a 2 com o formato por quadro em [20..24) do metadado do slot.
const layoutV3 = { ...layoutV2, version: 3 };

test("parseVideoLayout aceita a versão 3 e a trata como layout em slots", () => {
  const layout = parseVideoLayout(layoutV3);
  assert.equal(layout.version, 3);
  assert.equal(isSlottedLayout(layout), true);
  assert.equal(isVideoLayoutData(layoutV3), true);
  assert.throws(() => parseVideoLayout({ ...layoutV3, version: 4 })); // app mais novo que a página: sem capacityBytes, ignora
});

test("nativeFrameBytes: NV12 ocupa stride·altura·3/2, exige lados pares e linha ≥ largura", () => {
  assert.equal(nativeFrameBytes("NV12", 1920, 1080, 1920), 1920 * 1080 * 3 / 2);
  assert.equal(nativeFrameBytes("NV12", 1366, 768, 1408), 1408 * 768 * 3 / 2); // pitch alinhado do driver
  assert.equal(nativeFrameBytes("NV12", 1921, 1080, 1984), null);
  assert.equal(nativeFrameBytes("NV12", 1920, 1081, 1920), null);
  assert.equal(nativeFrameBytes("NV12", 1920, 1080, 1919), null);
  assert.equal(nativeFrameBytes("BGRA", 1920, 1080, 7680), 7680 * 1080);
  assert.equal(nativeFrameBytes("BGRA", 1920, 1080, 1920), null);
});

test("readSlotFrame lê NV12 da versão 3 com os planos Y e UV nos offsets do nativo", () => {
  // 4x2, stride 8: Y = 2 linhas (16 B), UV = 1 linha (8 B) logo depois, em stride·altura.
  const width = 4, height = 2, stride = 8;
  const buffer = new ArrayBuffer(layoutV3.totalBytes);
  const view = new DataView(buffer);
  const layout = parseVideoLayout(layoutV3);
  writeLikeNative(view, 1, { width, height, stride, format: 1 });
  const slot = readSlotFrame(view, layout, 1);
  assert.deepEqual(slot, { frame: 1, width, height, stride, timestampMicros: 1000n, pixelOffset: HEADER_BYTES + 64, format: "NV12", byteLength: 24 });
  const pixels = new Uint8Array(buffer, slot.pixelOffset, slot.byteLength);
  pixels.fill(16, 0, stride * height); // Y como o nativo grava
  pixels.fill(128, stride * height); // UV logo depois
  const init = nativeVideoFrameInit(slot.format, slot.width, slot.height, slot.stride, 0);
  assert.equal(pixels[init.layout[0].offset], 16);
  assert.equal(pixels[init.layout[1].offset - 1], 16);
  assert.equal(pixels[init.layout[1].offset], 128);
  assert.equal(init.layout[1].offset + init.layout[1].stride * height / 2, slot.byteLength);
});

test("readSlotFrame descarta NV12 inválido e formato desconhecido; a versão 2 ignora o campo de formato", () => {
  const view = new DataView(new ArrayBuffer(layoutV3.totalBytes));
  writeLikeNative(view, 1, { width: 3, height: 2, stride: 8, format: 1 }); // largura ímpar
  assert.equal(readSlotFrame(view, parseVideoLayout(layoutV3), 1), null);
  writeLikeNative(view, 2, { width: 4, height: 2, stride: 8, format: 7 }); // formato de um app mais novo
  assert.equal(readSlotFrame(view, parseVideoLayout(layoutV3), 2), null);
  writeLikeNative(view, 3, { width: 8, height: 8, stride: 8, format: 1 }); // 96 B > slot de 64 B
  assert.equal(readSlotFrame(view, parseVideoLayout(layoutV3), 3), null);
  // Na versão 2 o campo não existe: lixo ali não muda o formato (sempre BGRA).
  writeLikeNative(view, 4, { format: 1 });
  assert.equal(readSlotFrame(view, parseVideoLayout(layoutV2), 4)?.format, "BGRA");
});

test("nativeVideoFrameInit: NV12 com dois planos e BT.709 limitado, sem alpha; BGRA mantém alpha discard", () => {
  assert.deepEqual(nativeVideoFrameInit("NV12", 1920, 1080, 2048, 42), {
    format: "NV12", codedWidth: 1920, codedHeight: 1080, timestamp: 42,
    layout: [{ offset: 0, stride: 2048 }, { offset: 2048 * 1080, stride: 2048 }],
    colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false },
  });
  assert.deepEqual(nativeVideoFrameInit("BGRA", 2, 2, 16, 7), { format: "BGRA", codedWidth: 2, codedHeight: 2, timestamp: 7, layout: [{ offset: 0, stride: 16 }], alpha: "discard" });
});

test("janela parada repete o último quadro antes de quem assiste ver Carregando", () => {
  // Página do navegador parada: a captura de janela não entrega quadro, e sem quadro por 700 ms
  // quem assiste via o spinner com a conexão boa (tick de 16 ms + atraso de rede ainda cabem).
  assert.ok(IDLE_REPEAT_MS + 16 * 2 < STREAM_STALL_LOADING_MS);
  assert.equal(idleRepeatDue(1000, null), false, "nada escrito ainda: nada a repetir");
  assert.equal(idleRepeatDue(1000 + IDLE_REPEAT_MS - 1, 1000), false, "fonte ainda mexendo");
  assert.equal(idleRepeatDue(1000 + IDLE_REPEAT_MS, 1000), true);
});

test("quadro repetido segue o relógio real e nunca volta no tempo", () => {
  assert.equal(repeatTimestampMicros(5_000_000, 250), 5_250_000);
  assert.equal(repeatTimestampMicros(5_000_000, 0), 5_000_001);
});

import assert from "node:assert/strict";
import test from "node:test";
import { parseVideoLayout, readFrameHeader } from "../app/desktop-capture-video.ts";

test("parseVideoLayout lê additionalData já desserializado pelo WebView2 (não é uma string JSON)", () => {
  assert.deepEqual(parseVideoLayout({ headerBytes: 16, capacityBytes: 8294400 }), { headerBytes: 16, capacityBytes: 8294400 });
});

test("parseVideoLayout rejeita layout incompleto", () => {
  assert.throws(() => parseVideoLayout({ headerBytes: 16 }));
});

test("readFrameHeader lê contador, largura e altura do cabeçalho", () => {
  const header = new DataView(new ArrayBuffer(16));
  header.setUint32(0, 42, true);
  header.setInt32(4, 1920, true);
  header.setInt32(8, 1080, true);
  assert.deepEqual(readFrameHeader(header), { frameCounter: 42, width: 1920, height: 1080 });
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SFU_VIDEO_MIN_BITRATE_KBPS, SFU_VIDEO_START_BITRATE_KBPS, withSfuVideoTuning, withVideoBitrateFloor } from "../app/room-client/sfu-sdp.ts";

// Trecho real da resposta do SFU da Cloudflare (2026-10-30), encurtado.
const ANSWER = [
  "v=0",
  "m=audio 1473 UDP/TLS/RTP/SAVPF 111",
  "a=rtpmap:111 opus/48000/2",
  "a=fmtp:111 minptime=10;useinbandfec=1",
  "m=video 9 UDP/TLS/RTP/SAVPF 125 37 96 35",
  "a=recvonly",
  "a=rtpmap:125 H264/90000",
  "a=fmtp:125 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
  "a=rtpmap:37 rtx/90000",
  "a=fmtp:37 apt=125",
  "a=rtpmap:96 VP8/90000",
  "a=rtpmap:35 rtx/90000",
  "a=fmtp:35 apt=96",
  "",
].join("\r\n");

const floor = `x-google-min-bitrate=${SFU_VIDEO_MIN_BITRATE_KBPS};x-google-start-bitrate=${SFU_VIDEO_START_BITRATE_KBPS}`;

test("o SFU recebe piso e partida de banda só nos codecs de vídeo", () => {
  const tuned = withVideoBitrateFloor(ANSWER);
  const lines = tuned.split("\r\n");
  assert.ok(lines.includes(`a=fmtp:125 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f;${floor}`), "H.264 ganha os parâmetros");
  assert.ok(lines.includes(`a=fmtp:96 ${floor}`), "VP8 sem fmtp ganha uma linha própria");
  assert.equal(lines.indexOf(`a=fmtp:96 ${floor}`), lines.indexOf("a=rtpmap:96 VP8/90000") + 1);
  assert.ok(lines.includes("a=fmtp:37 apt=125"), "RTX fica como estava");
  assert.ok(lines.includes("a=fmtp:111 minptime=10;useinbandfec=1"), "áudio fica como estava");
  assert.ok(tuned.endsWith("\r\n"), "mantém o fim de linha do SDP");
  assert.equal(withVideoBitrateFloor(tuned), tuned, "idempotente: renegociar não duplica os parâmetros");
});

test("o piso é aplicado em toda descrição remota que o SFU entrega", async () => {
  assert.equal(withSfuVideoTuning({ type: "answer" }).sdp, undefined);
  assert.ok(withSfuVideoTuning({ type: "offer", sdp: ANSWER }).sdp.includes(floor));
  const sfu = await readFile(new URL("../app/cloudflare-sfu.ts", import.meta.url), "utf8");
  assert.equal(sfu.match(/setRemoteDescription\(/g).length, sfu.match(/setRemoteDescription\(withSfuVideoTuning\(/g).length, "publicar, assinar e renegociar passam pelo ajuste");
});

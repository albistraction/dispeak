import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SFU_VIDEO_MIN_BITRATE_KBPS, SFU_VIDEO_START_BITRATE_KBPS, withSfuVideoTuning, withVideoBitrateFloor } from "../frontend/app/room-client/sfu-sdp.ts";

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
  const sfu = await readFile(new URL("../frontend/app/cloudflare-sfu.ts", import.meta.url), "utf8");
  assert.equal(sfu.match(/setRemoteDescription\(/g).length, sfu.match(/setRemoteDescription\(withSfuVideoTuning\(/g).length, "publicar, assinar e renegociar passam pelo ajuste");
});

test("o vídeo que enviamos pelo SFU usa o perfil H.264 que a placa de vídeo codifica", async () => {
  const { offersBaselineH264, withHardwareH264 } = await import("../frontend/app/room-client/sfu-sdp.ts");
  const sdp = [
    "v=0",
    "m=video 9 UDP/TLS/RTP/SAVPF 125",
    "a=sendonly",
    "a=fmtp:125 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
    "m=video 9 UDP/TLS/RTP/SAVPF 125",
    "a=recvonly",
    "a=fmtp:125 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
    "",
  ].join("\r\n");
  const [, received, sent] = withHardwareH264(sdp).split("\r\nm=");
  assert.ok(received.includes("profile-level-id=42e01f"), "o que chega dos outros fica como veio");
  assert.ok(sent.includes("profile-level-id=42001f"), "o que o SFU recebe de nós vira Baseline");
  assert.equal(withHardwareH264(withHardwareH264(sdp)), withHardwareH264(sdp));
  assert.equal(offersBaselineH264([{ mimeType: "video/H264", sdpFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42001f" }]), true, "Chromium");
  assert.equal(offersBaselineH264([{ mimeType: "video/H264", sdpFmtpLine: "profile-level-id=42e01f;level-asymmetry-allowed=1;packetization-mode=1" }]), false, "Firefox/Safari: sem troca");
  assert.ok(withSfuVideoTuning({ type: "answer", sdp }, true).sdp.includes("42001f"));
  assert.ok(!withSfuVideoTuning({ type: "answer", sdp }).sdp.includes("42001f"), "sem Baseline no navegador, nada muda");
});

// Regressão (2026-11-10, Edge 156): com a extensão de espaço de cor negociada, o Edge/WebView2 troca o
// decodificador por hardware pelo FFmpeg (WebView2Feedback #5755) e o 1080p60 engasga. Ela sai de toda
// descrição remota: do SFU (withSfuVideoTuning) e da malha P2P (withoutColorSpace).
test("a extensão de espaço de cor nunca é negociada (Edge/WebView2 cairia na decodificação por software)", async () => {
  const { withoutColorSpace, withoutColorSpaceExtension } = await import("../frontend/app/room-client/sfu-sdp.ts");
  const sdp = ["v=0", "m=video 9 UDP/TLS/RTP/SAVPF 96", "a=extmap:3 http://www.webrtc.org/experiments/rtp-hdrext/color-space", "a=extmap:4 urn:ietf:params:rtp-hdrext:sdes:mid", "a=rtpmap:96 H264/90000", ""].join("\r\n");
  const stripped = withoutColorSpaceExtension(sdp);
  assert.doesNotMatch(stripped, /color-space/);
  assert.match(stripped, /a=extmap:4 urn:ietf:params:rtp-hdrext:sdes:mid\r\n/, "as outras extensões ficam");
  assert.match(stripped, /a=rtpmap:96 H264\/90000\r\n$/);
  assert.equal(withoutColorSpaceExtension("v=0\nm=video 9\n"), "v=0\nm=video 9\n");
  assert.doesNotMatch(withSfuVideoTuning({ type: "answer", sdp }).sdp, /color-space/);
  assert.doesNotMatch(withoutColorSpace({ type: "offer", sdp }).sdp, /color-space/);
  assert.deepEqual(withoutColorSpace({ type: "rollback" }), { type: "rollback" });
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  assert.equal((room.match(/await peer\.setRemoteDescription\(withoutColorSpace\(data\.description\)\)/g) ?? []).length, 2, "oferta e resposta da malha");
  assert.doesNotMatch(room, /await peer\.setRemoteDescription\(data\.description\)/);
});

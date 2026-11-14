import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { computeStreamRates, formatStreamStats, readVideoStats } from "../frontend/app/room-client/stream-stats.ts";

const root = new URL("../", import.meta.url);

const outbound = (timestamp, bytesSent, framesEncoded, extra = {}) => [
  { id: "OT1", type: "outbound-rtp", kind: "video", timestamp, bytesSent, framesEncoded, frameWidth: 1920, frameHeight: 1080, codecId: "C1", remoteId: "RI1", qualityLimitationReason: "bandwidth", ...extra },
  { id: "OT0", type: "outbound-rtp", kind: "video", timestamp, bytesSent: 10, framesEncoded: 1, frameWidth: 480, frameHeight: 270 },
  { id: "OA", type: "outbound-rtp", kind: "audio", timestamp, bytesSent: 999999 },
  { id: "C1", type: "codec", mimeType: "video/VP9" },
  { id: "RI1", type: "remote-inbound-rtp", kind: "video", roundTripTime: 0.042 },
];

test("quem transmite: taxa, fps, resolução da camada maior, codec, limitação e RTT", () => {
  const first = readVideoStats(outbound(1000, 100_000, 30));
  const second = readVideoStats(outbound(2000, 350_000, 60));
  assert.equal(first.direction, "outbound");
  assert.equal(second.width, 1920, "com simulcast vale a camada de maior resolução");
  const view = computeStreamRates(first, second);
  assert.equal(view.bitrateKbps, 2000, "250 000 bytes em 1 s = 2 000 kbps");
  assert.equal(view.fps, 30);
  assert.equal(view.codec, "VP9");
  assert.equal(view.qualityLimitationReason, "bandwidth");
  assert.equal(Math.round(view.rttMs), 42);
  const rows = Object.fromEntries(formatStreamStats(view).map((row) => [row.label, row.value]));
  assert.deepEqual(rows, { "Taxa": "2.00 Mbps", "Quadros/s": "30", "Resolução": "1920×1080", "Codec": "VP9", "Captura": "—", "Encoder": "—", "Limitação": "banda", "RTT": "42 ms" });
});

test("quem assiste: perdas, jitter, quadros descartados, congelamentos e o fps informado pelo navegador", () => {
  const inbound = (timestamp, bytesReceived, framesDecoded) => [
    { id: "IT", type: "inbound-rtp", kind: "video", timestamp, bytesReceived, framesDecoded, framesPerSecond: 24, frameWidth: 1280, frameHeight: 720, codecId: "C", packetsLost: 7, jitter: 0.0125, framesDropped: 3, freezeCount: 1 },
    { id: "C", type: "codec", mimeType: "video/H264" },
    { id: "P", type: "candidate-pair", state: "succeeded", nominated: true, currentRoundTripTime: 0.08 },
  ];
  const view = computeStreamRates(readVideoStats(inbound(0, 0, 0)), readVideoStats(inbound(500, 62_500, 15)));
  assert.equal(view.direction, "inbound");
  assert.equal(view.bitrateKbps, 1000);
  assert.equal(view.fps, 24, "framesPerSecond do navegador vence a conta");
  const rows = Object.fromEntries(formatStreamStats(view).map((row) => [row.label, row.value]));
  assert.equal(rows["Taxa"], "1.00 Mbps");
  assert.equal(rows["Pacotes perdidos"], "7");
  assert.equal(rows["Jitter"], "12.5 ms");
  assert.equal(rows["Quadros descartados"], "3");
  assert.equal(rows["Congelamentos"], "1");
  assert.equal(rows["RTT"], "80 ms");
  assert.equal(rows["Limitação"], undefined, "limitação de qualidade é só de quem transmite");
});

test("sem leitura anterior, contador que voltou ou relatório sem vídeo: nada inventado", () => {
  const snapshot = readVideoStats(outbound(1000, 500, 10));
  assert.equal(computeStreamRates(null, snapshot).bitrateKbps, null);
  assert.equal(computeStreamRates(readVideoStats(outbound(500, 9_000, 50)), snapshot).bitrateKbps, null, "faixa trocada zera os contadores");
  assert.equal(computeStreamRates(snapshot, snapshot).bitrateKbps, null, "intervalo nulo");
  assert.equal(readVideoStats([{ id: "A", type: "inbound-rtp", kind: "audio" }]), null);
  assert.equal(formatStreamStats(computeStreamRates(null, snapshot))[0].value, "—");
});

test("o painel de depuração da transmissão existe para todos e só lê estatísticas locais", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /\{streamDebug && debugStreamTrack && <StreamDebugOverlay/);
  assert.ok(room.includes("focusedStreamTrack !== null ? [{ id: \"stream-debug\""));
  assert.doesNotMatch(room, /isAdmin && streamDebug/);
  assert.doesNotMatch(room, /Depuração \(só administradores\)/);
  assert.ok(room.includes("{ id: \"stream-debug\", label: \"Depuração da transmissão\", icon: <RiPulseFill />, checked: streamDebug, onSelect: toggleStreamDebug }"));
  const overlay = await readFile(new URL("frontend/app/room-client/stream-debug-overlay.tsx", root), "utf8");
  assert.match(overlay, /window\.setInterval\(tick, STREAM_DEBUG_POLL_MS\)/);
  assert.match(overlay, /let active = true;/);
  assert.match(overlay, /return \(\) => \{ active = false; window\.clearInterval\(interval\); \};/);
});

// 60 fps pedidos e 30 entregues pela captura: o painel precisa mostrar que o
// teto está na captura (tela/navegador), não no encoder do WebRTC.
test("quem transmite: fps entregue pela captura e o teto pedido", () => {
  const withSource = (timestamp, bytesSent, framesEncoded) => [...outbound(timestamp, bytesSent, framesEncoded), { id: "MS", type: "media-source", kind: "video", framesPerSecond: 30 }];
  const view = computeStreamRates(readVideoStats(withSource(0, 0, 0)), readVideoStats(withSource(1000, 1000, 30)));
  assert.equal(view.captureFps, 30);
  const rows = Object.fromEntries(formatStreamStats(view, 60).map((row) => [row.label, row.value]));
  assert.equal(rows["Captura"], "30");
  assert.equal(rows["Pedido"], "60 fps");
});

test("encoder: mostra se a transmissão é codificada na CPU (software) ou na placa de vídeo", async () => {
  const { readVideoStats, formatEncoder } = await import("../frontend/app/room-client/stream-stats.ts");
  const snapshot = readVideoStats([
    { id: "O", type: "outbound-rtp", kind: "video", timestamp: 1, bytesSent: 1, framesEncoded: 1, encoderImplementation: "OpenH264", powerEfficientEncoder: false },
  ]);
  assert.equal(snapshot.encoderImplementation, "OpenH264");
  assert.equal(formatEncoder(snapshot.encoderImplementation, snapshot.powerEfficientEncoder), "OpenH264 · software");
  assert.equal(formatEncoder("MediaFoundationVideoEncodeAccelerator", true), "MediaFoundationVideoEncodeAccelerator · hardware");
  assert.equal(formatEncoder(null, null), "—");
});

test("simulcast: envio somado das camadas e camada de cima caindo no encoder por software", async () => {
  const { sentKbpsAllLayers, topLayerSoftwareFallback, outboundUsesHardware } = await import("../frontend/app/room-client/stream-stats.ts");
  const first = readVideoStats(outbound(1000, 100_000, 30)), second = readVideoStats(outbound(2000, 350_000, 60));
  assert.equal(second.bytes, 350_000, "bytes continua sendo a camada maior");
  assert.equal(second.sentBytesAllLayers, 350_010, "a soma inclui a camada de baixo e ignora o áudio");
  assert.equal(sentKbpsAllLayers(first, second), 2000);
  assert.equal(sentKbpsAllLayers(second, first), null, "contador que voltou");
  const layers = (topHw, lowHw) => [
    { type: "outbound-rtp", kind: "video", frameWidth: 1920, powerEfficientEncoder: topHw, encoderImplementation: topHw ? "NVENC" : "OpenH264" },
    { type: "outbound-rtp", kind: "video", frameWidth: 960, powerEfficientEncoder: lowHw, encoderImplementation: lowHw ? "NVENC" : "OpenH264" },
  ];
  assert.deepEqual(topLayerSoftwareFallback(layers(false, true)), { top: "OpenH264", others: ["NVENC"] });
  assert.equal(topLayerSoftwareFallback(layers(false, false)), null, "tudo em software desde o início: nada era esperado");
  assert.deepEqual(topLayerSoftwareFallback(layers(false, false), true), { top: "OpenH264", others: ["OpenH264"] }, "havia hardware antes nesta publicação");
  assert.equal(topLayerSoftwareFallback(layers(true, false)), null);
  assert.equal(outboundUsesHardware(layers(false, true)), true);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatStreamLog, readStreamLogCounters, streamLogEntry } from "../frontend/app/room-client/stream-log.ts";

const root = new URL("../", import.meta.url);

const inbound = (timestamp, extra = {}) => [
  { id: "IT", type: "inbound-rtp", kind: "video", timestamp, codecId: "C", frameWidth: 1440, frameHeight: 900, bytesReceived: 0, framesReceived: 0, framesDecoded: 0, framesDropped: 0, freezeCount: 0, totalFreezesDuration: 0, keyFramesDecoded: 0, pliCount: 0, nackCount: 0, packetsLost: 0, jitter: 0.02, jitterBufferDelay: 0, jitterBufferEmittedCount: 0, totalDecodeTime: 0, ...extra },
  { id: "C", type: "codec", mimeType: "video/H264" },
];

test("log de quem assiste: recebidos x decodificados, congelamento, buffer, decodificação e decifragem por segundo", () => {
  const first = readStreamLogCounters(inbound(1000));
  const second = readStreamLogCounters(inbound(2000, { bytesReceived: 1_250_000, framesReceived: 33, framesDecoded: 24, freezeCount: 2, totalFreezesDuration: 0.4, pliCount: 1, jitterBufferDelay: 24, jitterBufferEmittedCount: 24, totalDecodeTime: 0.12 }));
  const entry = streamLogEntry(first, second, { videoFrames: 57, videoMs: 114, videoMaxMs: 9.5, videoGapMaxMs: 380 }, { videoFrames: 33, videoMs: 66 }, Date.UTC(2026, 10, 10, 15, 40, 1));
  assert.equal(entry.at, "15:40:01");
  assert.equal(entry.dir, "in");
  assert.equal(entry.kbps, 10000);
  assert.equal(entry.rx, 33, "quadros que chegaram");
  assert.equal(entry.dec, 24, "quadros decodificados: a diferença é perda entre a chegada e a tela");
  assert.equal(entry.freeze, 2);
  assert.equal(entry.freezeMs, 400);
  assert.equal(entry.bufferMs, 1000, "24 s de buffer em 24 quadros = 1 s por quadro");
  assert.equal(entry.decMs, 5, "0,12 s em 24 quadros");
  assert.equal(entry.e2eeMs, 2, "48 ms de decifragem em 24 quadros");
  assert.equal(entry.e2eeMaxMs, 9.5);
  assert.equal(entry.gapMaxMs, 380, "maior intervalo entre quadros que chegaram à decifragem");
  assert.equal(entry.problem, true);
});

test("log de quem transmite: captura, encoder, envio, quadros enormes e limitação por camada", () => {
  const outbound = (timestamp, frames, sourceFrames, extra = {}) => [
    { id: "F", type: "outbound-rtp", kind: "video", rid: "f", timestamp, frameWidth: 1440, frameHeight: 900, framesPerSecond: 33, bytesSent: frames * 30_000, framesEncoded: frames, framesSent: frames, keyFramesEncoded: 0, hugeFramesSent: 0, pliCount: 0, firCount: 0, nackCount: 0, retransmittedPacketsSent: 0, packetsSent: frames * 25, totalPacketSendDelay: frames * 25 * 0.002, totalEncodeTime: frames * 0.004, qualityLimitationReason: "none", encoderImplementation: "SimulcastEncoderAdapter (MediaFoundationVideoEncodeAccelerator)", powerEfficientEncoder: true, ...extra },
    { id: "H", type: "outbound-rtp", kind: "video", rid: "h", timestamp, frameWidth: 720, frameHeight: 450, framesPerSecond: 33, bytesSent: 10 },
    { id: "S", type: "media-source", kind: "video", frames: sourceFrames },
  ];
  const first = readStreamLogCounters(outbound(0, 0, 0));
  assert.equal(first.hardware, true);
  assert.equal(first.layers, "f 1440x900@33 h 720x450@33");
  const entry = streamLogEntry(first, readStreamLogCounters(outbound(1000, 33, 60, { hugeFramesSent: 1 })));
  assert.equal(entry.dir, "out");
  assert.equal(entry.cap, 60, "a captura entregou 60");
  assert.equal(entry.enc, 33, "o encoder só codificou 33");
  assert.equal(entry.encMs, 4);
  assert.equal(entry.sendDelayMs, 2);
  assert.equal(entry.huge, 1);
  assert.equal(entry.problem, true, "quadro enorme é rajada na rede");
});

test("log: sem leitura anterior, direção trocada ou contador que voltou não inventa linha", () => {
  const counters = readStreamLogCounters(inbound(1000, { bytesReceived: 500, framesReceived: 5 }));
  assert.equal(streamLogEntry(null, counters), null);
  assert.equal(streamLogEntry(readStreamLogCounters(inbound(500, { bytesReceived: 9000, framesReceived: 50 })), counters), null);
  assert.equal(readStreamLogCounters([{ id: "A", type: "inbound-rtp", kind: "audio" }]), null);
  const quiet = streamLogEntry(readStreamLogCounters(inbound(0)), readStreamLogCounters(inbound(1000, { bytesReceived: 100, framesReceived: 30, framesDecoded: 30 })));
  assert.equal(quiet.problem, false);
  assert.equal(quiet.e2eeMs, null);
});

test("log copiado: cabeçalho com navegador e encoder, uma linha JSON por segundo", () => {
  const entries = [{ at: "15:00:00", dir: "in", problem: false }, { at: "15:00:01", dir: "in", problem: true }];
  const lines = formatStreamLog(entries, { userAgent: "UA", codec: "H264", implementation: null, hardware: null, requestedFps: 60 }).split("\n");
  assert.equal(lines.length, 3);
  const header = JSON.parse(lines[0]);
  assert.equal(header.log, "dispeak-transmissao");
  assert.equal(header.problemSeconds, 1);
  assert.equal(header.requestedFps, 60);
  assert.deepEqual(JSON.parse(lines[2]), entries[1]);
});

test("o worker de E2EE mede o tempo por quadro de vídeo e o maior intervalo entre quadros, e o painel copia o log", async () => {
  const e2ee = await readFile(new URL("frontend/app/room-client/e2ee.ts", root), "utf8");
  assert.match(e2ee, /videoFrames: 0, videoMs: 0, videoMaxMs: 0, videoGapMaxMs: 0/);
  assert.match(e2ee, /const started = frameStarted\(state\);\s*const result = await decryptBytes/);
  assert.match(e2ee, /const started = frameStarted\(state\);\s*const out = await encryptBytes/);
  const overlay = await readFile(new URL("frontend/app/room-client/stream-debug-overlay.tsx", root), "utf8");
  assert.match(overlay, /if \(entry\.problem\) console\.debug\("Concord: transmissão"/);
  assert.match(overlay, /Copiar log/);
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /getE2eeStats=\{\(\) => sfuSessionRef\.current\?\.e2eeStats \?\? null\}/);
});

// Congelamento de 2–4 s com bytes chegando, sem perda e sem quadro completo (2026-11-10): o log passa a contar os
// quadros que a decifragem descartou (sem chave, inválido, em claro) para separar troca de chave de troca de camada.
test("log: quadros descartados pela decifragem por motivo, e segundo com descarte vira problema", () => {
  const first = readStreamLogCounters(inbound(0));
  const second = readStreamLogCounters(inbound(1000, { bytesReceived: 1_000_000, framesReceived: 0, framesDecoded: 0 }));
  const before = { encrypted: 0, decrypted: 100, passedPlain: 0, droppedNoKey: 2, droppedInvalid: 0, droppedPlain: 0, videoFrames: 100, videoMs: 50 };
  const after = { ...before, decrypted: 100, droppedNoKey: 26, droppedInvalid: 1, videoFrames: 125, videoMs: 62.5 };
  const entry = streamLogEntry(first, second, after, before);
  assert.equal(entry.e2eeNoKey, 24);
  assert.equal(entry.e2eeInvalid, 1);
  assert.equal(entry.e2eePlain, 0);
  assert.equal(entry.problem, true);
  const room = readFileSync(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /console\.warn\("Concord: trocando a chave de cifragem \(alguém saiu\)"/);
  assert.match(room, /console\.warn\("Concord: faltou a chave de cifragem de"/);
});

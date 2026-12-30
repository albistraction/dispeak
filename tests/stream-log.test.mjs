import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatStreamLog, readSharedAudio, readStreamLogCounters, sharedAudioFields, stepStreamLog, streamLogEntry, streamLogReaderIdle } from "../frontend/app/room-client/stream-log.ts";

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
  assert.match(overlay, /if \(entry\.problem \|\| entry\.aProblem === true\) console\.debug\("Concord: transmissão"/);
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
  assert.match(room, /console\.warn\(`Concord: trocando a chave de cifragem \(saiu: \$\{whoLeft\}\)`/);
  // regressão: uma sessão antiga (F5, aba velha, app reiniciado) encerrada pelo servidor não toca "saiu"
  assert.match(room, /if \(personLeft\) playUiSound\("user-leave"\);/);
  assert.doesNotMatch(room, /\n\s*playUiSound\("user-leave"\);/);
  assert.match(room, /console\.warn\("Concord: faltou a chave de cifragem de"/);
});

// Alternância de resolução para quem assiste (2026-11-11): o log separa o encoder de quem transmite (a "f" muda de
// resolução, fResChg > 0, todos trocam juntos) do SFU escolhendo a camada (a "f" fica parada e só quem assiste muda de res).
test("log de quem transmite: campos por camada (taxa, alvo, limitação, trocas de resolução, encoder, camada parada), upload estimado e teto", () => {
  const report = (timestamp, f, h) => [
    { id: "F", type: "outbound-rtp", kind: "video", rid: "f", timestamp, frameWidth: 1920, frameHeight: 1032, framesPerSecond: 60, active: true, bytesSent: f.bytes, framesEncoded: f.frames, framesSent: f.frames, targetBitrate: 7_600_000, qualityLimitationReason: "none", qualityLimitationResolutionChanges: f.resChanges, encoderImplementation: "SimulcastEncoderAdapter (NVENC, NVENC)", powerEfficientEncoder: true, packetsSent: f.frames * 10, totalPacketSendDelay: 0 },
    { id: "H", type: "outbound-rtp", kind: "video", rid: "h", timestamp, frameWidth: 960, frameHeight: 516, framesPerSecond: 60, active: true, bytesSent: h.bytes, framesEncoded: h.frames, framesSent: h.frames, targetBitrate: 1_900_000, qualityLimitationReason: "none", qualityLimitationResolutionChanges: 0, encoderImplementation: "SimulcastEncoderAdapter (NVENC, NVENC)", powerEfficientEncoder: true },
    { id: "T", type: "transport", selectedCandidatePairId: "P" },
    { id: "P", type: "candidate-pair", state: "succeeded", nominated: true, availableOutgoingBitrate: 12_345_000 },
  ];
  const first = readStreamLogCounters(report(0, { bytes: 0, frames: 0, resChanges: 2 }, { bytes: 0, frames: 0 }), 6000);
  assert.equal(first.layerStats.length, 2);
  assert.equal(first.availableKbps, 12345);
  assert.equal(first.ceilingKbps, 6000);
  const entry = streamLogEntry(first, readStreamLogCounters(report(1000, { bytes: 950_000, frames: 60, resChanges: 3 }, { bytes: 237_500, frames: 60 }), 6000));
  assert.equal(entry.kbps, 7600, "a linha geral continua sendo a camada maior");
  assert.equal(entry.availKbps, 12345);
  assert.equal(entry.ceilKbps, 6000);
  assert.equal(entry.fRes, "1920x1032");
  assert.equal(entry.fKbps, 7600);
  assert.equal(entry.fTgtKbps, 7600);
  assert.equal(entry.fEnc, 60);
  assert.equal(entry.fLim, "none");
  assert.equal(entry.fResChg, 1, "o encoder trocou a resolução da f neste segundo");
  assert.equal(entry.fActive, true);
  assert.equal(entry.fHw, true);
  assert.equal(entry.fImpl, "SimulcastEncoderAdapter (NVENC, NVENC)");
  assert.equal(entry.hRes, "960x516");
  assert.equal(entry.hKbps, 1900);
  assert.equal(entry.hTgtKbps, 1900);
  assert.equal(entry.hResChg, 0);
  assert.equal(entry.problem, true, "troca de resolução pelo encoder é problema");

  // a "f" parou de codificar enquanto a "h" segue: camada parada aparece como 0 e o segundo vira problema
  const stalled = streamLogEntry(
    readStreamLogCounters(report(1000, { bytes: 950_000, frames: 60, resChanges: 3 }, { bytes: 237_500, frames: 60 })),
    readStreamLogCounters(report(2000, { bytes: 950_000, frames: 60, resChanges: 3 }, { bytes: 475_000, frames: 120 })));
  assert.equal(stalled.fEnc, 0);
  assert.equal(stalled.fKbps, 0);
  assert.equal(stalled.hEnc, 60);
  assert.equal(stalled.ceilKbps, null, "sem teto informado = livre");
  assert.equal(stalled.problem, true);
});

test("log de quem assiste: troca de resolução, rid quando exposto e banda de entrada estimada", () => {
  const pair = [{ id: "T", type: "transport", selectedCandidatePairId: "P" }, { id: "P", type: "candidate-pair", state: "succeeded", nominated: true, availableIncomingBitrate: 4_000_000 }];
  const first = readStreamLogCounters([...inbound(0), ...pair]);
  const same = streamLogEntry(first, readStreamLogCounters([...inbound(1000, { bytesReceived: 1000, framesReceived: 30, framesDecoded: 30 }), ...pair]));
  assert.equal(same.resChg, false);
  assert.equal(same.rid, null, "o Chromium não expõe o rid atrás do SFU");
  assert.equal(same.availInKbps, 4000);
  const switched = streamLogEntry(first, readStreamLogCounters([...inbound(1000, { frameWidth: 960, frameHeight: 516, bytesReceived: 1000, framesReceived: 30, framesDecoded: 30, keyFramesDecoded: 1, rid: "h" }), ...pair]));
  assert.equal(switched.res, "960x516");
  assert.equal(switched.resChg, true);
  assert.equal(switched.key, 1, "a troca de camada chega com quadro-chave");
  assert.equal(switched.rid, "h");
});

// 2026-11-11 ("não sai som"): o log da tela assistida diz em que ponto o som cala.
test("áudio da tela no log: aponta o <audio> pausado, a faixa velha e o pacote que não chega", async () => {
  const { screenAudioFields } = await import("../frontend/app/room-client/stream-log.ts");
  const base = { tracks: 1, tracksMuted: 0, element: "playing", elementMuted: false, elementVolume: 1, stale: false, audible: true, streamVolume: 1, blocked: false, sinkId: "", inbound: { bytes: 1000, packets: 10, packetsLost: 0, audioLevel: 0.2, samples: 48_000, concealed: 0 } };
  const next = { ...base, inbound: { ...base.inbound, bytes: 9000, packets: 60, samples: 96_000 } };
  const ok = screenAudioFields(base, next, 1000);
  assert.equal(ok.aProblem, false);
  assert.equal(ok.aKbps, 64);
  assert.equal(ok.aSink, "padrão");
  assert.equal(screenAudioFields(base, { ...next, element: "paused" }, 1000).aProblem, true);
  assert.equal(screenAudioFields(base, { ...next, stale: true }, 1000).aProblem, true);
  assert.equal(screenAudioFields(base, { ...base }, 1000).aProblem, true, "nenhum byte de áudio chegou no segundo");
  assert.equal(screenAudioFields(base, { ...next, streamVolume: 0, elementMuted: true }, 1000).aProblem, false, "mudo de propósito não é problema");
  assert.deepEqual(screenAudioFields(null, null, 1000), { aud: "sem-tela" });
});

// 2026-12-30 ("o áudio pipoca depois de alguns minutos"): o log de quem transmite diz em que ponto o som falha.
test("áudio da minha tela no log: separa falha do Windows, da fila e da rede", () => {
  const report = (timestamp, seconds) => [
    { type: "outbound-rtp", kind: "audio", timestamp, bytesSent: seconds * 16_000, packetsSent: seconds * 50 },
    { type: "media-source", kind: "audio", audioLevel: 0.25, totalSamplesDuration: seconds },
    { type: "remote-inbound-rtp", kind: "audio", fractionLost: 0.02 },
  ];
  const native = { captured: 48_000, gaps: 0, gapFrames: 0, skippedFrames: 0, queueFrames: 2880, correctionPpm: -40, latePolls: 0, windowsGlitches: 3 };
  const first = readSharedAudio(report(1000, 1), false, native);
  const ok = sharedAudioFields(first, readSharedAudio(report(2000, 2), false, { ...native, captured: 96_000 }));
  assert.deepEqual(ok, { aKbps: 128, aPkts: 50, aSrcMs: 1000, aLevel: 0.25, aLossPct: 2, aTrackMuted: false, aNative: true, aProblem: false, aCapMs: 1000, aQueueMs: 60, aRatePpm: -40, aGaps: 0, aGapMs: 0, aSkipMs: 0, aLate: 0, aWinGlitch: 0 });
  const windows = sharedAudioFields(first, readSharedAudio(report(2000, 2), false, { ...native, windowsGlitches: 5 }));
  assert.equal(windows.aWinGlitch, 2);
  assert.equal(windows.aProblem, true);
  const queue = sharedAudioFields(first, readSharedAudio(report(2000, 2), false, { ...native, gaps: 1, gapFrames: 4800, latePolls: 1 }));
  assert.deepEqual([queue.aGaps, queue.aGapMs, queue.aLate, queue.aProblem], [1, 100, 1, true]);
  const browser = sharedAudioFields(readSharedAudio(report(1000, 1), false, null), readSharedAudio(report(2000, 1.9), false, null));
  assert.equal(browser.aNative, false);
  assert.equal(browser.aSrcMs, 900, "a captura do navegador entregou menos som do que o segundo tem");
  assert.equal(readSharedAudio([], false, null), null);
  assert.deepEqual(sharedAudioFields(null, null), { aud: "sem-som" });
});

test("log de quem transmite: os campos do som entram na linha, sem mexer no `problem` que dispara o relatório", () => {
  const video = (timestamp, frames) => readStreamLogCounters([{ id: "F", type: "outbound-rtp", kind: "video", timestamp, frameWidth: 10, frameHeight: 10, bytesSent: frames, framesEncoded: frames, framesSent: frames }]);
  const native = { captured: 0, gaps: 0, gapFrames: 0, skippedFrames: 0, queueFrames: 0, correctionPpm: 0, latePolls: 0, windowsGlitches: null };
  const shared = (timestamp, gaps) => ({ timestamp, bytes: 0, packets: 0, sourceSeconds: null, level: null, remoteLoss: null, trackMuted: false, native: { ...native, gaps } });
  const { reader } = stepStreamLog(streamLogReaderIdle(), video(0, 0), null, undefined, 0, shared(0, 0));
  const { entry } = stepStreamLog(reader, video(1000, 30), null, undefined, 0, shared(1000, 1));
  assert.equal(entry.aProblem, true);
  assert.equal(entry.problem, false);
  assert.equal(entry.aWinGlitch, null, "app antigo não informa");
});

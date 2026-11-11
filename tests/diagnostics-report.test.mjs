import assert from "node:assert/strict";
import test from "node:test";
import { buildDiagnosticsReport, diagnoseConnections, summarizeConnection } from "../frontend/app/room-client/diagnostics-report.ts";

// getStats() de um par relayado por TLS, enviando vídeo limitado pela CPU e recebendo áudio com perda.
const relayedPeer = [
  { type: "transport", id: "T", iceState: "connected", dtlsState: "connected", selectedCandidatePairId: "P" },
  { type: "candidate-pair", id: "P", localCandidateId: "L", remoteCandidateId: "R", state: "succeeded", nominated: true, currentRoundTripTime: 0.42, availableOutgoingBitrate: 2_500_000, availableIncomingBitrate: 6_000_000 },
  { type: "local-candidate", id: "L", candidateType: "relay", protocol: "udp", relayProtocol: "tls", address: "203.0.113.7", port: 50000 },
  { type: "remote-candidate", id: "R", candidateType: "srflx", protocol: "udp", address: "198.51.100.9", port: 40000 },
  { type: "codec", id: "C1", mimeType: "video/H264" },
  { type: "codec", id: "C2", mimeType: "audio/opus" },
  { type: "outbound-rtp", id: "O1", kind: "video", rid: "f", codecId: "C1", frameWidth: 1920, frameHeight: 1080, framesPerSecond: 29.7, targetBitrate: 7_800_000, qualityLimitationReason: "cpu", encoderImplementation: "OpenH264", powerEfficientEncoder: false, qualityLimitationResolutionChanges: 3, active: true, nackCount: 4, pliCount: 1, firCount: 0, retransmittedPacketsSent: 12 },
  { type: "outbound-rtp", id: "O2", kind: "video", rid: "h", codecId: "C1", frameWidth: 960, frameHeight: 540, active: false },
  { type: "remote-inbound-rtp", id: "RI1", localId: "O1", fractionLost: 0.06, jitter: 0.012 },
  { type: "inbound-rtp", id: "I1", kind: "audio", codecId: "C2", packetsReceived: 940, packetsLost: 60, jitter: 0.031, jitterBufferDelay: 48, jitterBufferEmittedCount: 960, concealedSamples: 4800, totalSamplesReceived: 48000 },
];

test("resume uma conexão: rota e protocolo do relay, encoder, perda, jitter e áudio reconstruído", () => {
  const summary = summarizeConnection(relayedPeer);
  assert.deepEqual(summary.transport, { iceState: "connected", dtlsState: "connected", localCandidate: "relay", remoteCandidate: "srflx", protocol: "udp", relayProtocol: "tls", rttMs: 420, availableOutgoingKbps: 2500, availableIncomingKbps: 6000 });
  assert.equal(summary.outbound[0].resolutionChanges, 3, "trocas de resolução do próprio encoder");
  assert.equal(summary.outbound[0].active, true);
  assert.equal(summary.outbound[1].active, false, "camada h desligada");
  assert.equal(summary.inbound[0].rid, null);
  assert.equal(summary.outbound[0].codec, "video/H264");
  assert.equal(summary.outbound[0].rid, "f");
  assert.equal(summary.outbound[0].targetKbps, 7800);
  assert.equal(summary.outbound[0].remoteLossPercent, 6);
  assert.equal(summary.inbound[0].lossPercent, 6);
  assert.equal(summary.inbound[0].jitterBufferMs, 50);
  assert.equal(summary.inbound[0].concealedPercent, 10);
});

test("nunca carrega endereço IP nem porta dos candidatos", () => {
  const report = buildDiagnosticsReport({ generatedAt: "2026-11-09T00:00:00.000Z", userAgent: "teste", callStatus: "voz ready", signaling: "ready", voiceSuppression: "nativo do navegador", local: { screen: null, camera: null }, peers: [{ connectionState: "connected", iceConnectionState: "connected", stats: relayedPeer }], sfu: null });
  const text = JSON.stringify(report);
  assert.doesNotMatch(text, /203\.0\.113\.7|198\.51\.100\.9|50000|40000/);
  assert.equal(report.peers[0].label, "participante 1");
});

test("as leituras automáticas apontam o lado do gargalo", () => {
  const findings = diagnoseConnections([summarizeConnection(relayedPeer)], null);
  assert.ok(findings.some((item) => item.startsWith("Rede: só o relay TURN por TLS")));
  assert.ok(findings.some((item) => item.startsWith("Rede: ping de 420 ms")));
  assert.ok(findings.some((item) => item.startsWith("Transmissor: o encoder (OpenH264) está limitado pela CPU")));
  assert.ok(findings.some((item) => item.startsWith("Transmissor: vídeo codificado por software")));
  assert.ok(findings.includes("Transmissor: a camada h está desligada no envio."));
  assert.ok(findings.includes("Transmissor: o encoder trocou a resolução da camada f 3 vez(es) para se adaptar."));
  assert.ok(findings.some((item) => item.includes("6 % de perda no áudio")));
  assert.ok(findings.some((item) => item.includes("10 % do áudio recebido foi reconstruído")));
});

test("receptor descartando quadros e criptografia sem chave aparecem; conexão saudável não gera leitura", () => {
  const receiving = summarizeConnection([{ type: "inbound-rtp", id: "I", kind: "video", packetsReceived: 1000, packetsLost: 0, framesDecoded: 900, framesDropped: 120, powerEfficientDecoder: false }]);
  const findings = diagnoseConnections([], { ...receiving, e2eeStats: { encrypted: 0, decrypted: 10, passedPlain: 0, droppedNoKey: 5, droppedInvalid: 0, droppedPlain: 0 } });
  assert.ok(findings.some((item) => item.startsWith("Receptor: 13 % dos quadros descartados (decodificação por software)")));
  assert.ok(findings.some((item) => item.startsWith("Criptografia: 5 quadro(s) descartado(s) por chave")));
  const healthy = summarizeConnection([{ type: "inbound-rtp", id: "I", kind: "audio", packetsReceived: 1000, packetsLost: 1, jitter: 0.004 }]);
  assert.deepEqual(diagnoseConnections([healthy], null), []);
});

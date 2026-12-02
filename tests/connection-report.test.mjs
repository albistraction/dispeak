import assert from "node:assert/strict";
import test from "node:test";
import {
  CONNECTION_LOG_LIMIT,
  CONNECTION_REPORT_MIN_SECONDS,
  appendConnectionLog,
  connectionEpisodeReportable,
  connectionEpisodeSummary,
  connectionLogEntry,
  connectionReportStreamId,
  formatConnectionLog,
  startConnectionEpisode,
} from "../frontend/app/room-client/connection-report.ts";
import { qualityReportBody } from "../frontend/app/room-client/quality-report.ts";

// Relatório de conexão presa (ADR 0006, extensão de 2026-12-02).

function probe(overrides = {}) {
  return {
    now: 0, phase: "fetching-ticket", signaling: "recovering", attempt: 1, ws: null, closeCode: 1006, closeReason: null,
    ticketStatus: null, resume: null, queueTimeouts: 0, hardReset: false, presenceConfirmed: false,
    peers: { connected: 2, disconnected: 1 }, visible: true, online: true, ...overrides,
  };
}

test("episódio curto não reporta; ≥ 45 s ou com reinício do zero reporta; desligado ou já enviado nunca", () => {
  const base = { startedAt: 0, hardReset: false, enabled: true, alreadyReported: false };
  assert.equal(connectionEpisodeReportable({ ...base, endedAt: 3_000 }), false);
  assert.equal(connectionEpisodeReportable({ ...base, endedAt: CONNECTION_REPORT_MIN_SECONDS * 1000 - 1 }), false);
  assert.equal(connectionEpisodeReportable({ ...base, endedAt: CONNECTION_REPORT_MIN_SECONDS * 1000 }), true);
  assert.equal(connectionEpisodeReportable({ ...base, endedAt: 5_000, hardReset: true }), true);
  assert.equal(connectionEpisodeReportable({ ...base, endedAt: 120_000, enabled: false }), false, "opt-out desligado não envia");
  assert.equal(connectionEpisodeReportable({ ...base, endedAt: 120_000, alreadyReported: true }), false);
});

test("nenhuma linha carrega IP, candidato ICE, SDP, URL ou token", () => {
  const episode = startConnectionEpisode(0, "abc123", "sala-1");
  const nasty = "falhou wss://api.exemplo.com/ws/calls/x?ticket=0123456789abcdef0123456789abcdef de 192.168.0.10:3478 candidate:1 1 udp 2122 10.0.0.2 54321 typ host a=fingerprint:sha-256 AA:BB v=0 o=- 46117 2 IN IP4 127.0.0.1 [2001:db8::1]:443";
  const entry = connectionLogEntry(episode, probe({ now: 12_000, closeReason: nasty, peers: { connected: 1, "candidate:evil": 3 } }));
  const line = JSON.stringify(entry);
  for (const forbidden of [/\b\d{1,3}(?:\.\d{1,3}){3}\b/, /2001:db8/i, /wss?:\/\//, /ticket=/, /candidate/i, /fingerprint/i, /IN IP4/, /0123456789abcdef0123/]) assert.doesNotMatch(line, forbidden, String(forbidden));
  assert.equal(entry.dir, "conn");
  assert.equal(entry.t, 12);
  assert.equal(entry.peers, "connected:1", "só estados conhecidos de RTCPeerConnection");
  const text = formatConnectionLog([entry], { userAgent: "Mozilla/5.0 teste" });
  assert.doesNotMatch(text, /\b\d{1,3}(?:\.\d{1,3}){3}\b|wss?:\/\/|candidate/i);
  assert.match(text.split("\n")[0], /"log":"dispeak-conexao"/);
});

test("linha repetida sem mudança só entra depois do intervalo; o teto de linhas é respeitado", () => {
  const episode = startConnectionEpisode(0, "k", "sala");
  assert.equal(appendConnectionLog(episode, connectionLogEntry(episode, probe({ now: 1_000 })), 1_000), true);
  assert.equal(appendConnectionLog(episode, connectionLogEntry(episode, probe({ now: 2_000 })), 2_000), false, "igual e cedo");
  assert.equal(appendConnectionLog(episode, connectionLogEntry(episode, probe({ now: 2_500, phase: "opening-socket" })), 2_500), true, "mudou de fase");
  assert.equal(appendConnectionLog(episode, connectionLogEntry(episode, probe({ now: 8_000, phase: "opening-socket" })), 8_000), true, "passou o intervalo");
  for (let i = 0; i < CONNECTION_LOG_LIMIT + 50; i++) appendConnectionLog(episode, connectionLogEntry(episode, probe({ now: 10_000 + i, attempt: i })), 10_000 + i);
  assert.equal(episode.log.length, CONNECTION_LOG_LIMIT);
});

test("reinício do zero marca o episódio; o resumo diz o que aconteceu em pt-BR", () => {
  const episode = startConnectionEpisode(0, "k", "sala");
  appendConnectionLog(episode, connectionLogEntry(episode, probe({ now: 1_000, closeCode: 4900, ticketStatus: 409, resume: "expired" })), 1_000);
  appendConnectionLog(episode, connectionLogEntry(episode, probe({ now: 95_000, attempt: 7, hardReset: true, visible: false, queueTimeouts: 2 })), 95_000);
  assert.equal(episode.hardReset, true);
  const summary = connectionEpisodeSummary(episode, 100_000);
  assert.match(summary, /100 s sem conexão confirmada/);
  assert.match(summary, /7 tentativa/);
  assert.match(summary, /4900/);
  assert.match(summary, /409/);
  assert.match(summary, /refez a conexão do zero/);
  assert.match(summary, /segundo plano/);
  assert.ok(summary.length <= 1000);
});

test("corpo do POST: kind connection, papel sender, a própria pessoa, streamId conexao-<chave> e log abaixo de 512 KB", () => {
  const episode = startConnectionEpisode(0, "chave-123", "sala");
  for (let i = 0; i < CONNECTION_LOG_LIMIT; i++) appendConnectionLog(episode, connectionLogEntry(episode, probe({ now: i * 6_000, attempt: i })), i * 6_000);
  const body = qualityReportBody({
    reportId: "11111111-2222-3333-4444-555555555555", role: "sender", broadcasterUserId: "eu", streamId: connectionReportStreamId(episode.key), kind: "connection",
    summary: connectionEpisodeSummary(episode, 9_000_000), entries: episode.log, format: (lines) => formatConnectionLog(lines, { userAgent: "teste" }),
  });
  assert.equal(body.kind, "connection");
  assert.equal(body.role, "sender");
  assert.equal(body.streamId, "conexao-chave-123");
  assert.match(body.reportId, /^[A-Za-z0-9-]{8,64}$/);
  assert.ok(Buffer.byteLength(body.log, "utf8") < 512 * 1024);
});

test("motivo do fechamento: só texto curto de letras passa", async () => {
  const { safeCloseReason } = await import("../frontend/app/room-client/connection-report.ts");
  assert.equal(safeCloseReason("Retomada expirada"), "Retomada expirada");
  assert.equal(safeCloseReason("signal_ready não chegou"), "signal_ready não chegou");
  assert.equal(safeCloseReason("erro 10.0.0.1"), null);
  assert.equal(safeCloseReason("https://x"), null);
  assert.equal(safeCloseReason(""), null);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { LIVE_WATCH_IDLE, liveWatchEnded, liveWatchTimedOut, startLiveWatch } from "../frontend/app/room-client/live-watch.ts";
import { parseQualityReportRequest, qualityReportBody } from "../frontend/app/room-client/quality-report.ts";
import { formatStreamLog } from "../frontend/app/room-client/stream-log.ts";
import {
  WATCH_ERROR_MAX_CHARS, WATCH_LOG_LIMIT, appendWatchLog, sanitizeDiagnosticError, selectedPairType, senderWatchEntry, senderWatchSummary,
  watchFailureReportable, watchFailureSummary, watchLogEntry, watchReportStreamId,
} from "../frontend/app/room-client/watch-report.ts";

const root = new URL("../", import.meta.url);

// "Clicou em Assistir e nunca abriu" (ADR 0006, extensão de 2026-11-12): gatilho, linhas de diagnóstico e o que NÃO pode sair.
const failedAfterTwoAttempts = (kind = "screen", userId = "ana") => {
  const first = liveWatchTimedOut(startLiveWatch({ userId, kind }, 0), 12_000).next;
  return liveWatchTimedOut(first, 24_000).next;
};
const reportable = (state, overrides = {}) => watchFailureReportable(state, { enabled: true, localUserId: "eu", alreadyReported: false, ...overrides });

test("gatilho: só a tela de outra pessoa que falhou sem ser \"a transmissão acabou\"", () => {
  const failed = failedAfterTwoAttempts();
  assert.equal(failed.phase, "failed");
  assert.equal(reportable(failed), true);
  assert.equal(reportable(liveWatchEnded(startLiveWatch({ userId: "ana", kind: "screen" }, 0))), false, "acabou não é falha de conexão");
  assert.equal(reportable(failedAfterTwoAttempts("camera")), false, "webcam fica de fora");
  assert.equal(reportable(failedAfterTwoAttempts("sync")), false, "sessão sincronizada fica de fora");
  assert.equal(reportable(failedAfterTwoAttempts("screen", "eu")), false, "a minha própria tela não");
  assert.equal(reportable(startLiveWatch({ userId: "ana", kind: "screen" }, 0)), false, "ainda conectando");
  assert.equal(reportable(LIVE_WATCH_IDLE), false);
});

test("gatilho: relatório desligado ou já enviado para esta transmissão não dispara", () => {
  const failed = failedAfterTwoAttempts();
  assert.equal(reportable(failed, { enabled: false }), false);
  assert.equal(reportable(failed, { alreadyReported: true }), false);
});

test("chave da transmissão: streamId anunciado, senão uma chave estável por página", () => {
  assert.equal(watchReportStreamId("stream-abc", "p1"), "stream-abc");
  assert.equal(watchReportStreamId(null, "0f8e7d6c"), "sem-anuncio-0f8e7d6c");
  assert.equal(watchReportStreamId(undefined, "0f8e7d6c"), watchReportStreamId("", "0f8e7d6c"), "a mesma chave na mesma página");
  assert.ok(watchReportStreamId("x".repeat(300), "p").length <= 128);
});

const probe = (overrides = {}) => ({
  now: Date.UTC(2026, 10, 12, 21, 0, 7), startedAt: Date.UTC(2026, 10, 12, 21, 0, 0), attempt: 1,
  voiceJoined: true, signalReady: true, wsOpen: true, sessions: 1, sessionsSharing: 1,
  announced: true, transport: "sfu", e2ee: true, sfuTracks: 2,
  pc: "connected", ice: "connected", dc: "open", pair: "relay/host",
  sfuSession: "connected", subscribe: "subscribing", subscribeError: null, subscribeTries: 1, meshFallback: true, receiving: false,
  ...overrides,
});

test("linha de diagnóstico: dir watch, só estados e números, problema enquanto o vídeo não chega", () => {
  const entry = watchLogEntry(probe());
  assert.equal(entry.dir, "watch");
  assert.equal(entry.at, "21:00:07");
  assert.equal(entry.t, 7);
  assert.equal(entry.problem, true);
  assert.equal(watchLogEntry(probe({ receiving: true })).problem, false);
  assert.deepEqual(Object.keys(entry).sort(), ["announced", "at", "attempt", "dc", "dir", "e2ee", "ice", "mesh", "pair", "pc", "problem", "ready", "rx", "sessions", "sfu", "sfuTracks", "sharing", "sub", "subErr", "subTries", "t", "transport", "voice", "ws"]);
  for (const value of Object.values(entry)) assert.ok(value === null || ["string", "number", "boolean"].includes(typeof value));
  const line = formatStreamLog([entry], { userAgent: "teste", codec: null, implementation: null, hardware: null, requestedFps: null }).split("\n");
  assert.equal(line.length, 2, "cabeçalho + uma linha JSON");
  assert.equal(JSON.parse(line[1]).dir, "watch");
});

test("log do Conectando…: guarda só as últimas linhas", () => {
  const log = [];
  for (let index = 0; index < WATCH_LOG_LIMIT + 15; index++) appendWatchLog(log, watchLogEntry(probe({ now: probe().startedAt + index * 1000 })));
  assert.equal(log.length, WATCH_LOG_LIMIT);
  assert.equal(log.at(-1).t, WATCH_LOG_LIMIT + 14);
});

test("par de candidatos: só o tipo, nunca endereço, porta ou protocolo", () => {
  const stats = [
    { id: "T", type: "transport", selectedCandidatePairId: "P" },
    { id: "P", type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R", state: "succeeded" },
    { id: "L", type: "local-candidate", candidateType: "relay", address: "203.0.113.7", port: 3478, protocol: "udp" },
    { id: "R", type: "remote-candidate", candidateType: "host", address: "192.168.0.10", port: 5000 },
  ];
  assert.equal(selectedPairType(stats), "relay/host");
  assert.equal(selectedPairType([{ id: "T", type: "transport" }]), null);
  assert.equal(selectedPairType([{ id: "P", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "L" }, { id: "L", candidateType: "203.0.113.7" }]), "?/?", "valor estranho não passa");
});

test("erro da assinatura: sem URL, IP nem identificador longo, e curto", () => {
  const clean = sanitizeDiagnosticError(new Error("Falha em https://rtc.example.com/v1/apps/abc/sessions/9f8e7d6c5b4a39281706f5e4d3c2b1a0/tracks a partir de 203.0.113.7:3478 e [2001:db8::1:2:3] token eyJhbGciOiJIUzI1NiJ9abcdefghijk"));
  assert.doesNotMatch(clean, /https?:|203\.0\.113|2001:db8|9f8e7d6c5b4a|eyJhbGci/);
  assert.match(clean, /<url>/);
  assert.match(clean, /<ip>/);
  assert.match(clean, /<id>/);
  assert.equal(sanitizeDiagnosticError(new Error("Não foi possível concluir a operação.")), "Não foi possível concluir a operação.");
  assert.equal(sanitizeDiagnosticError(undefined), null);
  assert.ok(sanitizeDiagnosticError("x ".repeat(400)).length <= WATCH_ERROR_MAX_CHARS);
});

test("resumo em pt-BR de quem assiste diz onde o caminho parou", () => {
  const summary = watchFailureSummary([watchLogEntry(probe({ attempt: 2, subscribe: "failed", subscribeError: "Não foi possível concluir a operação." }))]);
  assert.match(summary, /^Quem assiste clicou em Assistir e a transmissão não abriu/);
  assert.match(summary, /tentativa 2/);
  assert.match(summary, /assinatura failed \(Não foi possível concluir a operação\.\)/);
  assert.match(summary, /par relay\/host/);
  assert.match(watchFailureSummary([]), /nenhuma linha/);
});

test("lado de quem transmite: foto curta do estado, mesmo sem tela saindo", () => {
  const snapshot = { now: Date.UTC(2026, 10, 12, 21, 0, 30), sharing: false, announcing: false, announcedStreamMatches: false, sfuPublished: false, sfuSession: null, recovering: false, meshBridge: false, e2ee: false, meshViewers: 0 };
  const entry = senderWatchEntry(snapshot);
  assert.equal(entry.dir, "sender-state");
  assert.equal(entry.problem, true);
  assert.deepEqual(Object.keys(entry).sort(), ["announcing", "at", "dir", "e2ee", "meshBridge", "meshViewers", "problem", "recovering", "sameStream", "sfu", "sfuPublished", "sharing"]);
  assert.match(senderWatchSummary(snapshot, 0), /Transmitindo: não.*sem log de envio da tela/);
  assert.match(senderWatchSummary({ ...snapshot, sharing: true, sfuPublished: true, e2ee: true }, 60), /e2ee: sim; 60 s de log de envio anexados/);
});

test("contrato: kind no corpo e no pedido pelo datachannel (ausente = quality)", () => {
  const body = qualityReportBody({ reportId: "0f8e7d6c-1234", role: "viewer", broadcasterUserId: "u1", streamId: "sem-anuncio-p1", summary: "s", kind: "watch_failed", entries: [watchLogEntry(probe())], format: (lines) => formatStreamLog(lines, { userAgent: "t", codec: null, implementation: null, hardware: null, requestedFps: null }) });
  assert.equal(body.kind, "watch_failed");
  const id = "0f8e7d6c-1234-4abc-9def-001122334455";
  assert.equal(parseQualityReportRequest({ type: "quality_report_request", reportId: id, streamId: "abc" }).kind, "quality");
  assert.equal(parseQualityReportRequest({ type: "quality_report_request", reportId: id, streamId: "abc", kind: "watch_failed" }).kind, "watch_failed");
  assert.equal(parseQualityReportRequest({ type: "quality_report_request", reportId: id, streamId: "abc", kind: "outro" }), null);
});

test("room-client: opt-out, só tela, pedido ao transmissor pelo datachannel e envio pela rota existente", async () => {
  const source = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(source, /if \(!qualityReportsOn \|\| liveWatch\.phase !== "connecting" \|\| liveWatch\.request\.kind !== "screen"\) return;/, "desligado não coleta");
  assert.match(source, /if \(!qualityReportsOn\) watchDiagRef\.current = null;/, "desligar no meio descarta o que já tinha");
  assert.match(source, /watchFailureReportable\(state, \{ enabled: qualityReportsOn,/);
  assert.match(source, /type: "quality_report_request", reportId, streamId, kind: "watch_failed"/);
  assert.match(source, /if \(request\.kind === "watch_failed"\) \{ answerWatchFailedRequest\(request\); return; \}/);
  assert.match(source, /if \(!request \|\| !qualityReportsRef\.current\) return;\s+if \(request\.kind === "watch_failed"\)/, "quem desligou não responde, nem a este pedido");
  const module = await readFile(new URL("frontend/app/room-client/watch-report.ts", root), "utf8");
  assert.doesNotMatch(module, /\.address|ipAddress|\.sdp|localDescription|remoteDescription|\.candidate\b|ticket|token:/, "nada de IP, SDP, candidato ou token");
});

// Regressão (2026-11-13): a parte de quem assiste nunca chegava. O POST saía depois dos envios pelo datachannel, e um
// canal "open" de uma sessão antiga de quem transmite lança no send — a exceção pulava o POST.
test("a parte de quem assiste sai antes do pedido pelo datachannel, e um canal ruim não derruba os outros", async () => {
  const source = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const body = source.slice(source.indexOf("const reportWatchFailure = useEffectEvent"), source.indexOf("const reportWatchFailure = useEffectEvent") + 3000);
  assert.ok(body.indexOf("postQualityPart(") > 0 && body.indexOf("postQualityPart(") < body.indexOf("sendToUserChannels("));
  assert.match(source, /try \{ channel\.send\(message\); sent \+= 1; \}\s*catch \(error\)/);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ROUTE_TYPE_LABELS, classifyRoute, connectionTestAdvice, formatKbps, linkQuality, lossPercentBetween, lowUploadNotice, pingSpreadMessage, readInboundAudio, readOutboundVideoBytes, readSelectedPair, recommendScreenQuality, summarizeUploadTest, sortPeersByQuality, summarizeVoiceRtt, worstRoute } from "../frontend/app/room-client/network-diagnostics.ts";

const root = new URL("../", import.meta.url);

// Relatório do getStats() de um par da malha como o Chromium entrega.
const report = ({ local = "host", remote = "srflx", rtt = 0.045, available = 1_200_000, received = 1000, lost = 0, jitter = 0.004, viaTransport = true } = {}) => [
  ...(viaTransport ? [{ type: "transport", id: "T1", selectedCandidatePairId: "CP1" }] : []),
  { type: "candidate-pair", id: "CP0", state: "failed", nominated: false, localCandidateId: "L0", remoteCandidateId: "R0", currentRoundTripTime: 0.9 },
  { type: "candidate-pair", id: "CP1", state: "succeeded", nominated: true, localCandidateId: "L1", remoteCandidateId: "R1", currentRoundTripTime: rtt, availableOutgoingBitrate: available },
  { type: "local-candidate", id: "L1", candidateType: local, protocol: "udp" },
  { type: "remote-candidate", id: "R1", candidateType: remote, protocol: "udp" },
  { type: "inbound-rtp", id: "IA", kind: "audio", packetsReceived: received, packetsLost: lost, jitter },
];

test("classifica a rota: relay vence, depois NAT, depois direta", () => {
  assert.equal(classifyRoute("host", "host"), "host");
  assert.equal(classifyRoute("host", "srflx"), "srflx");
  assert.equal(classifyRoute("prflx", "host"), "srflx");
  assert.equal(classifyRoute("srflx", "relay"), "relay");
  assert.equal(classifyRoute(undefined, undefined), null);
  assert.equal(worstRoute(["host", null, "srflx"]), "srflx");
  assert.equal(worstRoute(["host", "relay"]), "relay");
  assert.deepEqual(ROUTE_TYPE_LABELS, { host: "Direta", srflx: "Via NAT", relay: "Via relay (TURN)" });
});

test("lê o par selecionado pelo transport (ou o nominado) com RTT, upload estimado e rota", () => {
  assert.deepEqual(readSelectedPair(report({ local: "relay" })), { rttMs: 45, availableOutgoingKbps: 1200, route: "relay", protocol: "UDP" });
  assert.equal(readSelectedPair(report({ viaTransport: false, rtt: 0.469 })).rttMs, 469);
  assert.equal(readSelectedPair([{ type: "inbound-rtp", kind: "audio" }]), null);
});

test("perda de pacotes da voz é a do intervalo, não a da chamada inteira", () => {
  const first = readInboundAudio(report({ received: 1000, lost: 100 }));
  assert.equal(lossPercentBetween(null, first), 9.1);
  const next = readInboundAudio(report({ received: 1500, lost: 100 }));
  assert.equal(lossPercentBetween(first, next), 0);
  // par recriado: contadores voltaram, conta do zero
  assert.equal(lossPercentBetween(first, readInboundAudio(report({ received: 50, lost: 50 }))), 50);
  assert.equal(readInboundAudio(report()).jitterMs, 4);
});

test("qualidade do enlace segue a régua do ícone (250/500 ms, 3/10 %)", () => {
  assert.equal(linkQuality(45, 0), "good");
  assert.equal(linkQuality(300, 0), "fair");
  assert.equal(linkQuality(469, null), "fair");
  assert.equal(linkQuality(600, 0), "poor");
  assert.equal(linkQuality(40, 12), "poor");
});

test("diz se o ping alto é com uma pessoa só ou com todo mundo", () => {
  const ana = { displayName: "Ana", rttMs: 40, lossPercent: 0 };
  const bia = { displayName: "Bia", rttMs: 469, lossPercent: 0 };
  const caio = { displayName: "Caio", rttMs: 520, lossPercent: 0 };
  assert.equal(pingSpreadMessage([ana]), null);
  assert.match(pingSpreadMessage([ana, bia]), /^Ping alto só com Bia: .*dessa pessoa/);
  assert.match(pingSpreadMessage([ana, bia, caio]), /só com Bia e Caio/);
  assert.match(pingSpreadMessage([bia, caio]), /todo mundo: o problema provavelmente é a sua conexão/);
  assert.match(pingSpreadMessage([bia]), /Ping alto com Bia: pode ser a sua conexão/);
  const summary = summarizeVoiceRtt([ana, bia, { displayName: "Dan", rttMs: null, lossPercent: null }]);
  assert.equal(summary.averageMs, 255);
  assert.equal(summary.worst.displayName, "Bia");
  assert.equal(summary.bestMs, 40);
  assert.deepEqual(sortPeersByQuality([ana, caio, bia]).map((peer) => peer.displayName), ["Caio", "Bia", "Ana"]);
});

test("recomendação de qualidade pelo upload (75% fica para a transmissão)", () => {
  assert.equal(recommendScreenQuality(40_000), "1080p a 60 fps");
  assert.equal(recommendScreenQuality(12_000), "1080p a 60 fps");
  assert.equal(recommendScreenQuality(8_000), "1080p a 30 fps");
  assert.equal(recommendScreenQuality(4_000), "720p a 30 fps");
  assert.equal(recommendScreenQuality(2_000), "480p a 30 fps");
  assert.equal(recommendScreenQuality(900), null);
  assert.equal(formatKbps(6200), "6,2 Mbps");
  assert.equal(formatKbps(800), "800 kbps");
  assert.match(lowUploadNotice(4000).description, /cerca de 4 Mbps.*720p a 30 fps/);
  assert.match(lowUploadNotice(800).description, /Pare a transmissão/);
});

test("conselho do teste de conexão em linguagem simples", () => {
  const base = { serverRttMs: 40, sfuRttMs: 20, bloatMs: 10, uploadKbps: 30_000, uploadAtLeast: false, uploadSource: "sfu-test", uploadUnavailableReason: null, route: "srflx" };
  const good = connectionTestAdvice(base);
  assert.equal(good.tone, "good");
  assert.equal(good.headline, "Seu upload aguenta transmitir em 1080p a 60 fps.");
  assert.deepEqual(good.tips, []);
  const relay = connectionTestAdvice({ ...base, route: "relay" });
  assert.equal(relay.tone, "fair");
  assert.match(relay.tips.join(" "), /via relay \(TURN\): o ping vai ser maior/);
  const bloated = connectionTestAdvice({ ...base, uploadKbps: 5000, bloatMs: 320 });
  assert.equal(bloated.tone, "poor");
  assert.match(bloated.headline, /720p a 30 fps/);
  assert.match(bloated.tips.join(" "), /sobe 320 ms quando o upload enche/);
  const low = connectionTestAdvice({ ...base, uploadKbps: 800 });
  assert.equal(low.tone, "poor");
  assert.match(low.headline, /prefira ficar só na voz/);
  const slowServer = connectionTestAdvice({ ...base, serverRttMs: 400 });
  assert.equal(slowServer.tone, "good", "servidor longe não afeta a voz P2P");
  assert.match(slowServer.tips[0], /só atrasa entrar e sair da chamada/);
  const unknown = connectionTestAdvice({ ...base, uploadKbps: null, bloatMs: null, uploadSource: null, uploadUnavailableReason: "Pare a transmissão para medir o upload." });
  assert.equal(unknown.headline, "Não deu para medir o upload agora.");
  assert.match(unknown.tips.at(-1), /Pare a transmissão/);
});

test("ping ao servidor é um eco leve pela sinalização, sem tocar o backplane e sem persistir nada", async () => {
  const backend = await readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8");
  const client = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(backend, /TryReadPing\(rawMessage, out var pingId\)/);
  assert.match(backend, /type = "pong", id = pingId/);
  // o eco responde antes do RenewSessionAsync: o Redis não entra na medida
  assert.ok(backend.indexOf("TryReadPing(rawMessage") < backend.indexOf("await _backplane.RenewSessionAsync(channelId, current.SessionId"));
  assert.match(client, /type: "ping", id/);
  // o pong é respondido antes da fila serializada de mensagens (uma oferta em processamento não infla o ping)
  assert.match(client, /parsed\.type === "pong"\) \{ signalPingsRef\.current\.get\(parsed\.id\)\?\.\(\); return; \}[\s\S]{0,700}inboundSignalQueue\.push/);
});

test("o teste de upload vai para o SFU (WebRTC), nunca para o backend", async () => {
  // Normaliza CRLF (checkout no Windows com core.autocrlf): o fim da função é procurado por um fecho com LF.
  const client = (await readFile(new URL("frontend/app/room-client.tsx", root), "utf8")).replace(/\r\n/g, "\n");
  const start = client.indexOf("async function measureSfuUpload(");
  assert.ok(start > 0);
  const body = client.slice(start, client.indexOf("\n  }\n", start));
  assert.match(body, /CloudflareSfuSession\.create\(/);
  assert.match(body, /\.publish\(/);
  assert.doesNotMatch(body, /\bapi</);
  assert.doesNotMatch(body, /fetch\(/);
});

test("popover separa voz, SFU e servidor, lista cada pessoa e tem o Testar conexão", async () => {
  const popover = await readFile(new URL("frontend/app/workspace-client/connection-stats-popover.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const overlay = await readFile(new URL("frontend/app/room-client/stream-debug-overlay.tsx", root), "utf8");
  for (const label of ["Voz (P2P)", "Transmissão (SFU)", "Servidor", "Por pessoa", "Sua transmissão pode estar saturando seu upload.", "Teto automático", "Testar conexão"]) assert.ok(popover.includes(label), label);
  // pior primeiro, com a mesma régua de cor do ícone de sinal
  assert.match(popover, /sortPeersByQuality\(stats\?\.perPeer \?\? \[\]\)/);
  assert.match(popover, /return linkQuality\(sample\.latencyMs, sample\.packetLossPercent\);/);
  assert.doesNotMatch(popover, /#[0-9a-f]{3,6}\b/i, "cores só por token");
  // toda cor de texto do popover tem par dark:
  for (const match of popover.matchAll(/"(text-(?:stone|amber|red|brand)-\d{3})[^"]*"/g)) assert.match(match[0], /dark:text-/, match[0]);
  assert.match(workspace, /onRunTest=\{\(\) => activeRoomRef\.current\?\.runConnectionTest\(\)\}/);
  assert.match(overlay, /label: "Teto auto"/);
});

test("teste de upload: estimativa do par quando existe; sem ela, a taxa enviada vira \"pelo menos\"", () => {
  const withEstimate = Array.from({ length: 12 }, (_, index) => ({ rttMs: 14 + index, availableKbps: 8000, sentKbps: 5000 }));
  assert.deepEqual(summarizeUploadTest(withEstimate, 20_000), { idleRttMs: 14, loadedRttMs: 24, uploadKbps: 8000, atLeast: false });
  // Edge + SFU da Cloudflare: availableOutgoingBitrate ausente em todas as leituras (o "não respondeu" de antes).
  const sentOnly = Array.from({ length: 12 }, (_, index) => ({ rttMs: 14, availableKbps: null, sentKbps: index === 0 ? null : 3000 + index * 100 }));
  const reading = summarizeUploadTest(sentOnly, 20_000);
  assert.equal(reading.uploadKbps, 3950); // mediana do último terço (3800…4100)
  assert.equal(reading.atLeast, true);
  assert.equal(summarizeUploadTest([{ rttMs: 14, availableKbps: null, sentKbps: null }], 20_000).uploadKbps, null);
  assert.equal(readOutboundVideoBytes([{ type: "outbound-rtp", kind: "video", bytesSent: 1000 }, { type: "outbound-rtp", kind: "audio", bytesSent: 50 }, { type: "outbound-rtp", kind: "video", bytesSent: 500 }]), 1500);
  assert.equal(readOutboundVideoBytes([{ type: "inbound-rtp", kind: "video", bytesReceived: 1 }]), null);
});

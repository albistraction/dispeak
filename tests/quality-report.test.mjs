import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  QUALITY_LOG_MAX_CHARS, QUALITY_REPORT_STORAGE_KEY, QUALITY_TROUBLE_SECONDS, parseQualityReportRequest, qualityReportBody, qualityReportsEnabled,
  qualitySummary, qualityWatchIdle, senderCauses, stepQualityWatch, viewerCauses, viewerSeesScreen,
} from "../frontend/app/room-client/quality-report.ts";
import { formatStreamLog, readStreamLogCounters, stepStreamLog, streamLogReaderIdle } from "../frontend/app/room-client/stream-log.ts";

const root = new URL("../", import.meta.url);

// Monta linhas reais do log (readStreamLogCounters + stepStreamLog) a partir de taxas por segundo de quem assiste:
// [kbps, quadros decodificados/s, pacotes perdidos/s, NACK/s, PLI/s, congelamentos, largura, altura, banda de entrada kbps].
function viewerLog(rows) {
  let reader = streamLogReaderIdle();
  const totals = { bytes: 0, frames: 0, packets: 0, lost: 0, nack: 0, pli: 0, freeze: 0 };
  const entries = [];
  const report = (at, width, height, avail) => [
    { id: "IT", type: "inbound-rtp", kind: "video", timestamp: at, codecId: "C", frameWidth: width, frameHeight: height, bytesReceived: totals.bytes, packetsReceived: totals.packets, framesReceived: totals.frames, framesDecoded: totals.frames, packetsLost: totals.lost, nackCount: totals.nack, pliCount: totals.pli, freezeCount: totals.freeze },
    { id: "C", type: "codec", mimeType: "video/H264" },
    { id: "T", type: "transport", selectedCandidatePairId: "P" },
    { id: "P", type: "candidate-pair", availableIncomingBitrate: avail * 1000 },
  ];
  reader = stepStreamLog(reader, readStreamLogCounters(report(0, rows[0][6], rows[0][7], rows[0][8])), null, undefined, 0).reader;
  rows.forEach(([kbps, dec, lost, nack, pli, freeze, width, height, avail], index) => {
    totals.bytes += kbps * 125; totals.frames += dec; totals.packets += Math.max(1, Math.round(kbps / 9.6)); totals.lost += lost; totals.nack += nack; totals.pli += pli; totals.freeze += freeze;
    const step = stepStreamLog(reader, readStreamLogCounters(report((index + 1) * 1000, width, height, avail)), null, undefined, Date.UTC(2026, 10, 11, 20, 18, index));
    reader = step.reader;
    if (step.entry) entries.push(step.entry);
  });
  return entries;
}

function runWatch(entries, { watching = () => true, requestedFps = 30 } = {}) {
  let state = qualityWatchIdle();
  const findings = [];
  entries.forEach((entry, index) => {
    const step = stepQualityWatch(state, entry, { watching: watching(index), requestedFps });
    state = step.state;
    if (step.finding) findings.push({ index, ...step.finding });
  });
  return { state, findings };
}

// Caso real (log do dono de 2026-11-11 20:18–20:20): Full HD bom por 20 s, depois 960x386 a 0–10 fps, 60–150 pacotes
// perdidos/s, NACK 15–30/s, PLI ~1/s e banda de entrada estimada em 5 kbps.
const GOOD = Array.from({ length: 20 }, () => [6500, 30, 0, 0, 0, 0, 1920, 1032, 25000]);
const BAD = Array.from({ length: 40 }, (_, index) => [180 + (index % 5) * 40, index % 4 === 0 ? 0 : 4 + (index % 7), 60 + (index * 13) % 90, 15 + (index * 7) % 16, index % 3 === 0 ? 0 : 1, index % 6 === 0 ? 1 : 0, 960, 386, 5]);
const REAL_TROUBLE = [...GOOD, ...BAD];

// Tela parada de quem transmite (STATIC_SCREEN_LOG de tests/sfu-layer.test.mjs, 2026-11-11): poucos bytes, poucos quadros,
// congelamentos contados pelo navegador, perda≈0 e NACK≈0. Linhas: [kbps, quadros, freeze, pli, nack, perdidos, resgates].
const STATIC_SCREEN_LOG = [
  [7355, 27.7, 0, 0, 0, 0, 0], [7784, 26.8, 0, 0, 0, 0, 0], [8230, 27.5, 0, 0, 0, 0, 0], [9128, 25.6, 0, 0, 0, 0, 0],
  [7051, 26, 0, 0, 0, 0, 0], [7080, 25.5, 0, 0, 0, 0, 0], [6715, 25.5, 0, 0, 0, 0, 0], [7785, 27, 0, 0, 0, 0, 0],
  [3659, 27.5, 0, 0, 0, 0, 0], [379, 24.6, 0, 0, 0, 0, 0], [44, 23, 0, 0, 0, 0, 0], [49, 19.4, 0, 0, 0, 0, 0],
  [1729, 4.9, 1, 0, 0, 0, 0], [80, 24, 1, 0, 0, 0, 0], [1820, 9.2, 1, 0, 1, 1, 0], [1745, 2.9, 0, 1, 5, 0, 1],
  [6, 4, 2, 0, 0, 0, 0], [9, 5.1, 2, 0, 0, 0, 0], [49, 3.9, 0, 0, 0, 0, 0], [499, 4, 1, 0, 0, 0, 0],
  [2, 4.1, 0, 0, 0, 0, 0], [2, 3.9, 0, 0, 0, 0, 0], [497, 4, 0, 0, 0, 0, 0], [3, 4.1, 0, 0, 0, 0, 0],
  [490, 3.9, 0, 0, 0, 0, 0], [2, 4, 0, 0, 0, 0, 0], [1, 3.1, 0, 0, 0, 0, 0], [2, 3.9, 0, 0, 0, 0, 0],
  [166, 25, 0, 0, 0, 0, 0], [3, 6.1, 0, 0, 0, 0, 0], [25, 25.5, 2, 0, 0, 0, 0], [14, 16, 0, 0, 0, 0, 0],
  [2, 5.1, 0, 0, 0, 0, 0], [4, 3.9, 2, 0, 0, 0, 0], [5, 0, 2, 0, 0, 0, 0],
];
const staticRows = () => [...STATIC_SCREEN_LOG, ...STATIC_SCREEN_LOG].map(([kbps, frames, freeze, pli, nack, lost]) => [kbps, Math.round(frames), lost, nack, pli, freeze, 1920, 1032, 25000]);

test("caso real de 2026-11-11 (960x386, perda e NACK sustentados): dispara uma vez, como quem assiste", () => {
  const entries = viewerLog(REAL_TROUBLE);
  const { state, findings } = runWatch(entries);
  assert.equal(findings.length, 1, "uma vez só por transmissão");
  assert.equal(findings[0].role, "viewer");
  assert.ok(findings[0].troubleSeconds >= QUALITY_TROUBLE_SECONDS);
  assert.ok(findings[0].index >= GOOD.length + QUALITY_TROUBLE_SECONDS - 1, "só depois de 20 s ruins");
  assert.ok(findings[0].causes.loss >= QUALITY_TROUBLE_SECONDS, "a perda é a causa principal");
  assert.ok(findings[0].causes.lowRes > 0, "a queda para 960x386 com perda também conta");
  assert.equal(state.fired, true);
  const summary = qualitySummary(findings[0], entries.slice(0, findings[0].index + 1));
  assert.match(summary, /^Quem assiste detectou \d+ de \d+ s com problema: perda de pacotes acima de 2 %/);
  assert.match(summary, /resolução 960x386/);
  assert.match(summary, /banda de entrada 5 kbps/);
});

test("tela parada de quem transmite (STATIC_SCREEN_LOG) não dispara: congelamento sem perda nem NACK não é rede ruim", () => {
  const entries = viewerLog(staticRows());
  const { findings } = runWatch(entries);
  assert.deepEqual(findings, []);
  const troubled = entries.filter((entry) => viewerCauses(entry, 1920).length > 0);
  assert.ok(troubled.length <= 4, "só os dois segundos isolados com perda/NACK/PLI de cada passada do log");
});

test("quem assiste fora de vista (sala de texto, aba escondida) não dispara, mesmo com a rede ruim", () => {
  const entries = viewerLog(REAL_TROUBLE);
  assert.deepEqual(runWatch(entries, { watching: () => false }).findings, [], "nunca à vista");
  // à vista só de vez em quando (alternando a cada 10 s): a janela zera e nunca junta 20 s
  assert.deepEqual(runWatch(entries, { watching: (index) => Math.floor(index / 10) % 2 === 0 }).findings, []);
});

test("viewerSeesScreen: aba escondida, chamada minimizada ou player sem retângulo = não está vendo; PiP aberto = está", () => {
  const base = { documentHidden: false, callMinimized: false, playerShowsSource: true, playerHasRect: true, pictureInPicture: false };
  assert.equal(viewerSeesScreen(base), true);
  assert.equal(viewerSeesScreen({ ...base, documentHidden: true }), false);
  assert.equal(viewerSeesScreen({ ...base, callMinimized: true }), false);
  assert.equal(viewerSeesScreen({ ...base, playerHasRect: false }), false);
  assert.equal(viewerSeesScreen({ ...base, playerShowsSource: false }), false);
  assert.equal(viewerSeesScreen({ ...base, documentHidden: true, playerHasRect: false, pictureInPicture: true }), true, "PiP da própria tela");
});

const senderEntry = (extra = {}) => ({ at: "20:18:00", dir: "out", kbps: 4000, res: "1920x1032", cap: 30, enc: 30, sent: 30, key: 0, huge: 0, pli: 0, fir: 0, nack: 0, rtx: 0, pkts: 400, rLossPct: 0, lim: "none", availKbps: 9000, problem: false, ...extra });

test("quem transmite com tela parada (a fonte quase não muda, sem limitação) não dispara", () => {
  const entries = Array.from({ length: 60 }, (_, index) => senderEntry({ kbps: index % 5 ? 3 : 200, cap: index % 5 ? 1 : 4, enc: index % 5 ? 1 : 4, sent: index % 5 ? 1 : 4, pkts: 3, availKbps: 9000 - index * 10 }));
  assert.deepEqual(runWatch(entries).findings, []);
  // mesmo com o encoder dizendo "bandwidth" de vez em quando, sem a fonte entregar quadros não é gargalo
  assert.deepEqual(senderCauses(senderEntry({ lim: "bandwidth", cap: 2, sent: 1 }), 30, 9000), []);
});

test("quem transmite com banda limitada e perda remota sustentadas dispara como quem transmite", () => {
  const good = Array.from({ length: 10 }, () => senderEntry());
  const bad = Array.from({ length: 30 }, () => senderEntry({ lim: "bandwidth", sent: 6, cap: 30, rLossPct: 12, rtx: 40, pkts: 300, availKbps: 600 }));
  const { findings } = runWatch([...good, ...bad]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].role, "sender");
  assert.ok(findings[0].causes.limited >= QUALITY_TROUBLE_SECONDS);
  assert.ok(findings[0].causes.remoteLoss >= QUALITY_TROUBLE_SECONDS);
  assert.ok(findings[0].causes.bandwidthDrop > 0, "banda de 9 Mbps para 600 kbps com limitação junto");
});

test("preferência: ligada por padrão, só \"0\" desliga, chave dispeak-", () => {
  assert.equal(QUALITY_REPORT_STORAGE_KEY, "dispeak-stream-quality-report");
  assert.equal(qualityReportsEnabled(null), true);
  assert.equal(qualityReportsEnabled("1"), true);
  assert.equal(qualityReportsEnabled("0"), false);
});

test("pedido pelo datachannel: só reportId e streamId válidos", () => {
  assert.deepEqual(parseQualityReportRequest({ type: "quality_report_request", reportId: "0f8e7d6c-1234-4abc-9def-001122334455", streamId: "abc" }), { reportId: "0f8e7d6c-1234-4abc-9def-001122334455", streamId: "abc", kind: "quality" });
  assert.equal(parseQualityReportRequest({ type: "quality_report_request", reportId: "<script>", streamId: "abc" }), null);
  assert.equal(parseQualityReportRequest({ type: "quality_report_request", reportId: "0f8e7d6c-1234", streamId: "" }), null);
  assert.equal(parseQualityReportRequest({ type: "vote", reportId: "0f8e7d6c-1234", streamId: "abc" }), null);
});

test("corpo do relatório: só o log de estatísticas, cortado pelo começo até caber", () => {
  const entries = Array.from({ length: 2000 }, (_, index) => ({ ...senderEntry(), at: String(index), filler: "x".repeat(300) }));
  const body = qualityReportBody({ reportId: "0f8e7d6c-1234", role: "sender", broadcasterUserId: "u1", streamId: "s1", summary: "y".repeat(5000), entries, format: (lines) => formatStreamLog(lines, { userAgent: "teste", codec: "H264", implementation: null, hardware: null, requestedFps: 30 }) });
  assert.ok(body.log.length <= QUALITY_LOG_MAX_CHARS);
  assert.equal(body.summary.length, 1000);
  assert.match(body.log.split("\n").at(-1), /"at":"1999"/, "fica o fim (o momento do problema)");
  assert.deepEqual(Object.keys(body).sort(), ["broadcasterUserId", "kind", "log", "reportId", "role", "streamId", "summary"]);
  assert.equal(body.kind, "quality", "sem kind = transmissão ruim");
});

test("coletor em room-client: opt-out respeitado, pedido pelo datachannel, envio por api() e aviso discreto", async () => {
  const source = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(source, /if \(!qualityReportsOn\) return;/, "desligado não coleta nem dispara");
  assert.match(source, /type: "quality_report_request"/);
  assert.match(source, /api<\{ accepted: boolean \}>\(`\/api\/calls\/\$\{roomId\}\/quality-reports`/);
  assert.match(source, /Relatório de qualidade da transmissão enviado/);
  // backend: só membro da chamada envia, quem transmitia também precisa estar nela, corpo com teto e rate limit
  const endpoint = await readFile(new URL("backend/Endpoints/QualityReportEndpoints.cs", root), "utf8");
  assert.match(endpoint, /var user = await CurrentUser\(context, db, ct\);\s+if \(user is null\) return Results\.Unauthorized\(\);/);
  assert.match(endpoint, /if \(!await db\.CanAccessCallAsync\(roomId, user\.Id, ct\)\) return Results\.NotFound/);
  assert.match(endpoint, /input\.BroadcasterUserId != user\.Id && !await db\.CanAccessCallAsync\(roomId, input\.BroadcasterUserId, ct\)/);
  assert.match(endpoint, /context\.Request\.ContentLength > MaxBodyBytes\) return Results\.Json\([^)]*statusCode: StatusCodes\.Status413PayloadTooLarge\)/);
  assert.match(endpoint, /\.RequireRateLimiting\("quality-report"\)/);
  const stats = await readFile(new URL("frontend/app/room-client/quality-report.ts", root), "utf8");
  assert.doesNotMatch(stats, /candidateType|.address|ipAddress|.sdp|localDescription/, "nada de IP, candidato ICE ou SDP no relatório");
});

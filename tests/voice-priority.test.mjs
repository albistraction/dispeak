import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PRIORITY_FLOOR_KBPS, PRIORITY_MIN_CHANGE_MS, PRIORITY_RECOVER_MS, PRIORITY_SUSTAIN_MS, UPLOAD_CEILING_IDLE, VOICE_PRIORITY_IDLE, effectiveScreenKbps, pushRttBaseline, screenCeilingReason, stepUploadCeiling, stepVoicePriority, uploadSaturationSuspected } from "../frontend/app/room-client/voice-priority.ts";

const root = new URL("../", import.meta.url);

// Roda o controle com uma leitura por segundo: `rtt(at)` dá o menor ping da malha naquele instante.
function run(state, from, to, rtt, nominal = 15000, extra = {}) {
  const changes = [];
  for (let at = from; at <= to; at += 1000) {
    const step = stepVoicePriority(state, { at, voiceRttMs: rtt(at), sendRttMs: null, lossFraction: null, ...extra }, nominal);
    state = step.state;
    if (step.changed) changes.push({ at, factor: state.factor, reason: state.reason });
  }
  return { state, changes };
}

test("linha de base é o menor ping da janela e esquece o que saiu dela", () => {
  let points = [];
  points = pushRttBaseline(points, 0, 40);
  points = pushRttBaseline(points, 1000, 300);
  points = pushRttBaseline(points, 2000, 60);
  assert.equal(points[0].rttMs, 40);
  points = pushRttBaseline(points, 181_000, 90, 180_000);
  assert.equal(points[0].rttMs, 60, "o 40 de 181 s atrás saiu da janela de 3 min; o 60 de 179 s atrás ficou");
});

test("ping da voz estável não mexe no teto", () => {
  const { state, changes } = run(VOICE_PRIORITY_IDLE, 0, 60_000, () => 45);
  assert.equal(changes.length, 0);
  assert.equal(state.factor, 1);
  assert.equal(uploadSaturationSuspected(state), false);
});

test("um pico curto (menos de 4 s) não baixa o teto", () => {
  const { changes } = run(VOICE_PRIORITY_IDLE, 0, 30_000, (at) => at >= 10_000 && at < 13_000 ? 469 : 45);
  assert.equal(changes.length, 0);
});

test("ping da voz alto e sustentado baixa em degraus de ×0,7 com pelo menos 5 s entre eles", () => {
  const { state, changes } = run(VOICE_PRIORITY_IDLE, 0, 40_000, (at) => at < 5000 ? 45 : 469);
  assert.ok(changes.length >= 2);
  assert.equal(changes[0].factor, 0.7);
  assert.equal(changes[0].reason, "voice-rtt");
  assert.ok(changes[0].at - 5000 >= PRIORITY_SUSTAIN_MS);
  for (let index = 1; index < changes.length; index++) assert.ok(changes[index].at - changes[index - 1].at >= PRIORITY_MIN_CHANGE_MS);
  assert.ok(uploadSaturationSuspected(state));
});

test("o teto nunca passa do piso de 1,5 Mbps e para de baixar nele", () => {
  const { state, changes } = run(VOICE_PRIORITY_IDLE, 0, 150_000, (at) => at < 3000 ? 45 : 600);
  assert.equal(effectiveScreenKbps(15000, state.factor, null), PRIORITY_FLOOR_KBPS);
  const last = changes.at(-1).at;
  assert.ok(last < 100_000, "depois de chegar no piso não há mais setParameters");
});

test("estável de novo, sobe devagar (+10% a cada 10 s) até soltar o teto", () => {
  const down = run(VOICE_PRIORITY_IDLE, 0, 12_000, (at) => at < 3000 ? 45 : 469);
  assert.ok(down.state.factor < 1);
  const up = run(down.state, 13_000, 200_000, () => 50);
  assert.ok(up.changes.length >= 2);
  for (let index = 1; index < up.changes.length; index++) assert.ok(up.changes[index].at - up.changes[index - 1].at >= PRIORITY_RECOVER_MS);
  assert.equal(up.state.factor, 1);
  assert.equal(up.state.reason, null);
});

test("na faixa entre calmo e congestionado o teto fica parado (histerese)", () => {
  const down = run(VOICE_PRIORITY_IDLE, 0, 12_000, (at) => at < 3000 ? 45 : 469);
  const hold = run(down.state, 13_000, 100_000, () => 45 + 100);
  assert.equal(hold.changes.length, 0);
});

test("perda sustentada no envio do SFU também baixa", () => {
  const { changes } = run(VOICE_PRIORITY_IDLE, 0, 10_000, () => 45, 15000, { lossFraction: 0.12 });
  assert.equal(changes[0]?.reason, "loss");
});

test("pedido abaixo do piso nunca é reduzido", () => {
  const { changes } = run(VOICE_PRIORITY_IDLE, 0, 30_000, (at) => at < 2000 ? 45 : 600, 1200);
  assert.equal(changes.length, 0);
});

test("teto pelo upload: só baixa com estimativa confiável e deixa 25% de folga", () => {
  // enviando 1,5 Mbps com estimativa de 3 Mbps: o GoogCC só não subiu mais porque não há o que mandar
  let step = stepUploadCeiling(UPLOAD_CEILING_IDLE, { at: 0, availableKbps: 3000, sentKbps: 1500, limitation: "none" }, 15000);
  assert.equal(step.changed, false);
  // encostado na estimativa: é o limite do link
  step = stepUploadCeiling(step.state, { at: 1000, availableKbps: 8000, sentKbps: 7600, limitation: "bandwidth" }, 15000);
  assert.equal(step.changed, true);
  assert.equal(step.state.ceilingKbps, 6000);
  // logo depois, nova queda: respeita o intervalo mínimo
  const early = stepUploadCeiling(step.state, { at: 3000, availableKbps: 4000, sentKbps: 3900, limitation: "bandwidth" }, 15000);
  assert.equal(early.changed, false);
  const later = stepUploadCeiling(step.state, { at: 1000 + PRIORITY_MIN_CHANGE_MS, availableKbps: 4000, sentKbps: 3900, limitation: "bandwidth" }, 15000);
  assert.equal(later.state.ceilingKbps, 3000);
});

test("teto pelo upload: com folga sobe 10% a cada 10 s e solta no pedido; nunca abaixo do piso", () => {
  let state = { ceilingKbps: 6000, changedAt: 0, availableKbps: 8000 };
  const steps = [];
  for (let at = 1000; at <= 200_000; at += 1000) {
    const step = stepUploadCeiling(state, { at, availableKbps: (state.ceilingKbps ?? 15000) * 1.5, sentKbps: state.ceilingKbps ?? 15000, limitation: "none" }, 15000);
    state = step.state;
    if (step.changed) steps.push(at);
  }
  assert.equal(state.ceilingKbps, null);
  for (let index = 1; index < steps.length; index++) assert.ok(steps[index] - steps[index - 1] >= PRIORITY_RECOVER_MS);
  const floor = stepUploadCeiling(UPLOAD_CEILING_IDLE, { at: 0, availableKbps: 600, sentKbps: 590, limitation: "bandwidth" }, 15000);
  assert.equal(floor.state.ceilingKbps, PRIORITY_FLOOR_KBPS);
});

test("teto efetivo: o menor vence, arredondado em 50 kbps; sem teto devolve o pedido", () => {
  assert.equal(effectiveScreenKbps(15000, 1, null), 15000);
  assert.equal(effectiveScreenKbps(15000, 0.7, null), 10500);
  assert.equal(effectiveScreenKbps(15000, 0.7, 6000), 6000);
  assert.equal(effectiveScreenKbps(8000, 0.49, null), 3900);
  assert.equal(effectiveScreenKbps(1200, 0.3, 500), 1200, "o piso nunca passa do pedido");
  assert.equal(screenCeilingReason(15000, { ...VOICE_PRIORITY_IDLE, factor: 0.7, reason: "voice-rtt" }, { ...UPLOAD_CEILING_IDLE, ceilingKbps: 6000 }), "upload");
  assert.equal(screenCeilingReason(15000, { ...VOICE_PRIORITY_IDLE, factor: 0.343, reason: "loss" }, { ...UPLOAD_CEILING_IDLE, ceilingKbps: 6000 }), "loss");
  assert.equal(screenCeilingReason(15000, VOICE_PRIORITY_IDLE, UPLOAD_CEILING_IDLE), null);
});

test("room-client só mexe no bitrate (nunca em resolução/fps) e passa pelo controle antes de aplicar", async () => {
  const source = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(source, /stepVoicePriority\(/);
  assert.match(source, /stepUploadCeiling\(/);
  assert.match(source, /outgoing\.maxBitrate = effectiveScreenKbps\(/);
  // o reajuste continua deduplicado: setParameters só quando a chave muda
  assert.match(source, /appliedScreenEncodingRef\.current\.get\(sender\) === appliedKey\) return;/);
});

test("teto pelo upload: segurando o envio no próprio teto, não se realimenta até o piso — sobe de volta", () => {
  // Regressão de 2026-11-01: teto 3000, estimativa parada em 4000 porque o envio está contido
  // no teto, e o WebRTC marcando "bandwidth" porque o teto o fez reduzir a resolução.
  let state = { ceilingKbps: 3000, changedAt: 0, availableKbps: 4000 };
  let lowest = state.ceilingKbps;
  for (let at = 1000; at <= 120_000; at += 1000) {
    const ceiling = state.ceilingKbps ?? 15000;
    state = stepUploadCeiling(state, { at, availableKbps: 4000, sentKbps: ceiling * 0.98, limitation: "bandwidth" }, 15000).state;
    lowest = Math.min(lowest, state.ceilingKbps ?? Infinity);
  }
  assert.equal(lowest, 3000, "nunca desce abaixo de onde estava");
  assert.ok((state.ceilingKbps ?? Infinity) > 3000, "volta a subir");
});

test("teto pelo upload: link caiu de verdade abaixo do teto ainda baixa", () => {
  // teto 6000, mas o link só aguenta 3000 e o envio encosta nele (bem abaixo do teto)
  const step = stepUploadCeiling({ ceilingKbps: 6000, changedAt: 0, availableKbps: 8000 }, { at: PRIORITY_MIN_CHANGE_MS, availableKbps: 3000, sentKbps: 2900, limitation: "bandwidth" }, 15000);
  assert.equal(step.changed, true);
  assert.equal(step.state.ceilingKbps, 2250);
});

// Regressão (2026-11-11): com simulcast, o "enviado" era só a camada maior (readVideoStats fica com a "f"), mas a
// estimativa do link (availableOutgoingBitrate) cobre o envio inteiro, "h" incluída. O controle subestimava o envio,
// não confiava na estimativa com o link cheio e, ao contrário, tentava subir o teto.
test("teto pelo upload compara a estimativa com o envio de TODAS as camadas, e o próprio teto só com a camada cheia", async () => {
  const { readVideoStats, sentKbpsAllLayers } = await import("../frontend/app/room-client/stream-stats.ts");
  const report = (timestamp, fBytes, hBytes) => [
    { id: "F", type: "outbound-rtp", kind: "video", rid: "f", timestamp, frameWidth: 1920, frameHeight: 1032, bytesSent: fBytes, framesEncoded: timestamp / 10 },
    { id: "H", type: "outbound-rtp", kind: "video", rid: "h", timestamp, frameWidth: 960, frameHeight: 516, bytesSent: hBytes, framesEncoded: timestamp / 10 },
  ];
  // f a 5 200 kbps + h a 1 500 kbps = 6 700 kbps de 7 500 estimados: o link está cheio
  const first = readVideoStats(report(1000, 0, 0)), last = readVideoStats(report(2000, 650_000, 187_500));
  const topLayerKbps = ((last.bytes - first.bytes) * 8) / 1000;
  assert.equal(topLayerKbps, 5200);
  assert.equal(sentKbpsAllLayers(first, last), 6700);
  const sample = { at: 0, availableKbps: 7500, sentKbps: sentKbpsAllLayers(first, last), topLayerKbps, limitation: "none" };
  const step = stepUploadCeiling(UPLOAD_CEILING_IDLE, sample, 8000);
  assert.equal(step.changed, true, "envio somado encosta na estimativa: ela vale como limite do link");
  assert.equal(step.state.ceilingKbps, 5600, "75 % de 7 500, para baixo em 50");
  assert.equal(stepUploadCeiling(UPLOAD_CEILING_IDLE, { ...sample, sentKbps: topLayerKbps, topLayerKbps: undefined }, 8000).changed, false, "só a camada maior (o bug) não confiava na estimativa");

  // Com teto de 5 000 em vigor: f 3 000 + h 1 250 = 4 250 de 5 000 estimados. Quem limita é o link, não o teto (a f está
  // longe dele); somar a h no "encostou no próprio teto" travaria o degrau.
  const capped = { ceilingKbps: 5000, changedAt: -60_000, availableKbps: 5000 };
  const down = stepUploadCeiling(capped, { at: 0, availableKbps: 5000, sentKbps: 4250, topLayerKbps: 3000, limitation: "bandwidth" }, 8000);
  assert.equal(down.changed, true);
  assert.equal(down.state.ceilingKbps, 3750);
  assert.equal(stepUploadCeiling(capped, { at: 0, availableKbps: 5000, sentKbps: 4250, topLayerKbps: 4300, limitation: "bandwidth" }, 8000).state.ceilingKbps !== 3750, true, "a f encostada no teto continua sendo limite nosso");
});

test("o reajuste da tela usa o envio somado das camadas no teto pelo upload e no resumo da transmissão", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /sentKbps: sentKbpsAllLayers\(first, last\), topLayerKbps,/);
  assert.match(room, /const sendKbps = sentKbpsAllLayers\(samples\[0\], last\);/);
  assert.match(room, /if \(sfuReport && sfuPublication\) checkScreenEncoderFallback\(sfuReport, sfuPublication\);/);
});

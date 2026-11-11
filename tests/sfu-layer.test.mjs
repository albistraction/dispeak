import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SFU_LAYER_CALM_MS, SFU_LAYER_MIN_DWELL_MS, sfuLayerIdle, stepSfuLayer } from "../frontend/app/room-client/sfu-layer.ts";

const root = new URL("../", import.meta.url);

// Simula quem assiste: uma leitura por segundo; `bad(at)` diz se aquele segundo teve problema (perda de 10 %).
function run(from, to, bad, { state = sfuLayerIdle(from), width = () => 1920 } = {}) {
  const switches = [];
  let counters = { framesReceived: 0, bytesReceived: 0, packetsReceived: 0, packetsLost: 0, freezeCount: 0, pliCount: 0, keyframeRescues: 0 };
  for (let at = from; at <= to; at += 1000) {
    const lossy = at > from && bad(at);
    counters = { ...counters, framesReceived: counters.framesReceived + 60, bytesReceived: counters.bytesReceived + 1_000_000, packetsReceived: counters.packetsReceived + (lossy ? 90 : 100), packetsLost: counters.packetsLost + (lossy ? 10 : 0) };
    const step = stepSfuLayer(state, { at, ...counters, frameWidth: width(at, state.preferred) });
    state = step.state;
    if (step.request) switches.push({ at, rid: step.request, reason: step.reason });
  }
  return { state, switches };
}

test("rede estável fica na camada cheia sem pedir nada", () => {
  const { state, switches } = run(0, 120_000, () => false);
  assert.equal(state.preferred, "f");
  assert.deepEqual(switches, []);
});

test("bom e ruim alternando a cada 2 s: no máximo uma troca em 60 s (histerese)", () => {
  const { switches } = run(0, 60_000, (at) => Math.floor(at / 2000) % 2 === 1);
  assert.ok(switches.length <= 1, `trocou ${switches.length} vezes: ${JSON.stringify(switches)}`);
});

test("problema sustentado na cheia desce para a reserva, mas nunca antes do tempo mínimo desde o começo", () => {
  const { state, switches } = run(0, 30_000, () => true);
  assert.equal(switches.length, 1);
  assert.equal(switches[0].rid, "h");
  assert.equal(switches[0].reason, "trouble");
  assert.ok(switches[0].at >= SFU_LAYER_MIN_DWELL_MS, "respeita o tempo mínimo a partir da assinatura");
  assert.equal(state.preferred, "h");
});

test("na reserva, só volta para a cheia depois da janela de calma inteira", () => {
  const down = run(0, 20_000, () => true);
  assert.equal(down.state.preferred, "h");
  const downAt = down.switches[0].at;
  // calma a partir de agora, mas um segundo ruim no meio recomeça a contagem
  const blip = downAt + 10_000;
  const up = run(20_000, 120_000, (at) => at === blip + 10_000, { state: down.state, width: (_at, rid) => rid === "h" ? 960 : 1920 });
  assert.equal(up.switches.length, 1, JSON.stringify(up.switches));
  assert.equal(up.switches[0].rid, "f");
  assert.equal(up.switches[0].reason, "calm");
  assert.ok(up.switches[0].at - (blip + 10_000) >= SFU_LAYER_CALM_MS, "a calma recomeçou depois do segundo ruim");
});

test("pedindo a cheia e recebendo a reserva (o SFU caiu na h porque a f sumiu): pede a f de novo, espaçado", () => {
  const { switches } = run(0, 60_000, () => false, { width: (at) => at < 10_000 ? 1920 : 960 });
  assert.ok(switches.length >= 1);
  assert.ok(switches.every((item) => item.rid === "f" && item.reason === "reassert"));
  for (let index = 1; index < switches.length; index++) assert.ok(switches[index].at - switches[index - 1].at >= 15_000, "no máximo a cada 15 s");
});

test("contador que voltou (faixa trocada) só recomeça a referência", () => {
  const state = { ...sfuLayerIdle(0), last: { at: 1000, framesReceived: 500, bytesReceived: 9_000_000, packetsReceived: 900, packetsLost: 0, freezeCount: 0, pliCount: 0, keyframeRescues: 0, frameWidth: 1920 } };
  const step = stepSfuLayer(state, { at: 2000, framesReceived: 10, bytesReceived: 1000, packetsReceived: 10, packetsLost: 5, freezeCount: 0, pliCount: 0, keyframeRescues: 0, frameWidth: 1920 });
  assert.equal(step.request, null);
  assert.deepEqual(step.state.trouble, []);
});

test("a assinatura pede a f sem deixar o SFU trocar sozinho, e a troca passa pelo proxy tracks/update", async () => {
  const sfu = await readFile(new URL("frontend/app/cloudflare-sfu.ts", root), "utf8");
  assert.match(sfu, /const SIMULCAST_PULL = \{ preferredRid: SFU_SIMULCAST_RIDS\[0\], priorityOrdering: "none", ridNotAvailable: "asciibetical" \} as const;/);
  assert.match(sfu, /this\.request<CloudflareNegotiationResponse>\("tracks\/update", "PUT", \{/);
  assert.match(sfu, /simulcast: \{ \.\.\.SIMULCAST_PULL, preferredRid: rid \}/);
  assert.match(sfu, /setInterval\(\(\) => void this\.pollLayerSelection\(\), LAYER_POLL_MS\)/);
  const endpoints = await readFile(new URL("backend/Endpoints/VoiceEndpoints.cs", root), "utf8");
  assert.match(endpoints, /app\.MapPut\("\/api\/calls\/\{roomId:guid\}\/sfu\/sessions\/\{sessionId\}\/tracks\/update"/);
  assert.match(endpoints, /sessions\.ValidateTrackUpdateAsync\(sessionId, roomId, user\.Id, input, ct\)/);
});

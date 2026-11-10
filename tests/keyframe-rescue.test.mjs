import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { KEYFRAME_RESCUE_COOLDOWN_MS, KEYFRAME_RESCUE_STALL_MS, stepKeyframeRescue } from "../frontend/app/room-client/keyframe-rescue.ts";

const root = new URL("../", import.meta.url);

// Sequência medida em 2026-11-10 (19:18:12–16): um pacote perdido, NACK 9/s sem retransmissão, rx 0 e PLI só depois
// de ~2,5 s. O resgate pede o quadro-chave depois de 600 ms sem quadro completo.
function run(samples) {
  let state;
  const requests = [];
  for (const [at, probe] of samples) {
    const step = stepKeyframeRescue(state, probe, at);
    state = step.state;
    if (step.request) requests.push(at);
  }
  return requests;
}

test("pacote sem retransmissão: pede quadro-chave em ~0,6 s, não nos ~2,5 s do navegador", () => {
  const requests = run([
    [0, { framesReceived: 100, bytesReceived: 1_000_000, nackCount: 10 }],
    [300, { framesReceived: 100, bytesReceived: 1_300_000, nackCount: 12 }],
    [600, { framesReceived: 100, bytesReceived: 1_600_000, nackCount: 15 }],
    [900, { framesReceived: 100, bytesReceived: 1_900_000, nackCount: 18 }],
    [1200, { framesReceived: 100, bytesReceived: 2_200_000, nackCount: 21 }],
  ]);
  assert.deepEqual(requests, [600]);
  assert.equal(KEYFRAME_RESCUE_STALL_MS, 600);
});

test("resgate não vira laço: no máximo um pedido a cada 1,5 s enquanto o quadro-chave não chega", () => {
  const samples = [];
  for (let at = 0; at <= 4_000; at += 300) samples.push([at, { framesReceived: 50, bytesReceived: 1_000 + at * 1_000, nackCount: at }]);
  const requests = run(samples);
  assert.deepEqual(requests, [600, 2100, 3600]);
  assert.ok(requests.every((at, index) => index === 0 || at - requests[index - 1] >= KEYFRAME_RESCUE_COOLDOWN_MS));
});

test("tela parada, quadro-chave grande chegando ou quadro novo não disparam o resgate", () => {
  // sem byte novo: nada sendo mandado
  assert.deepEqual(run([[0, { framesReceived: 5, bytesReceived: 100, nackCount: 0 }], [900, { framesReceived: 5, bytesReceived: 100, nackCount: 0 }]]), []);
  // bytes chegando sem NACK: quadro-chave grande ainda completando
  assert.deepEqual(run([[0, { framesReceived: 5, bytesReceived: 100, nackCount: 3 }], [700, { framesReceived: 5, bytesReceived: 900_000, nackCount: 3 }]]), []);
  // quadro novo zera a espera
  assert.deepEqual(run([[0, { framesReceived: 5, bytesReceived: 100, nackCount: 0 }], [500, { framesReceived: 6, bytesReceived: 200, nackCount: 2 }], [900, { framesReceived: 6, bytesReceived: 300, nackCount: 4 }]]), []);
  // contador que voltou (faixa trocada) recomeça
  assert.deepEqual(run([[0, { framesReceived: 5, bytesReceived: 9_000, nackCount: 0 }], [900, { framesReceived: 5, bytesReceived: 10, nackCount: 9 }]]), []);
});

test("o pedido sai pelo worker de E2EE (sendKeyFrameRequest) e aparece no log", async () => {
  const sfu = await readFile(new URL("frontend/app/cloudflare-sfu.ts", root), "utf8");
  assert.match(sfu, /setInterval\(\(\) => void this\.pollKeyframeRescue\(\), KEYFRAME_RESCUE_POLL_MS\)/);
  assert.match(sfu, /this\.cryptor\.requestKeyFrame\(receiver\)/);
  assert.match(sfu, /clearInterval\(this\.rescueInterval\)/);
  const e2ee = await readFile(new URL("frontend/app/room-client/e2ee.ts", root), "utf8");
  assert.match(e2ee, /else if \(message\.type === "keyframe"\) requestKeyFrame\(streams\.get\(message\.id\)\);/);
  assert.match(e2ee, /transformer\.sendKeyFrameRequest\(\)/);
  assert.match(e2ee, /pipe\(transformer\.readable, transformer\.writable, transformer\.options, transformer\)/);
  const log = await readFile(new URL("frontend/app/room-client/stream-log.ts", root), "utf8");
  assert.match(log, /kfReq:/);
});

// Medido em 2026-11-10 (19:36:49–52): um quadro falhou na decifragem logo depois de uma troca de camada, nenhum
// pacote faltou (sem NACK) e a imagem ficou 3 s parada até o PLI do navegador.
test("sem NACK, mas sem quadro completo por 1,2 s com bytes chegando: também pede quadro-chave", async () => {
  const { KEYFRAME_RESCUE_SILENT_STALL_MS } = await import("../frontend/app/room-client/keyframe-rescue.ts");
  const samples = [];
  for (let at = 0; at <= 1500; at += 300) samples.push([at, { framesReceived: 40, bytesReceived: 1_000 + at * 1_000, nackCount: 7 }]);
  assert.deepEqual(run(samples), [1200]);
  assert.equal(KEYFRAME_RESCUE_SILENT_STALL_MS, 1200);
});

test("quadro de vídeo descartado na decifragem pede quadro-chave na hora, no máximo um por segundo", async () => {
  const e2ee = await readFile(new URL("frontend/app/room-client/e2ee.ts", root), "utf8");
  assert.match(e2ee, /count\("droppedNoKey"\);\s*keyFrameAfterDrop\(state\);/);
  assert.match(e2ee, /count\("droppedInvalid"\);\s*keyFrameAfterDrop\(state\);/);
  assert.match(e2ee, /if \(state\.kind !== "video" \|\| !state\.transformer\) return;[\s\S]{0,120}< 1000\) return;/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { classifyTransportState, evaluateFreezeSample, stillDownAfterGracePeriod } from "../frontend/app/room-client/sfu-recovery.ts";

test("classifyTransportState reconhece conectado por connectionState ou iceConnectionState", () => {
  assert.equal(classifyTransportState("connected", "checking"), "connected");
  assert.equal(classifyTransportState("connecting", "connected"), "connected");
  assert.equal(classifyTransportState("connecting", "completed"), "connected");
});

test("classifyTransportState reconhece falha e desconexão isolada", () => {
  assert.equal(classifyTransportState("failed", "checking"), "failed");
  assert.equal(classifyTransportState("connecting", "failed"), "failed");
  assert.equal(classifyTransportState("disconnected", "checking"), "disconnected");
  assert.equal(classifyTransportState("connecting", "disconnected"), "disconnected");
});

test("classifyTransportState reconhece formação inicial e ignora estados irrelevantes", () => {
  assert.equal(classifyTransportState("new", "new"), "connecting");
  assert.equal(classifyTransportState("connecting", "new"), "connecting");
  assert.equal(classifyTransportState("closed", "closed"), null);
});

test("stillDownAfterGracePeriod reconsulta o estado atual, não o estado do instante do agendamento", () => {
  assert.equal(stillDownAfterGracePeriod("disconnected", "checking"), true);
  assert.equal(stillDownAfterGracePeriod("failed", "checking"), true);
  assert.equal(stillDownAfterGracePeriod("checking" /* inválido só p/ garantir default */, "disconnected"), true);
  assert.equal(stillDownAfterGracePeriod("connected", "connected"), false);
});

const OPTIONS = { stallThresholdMs: 15_000, minConsecutiveStalls: 2 };
const probe = (framesDecoded, bytesReceived) => ({ framesDecoded, bytesReceived });

test("evaluateFreezeSample registra baseline na primeira amostra sem notificar", () => {
  const { sample, shouldNotify } = evaluateFreezeSample(undefined, probe(10, 1_000), 1_000, OPTIONS);
  assert.equal(shouldNotify, false);
  assert.deepEqual(sample, { lastFrames: 10, lastBytes: 1_000, lastAdvanceAt: 1_000, consecutiveStalls: 0, notified: false });
});

test("evaluateFreezeSample atualiza o marcador quando os quadros avançam", () => {
  const previous = { lastFrames: 10, lastBytes: 1_000, lastAdvanceAt: 1_000, consecutiveStalls: 0, notified: false };
  const { sample, shouldNotify } = evaluateFreezeSample(previous, probe(12, 1_200), 4_000, OPTIONS);
  assert.equal(shouldNotify, false);
  assert.deepEqual(sample, { lastFrames: 12, lastBytes: 1_200, lastAdvanceAt: 4_000, consecutiveStalls: 0, notified: false });
});

test("tela estática legítima (bytes também param) nunca é tratada como congelamento", () => {
  // Sem avanço de frame NEM de bytes por muito tempo — não é o cenário que
  // este watchdog cobre (conteúdo real parado ou transporte já caído, cada um
  // com seu próprio mecanismo). Não pode gerar reconstruções sucessivas do SFU.
  let sample;
  let current = { lastFrames: 10, lastBytes: 5_000, lastAdvanceAt: 0, consecutiveStalls: 0, notified: false };
  for (let tick = 1; tick <= 10; tick++) {
    ({ sample } = evaluateFreezeSample(current, probe(10, 5_000), tick * 3_000, OPTIONS));
    assert.equal(sample.consecutiveStalls, 0, `tick ${tick}: não deveria acumular sem bytes novos`);
    current = sample;
  }
});

test("bytes chegando mas frame parado por várias amostras seguidas é congelamento real", () => {
  let current = { lastFrames: 10, lastBytes: 1_000, lastAdvanceAt: 0, consecutiveStalls: 0, notified: false };
  // 1ª amostra parada: só bytes avançam, ainda não atinge minConsecutiveStalls (2).
  let result = evaluateFreezeSample(current, probe(10, 1_500), 5_000, OPTIONS);
  assert.equal(result.shouldNotify, false);
  assert.equal(result.sample.consecutiveStalls, 1);
  // 2ª amostra parada seguida, já passou do stallThresholdMs (15s) desde o
  // último avanço de frame (t=0) — agora sim confirma.
  result = evaluateFreezeSample(result.sample, probe(10, 2_000), 16_000, OPTIONS);
  assert.equal(result.shouldNotify, true);
  assert.equal(result.sample.consecutiveStalls, 2);
});

test("uma única amostra parada isolada não é suficiente mesmo passado o tempo (exige minConsecutiveStalls)", () => {
  const previous = { lastFrames: 10, lastBytes: 1_000, lastAdvanceAt: 0, consecutiveStalls: 0, notified: false };
  const { sample, shouldNotify } = evaluateFreezeSample(previous, probe(10, 1_500), 20_000, OPTIONS);
  assert.equal(shouldNotify, false); // só 1 leitura parada, precisa de 2
  assert.equal(sample.consecutiveStalls, 1);
});

test("evaluateFreezeSample notifica uma única vez por travamento (não reempilha aviso)", () => {
  let current = { lastFrames: 10, lastBytes: 1_000, lastAdvanceAt: 0, consecutiveStalls: 0, notified: false };
  current = evaluateFreezeSample(current, probe(10, 1_500), 8_000, OPTIONS).sample;
  const confirmado = evaluateFreezeSample(current, probe(10, 2_000), 16_000, OPTIONS);
  assert.equal(confirmado.shouldNotify, true);
  const denovo = evaluateFreezeSample(confirmado.sample, probe(10, 2_500), 20_000, OPTIONS);
  assert.equal(denovo.shouldNotify, false); // já notificado, continua travado
  assert.equal(denovo.sample.notified, true);
});

test("evaluateFreezeSample libera uma notificação nova depois que a track volta a avançar e trava de novo", () => {
  const notified = { lastFrames: 10, lastBytes: 2_000, lastAdvanceAt: 1_000, consecutiveStalls: 3, notified: true };
  const recovered = evaluateFreezeSample(notified, probe(20, 3_000), 9_000, OPTIONS);
  assert.equal(recovered.shouldNotify, false);
  assert.equal(recovered.sample.notified, false);
  assert.equal(recovered.sample.consecutiveStalls, 0);

  let current = recovered.sample;
  current = evaluateFreezeSample(current, probe(20, 3_500), 12_000, OPTIONS).sample;
  const stalledAgain = evaluateFreezeSample(current, probe(20, 4_000), 30_000, OPTIONS);
  assert.equal(stalledAgain.shouldNotify, true);
});

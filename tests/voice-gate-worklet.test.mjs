import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { VOICE_GATE, VOICE_GATE_WORKLET_NAME, VOICE_GATE_WORKLET_SOURCE, autoGateThreshold, histogramBin, noiseFloorFromHistogram } from "../frontend/app/room-client/voice-gate-worklet.ts";

// Executa a MESMA string que vai para o AudioWorklet do gate de atividade de
// voz (o que decide o que sai do microfone), bloco a bloco de 128 amostras.
const SAMPLE_RATE = 48000;
const BLOCK = 128;
const BLOCK_MS = (BLOCK / SAMPLE_RATE) * 1000;
const LOOKAHEAD = Math.round((VOICE_GATE.lookaheadMs * SAMPLE_RATE) / 1000);

function load(config = { apply: true, auto: true, manualThresholdRms: 0.008 }) {
  let registered = null;
  const messages = [];
  const sandbox = {
    sampleRate: SAMPLE_RATE,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (message) => messages.push(message) }; } },
    registerProcessor: (name, processorClass) => { registered = { name, processorClass }; },
  };
  vm.runInNewContext(VOICE_GATE_WORKLET_SOURCE, sandbox);
  assert.ok(registered, "o processador precisa se registrar");
  const processor = new registered.processorClass({ processorOptions: config });
  const send = (data) => processor.port.onmessage({ data });
  return { name: registered.name, processor, messages, send };
}

// Tom de amplitude constante (rms = amp/√2), em blocos.
function run(processor, blocks, amp, { frequency = 300 } = {}) {
  const output = new Float32Array(blocks * BLOCK);
  let phase = 0;
  for (let block = 0; block < blocks; block++) {
    const input = new Float32Array(BLOCK);
    for (let i = 0; i < BLOCK; i++) { input[i] = amp * Math.sin(phase); phase += (2 * Math.PI * frequency) / SAMPLE_RATE; }
    const out = new Float32Array(BLOCK);
    assert.equal(processor.process([[input]], [[out]]), true);
    output.set(out, block * BLOCK);
  }
  return output;
}

const peak = (samples, from, to) => samples.subarray(from, to).reduce((max, value) => Math.max(max, Math.abs(value)), 0);
const blocksFor = (ms) => Math.ceil(ms / BLOCK_MS);

test("piso por percentil 10 × 1,5 num histograma de 0,5 dB e limiar automático = piso × 3", () => {
  assert.equal(histogramBin(1), 239);
  assert.equal(histogramBin(1e-7), 0, "abaixo de −120 dB vai pro primeiro bin");
  assert.equal(histogramBin(0.001), 120, "−60 dB");
  const histogram = new Float64Array(VOICE_GATE.histogramBins);
  histogram[histogramBin(0.001)] = 10; // 10% no ruído
  histogram[histogramBin(0.05)] = 90; // 90% de fala
  assert.ok(Math.abs(noiseFloorFromHistogram(histogram, 100, VOICE_GATE.minThresholdRms, VOICE_GATE.maxThresholdRms) - 0.001 * 1.5) < 1e-9);
  assert.equal(noiseFloorFromHistogram(histogram, 0, 0.000003, 0.04), 0.04, "sem amostra, o piso não abre nada");
  const silent = new Float64Array(VOICE_GATE.histogramBins); silent[0] = 50;
  assert.ok(Math.abs(noiseFloorFromHistogram(silent, 50, 0.000003, 0.04) - 1.5e-6) < 1e-12, "bin mais baixo (−120 dB) × 1,5");
  assert.equal(noiseFloorFromHistogram(silent, 50, 0.003, 0.04), 0.001, "piso limitado a minRms/3");
  const loud = new Float64Array(VOICE_GATE.histogramBins); loud[239] = 50;
  assert.equal(noiseFloorFromHistogram(loud, 50, 0.000003, 0.04), 0.04, "e a maxRms");
  assert.equal(autoGateThreshold(0.001), 0.003);
  assert.equal(autoGateThreshold(0), VOICE_GATE.minThresholdRms);
  assert.equal(autoGateThreshold(1), VOICE_GATE.maxThresholdRms);
});

test("as constantes do gate seguem a especificação", () => {
  assert.deepEqual({ ...VOICE_GATE }, { blockSize: 128, rmsBlocks: 4, histogramBins: 240, floorWindowS: 2, minThresholdRms: 0.000003, maxThresholdRms: 0.04, seedS: 0.3, closeRatio: 0.7, closeHoldMs: 180, lookaheadMs: 10, attackMs: 5, releaseMs: 20, reportsPerSecond: 15 });
});

test("semente: nos primeiros 0,3 s o gate fica aberto; depois, só ruído fecha", () => {
  const { name, processor } = load();
  assert.equal(name, VOICE_GATE_WORKLET_NAME);
  const out = run(processor, blocksFor(1000), 0.001);
  assert.ok(peak(out, LOOKAHEAD, 100 * BLOCK) > 0.0009, "ruído passa durante a semente");
  assert.ok(peak(out, blocksFor(500) * BLOCK, out.length) < 1e-5, "depois da semente o ruído fica mudo");
  assert.ok(processor.threshold > processor.floor * 2.9 && processor.threshold < processor.floor * 3.1, "limiar automático = piso × 3");
});

test("abre na hora com o áudio atrasado 10 ms (a sílaba não perde o começo)", () => {
  const { processor } = load();
  run(processor, blocksFor(1000), 0.001);
  const out = run(processor, 20, 0.1);
  assert.ok(peak(out, 0, LOOKAHEAD) < 0.01, "os primeiros 10 ms ainda são o ruído atrasado");
  // ataque linear de 5 ms: o começo da fala (já atrasado) sai quase inteiro
  const attack = Math.round((VOICE_GATE.attackMs * SAMPLE_RATE) / 1000);
  assert.ok(peak(out, LOOKAHEAD + attack, LOOKAHEAD + attack + 200) > 0.09, "gate aberto antes da sílaba sair");
});

test("fecha depois de 180 ms abaixo de 0,7 × limiar; entre 0,7× e 1× não fecha", () => {
  const { processor } = load({ apply: true, auto: false, manualThresholdRms: 0.01 });
  run(processor, blocksFor(400), 0.0001); // semente
  run(processor, 10, 0.1); // abre
  // rms entre 0,7× e 1× do limiar (0,0085 de rms) por 1 s: o contador de silêncio zera, segue aberto
  const between = run(processor, blocksFor(1000), 0.0085 * Math.SQRT2);
  assert.equal(processor.open, true);
  assert.ok(peak(between, between.length - 2000, between.length) > 0.011);
  // abaixo de 0,7×: 150 ms ainda aberto, 250 ms fechado
  const quiet = run(processor, blocksFor(150), 0.003);
  assert.equal(processor.open, true);
  assert.ok(peak(quiet, quiet.length - 500, quiet.length) > 0.0028);
  run(processor, blocksFor(100), 0.003);
  assert.equal(processor.open, false);
  // release exponencial de 20 ms: 100 ms depois de fechar já está mudo
  const released = run(processor, blocksFor(100), 0.003);
  assert.ok(peak(released, released.length - 500, released.length) < 0.003 * 0.01);
});

test("configuração manual, gate desligado (apply = false) e reset da semente", () => {
  const { processor, send } = load({ apply: true, auto: true, manualThresholdRms: 0.008 });
  run(processor, blocksFor(1000), 0.001);
  send({ type: "config", apply: true, auto: false, manualThresholdRms: 0.02 });
  run(processor, 2, 0.001);
  assert.equal(processor.threshold, 0.02);
  // sem aplicar, o áudio passa e o gate continua medindo (o medidor da UI segue funcionando)
  send({ type: "config", apply: false, auto: false, manualThresholdRms: 0.02 });
  const passthrough = run(processor, blocksFor(100), 0.001);
  assert.ok(peak(passthrough, passthrough.length - 500, passthrough.length) > 0.0009);
  // reset: piso zerado e semente de volta (ao trocar de supressor)
  send({ type: "config", apply: true, auto: true, manualThresholdRms: 0.02 });
  run(processor, blocksFor(500), 0.001);
  send("reset");
  assert.equal(processor.seedLeft, VOICE_GATE.seedS);
  const seeded = run(processor, blocksFor(200), 0.001);
  assert.ok(peak(seeded, seeded.length - 500, seeded.length) > 0.0009, "aberto de novo durante a semente");
});

test("amostra não finita vira 0 e é avisada; relatórios ~15 por segundo; dispose encerra", () => {
  const { processor, messages, send } = load();
  const input = new Float32Array(BLOCK).fill(0.01);
  input[3] = Number.NaN; input[7] = Number.POSITIVE_INFINITY;
  const out = new Float32Array(BLOCK);
  processor.process([[input]], [[out]]);
  assert.ok(out.every(Number.isFinite));
  run(processor, blocksFor(1000) - 1, 0.001);
  const levels = messages.filter((message) => message.type === "level");
  assert.ok(levels.length >= 14 && levels.length <= 16, `${levels.length} relatórios em 1 s`);
  assert.deepEqual(Object.keys(levels[0]).sort(), ["floorRms", "rms", "thresholdRms", "type"]);
  assert.ok(messages.some((message) => message.type === "non-finite"));
  send("dispose");
  assert.equal(processor.process([[new Float32Array(BLOCK)]], [[new Float32Array(BLOCK)]]), false);
});

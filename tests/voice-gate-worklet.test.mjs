import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { VOICE_GATE_WORKLET_NAME, VOICE_GATE_WORKLET_SOURCE } from "../app/room-client/voice-gate-worklet.ts";
import { voiceGateParams } from "../app/voice-settings.ts";

// Executa a MESMA string que vai para o AudioWorklet (não uma reimplementação)
// num sandbox com os globais mínimos do AudioWorkletGlobalScope.
const SAMPLE_RATE = 48000;
const BLOCK = 128;

function loadGate(params) {
  let registered = null;
  const sandbox = {
    sampleRate: SAMPLE_RATE,
    AudioWorkletProcessor: class { constructor() { this.port = { messages: [], postMessage(message) { this.messages.push(message); } }; } },
    registerProcessor: (name, processorClass) => { registered = { name, processorClass }; },
  };
  vm.runInNewContext(VOICE_GATE_WORKLET_SOURCE, sandbox);
  assert.ok(registered, "o processador precisa se registrar");
  return { name: registered.name, gate: new registered.processorClass({ processorOptions: params }) };
}

// Alimenta `blocks` blocos de 128 amostras gerados por signal(índiceGlobal) e devolve entrada e saída concatenadas.
function run(gate, signal, blocks, start = 0) {
  const input = new Float32Array(blocks * BLOCK);
  const output = new Float32Array(blocks * BLOCK);
  for (let block = 0; block < blocks; block++) {
    const inBlock = new Float32Array(BLOCK);
    for (let i = 0; i < BLOCK; i++) inBlock[i] = signal(start + block * BLOCK + i);
    const outBlock = new Float32Array(BLOCK);
    gate.process([[inBlock]], [[outBlock]]);
    input.set(inBlock, block * BLOCK);
    output.set(outBlock, block * BLOCK);
  }
  return { input, output };
}

const dbToAmplitude = (db) => Math.pow(10, db / 20);
// Senoide de 200 Hz com RMS no nível pedido (dBFS) — "voz" estável.
const tone = (rmsDb) => (index) => Math.SQRT2 * dbToAmplitude(rmsDb) * Math.sin((2 * Math.PI * 200 * index) / SAMPLE_RATE);
const blocksFor = (ms) => Math.ceil((ms * SAMPLE_RATE) / 1000 / BLOCK);
const aggressive = voiceGateParams("strong", "aggressive");
const lookaheadSamples = Math.round((aggressive.lookaheadMs * SAMPLE_RATE) / 1000);

test("registra o processador com o nome que o room-client usa", () => {
  assert.equal(loadGate(aggressive).name, VOICE_GATE_WORKLET_NAME);
});

test("ruído abaixo do limiar sai atenuado no piso, nunca em silêncio digital", () => {
  const { gate } = loadGate(aggressive);
  const { input, output } = run(gate, tone(aggressive.openDb - 15), blocksFor(500));
  assert.equal(gate.open, false);
  assert.equal(gate.gain, aggressive.floor);
  assert.ok(aggressive.floor > 0);
  // depois do lookahead, saída = entrada atrasada × piso
  for (let i = lookaheadSamples + 1000; i < output.length; i += 97) assert.ok(Math.abs(output[i] - input[i - lookaheadSamples] * aggressive.floor) < 1e-6);
});

test("o começo da fala não é cortado: o lookahead cobre confirmação + ataque", () => {
  const { gate } = loadGate(aggressive);
  const onset = blocksFor(200) * BLOCK;
  const speech = tone(-20);
  const { input, output } = run(gate, (index) => (index < onset ? 0 : speech(index)), blocksFor(400));
  assert.equal(gate.open, true);
  // Os primeiros 10 ms da sílaba já saem com ganho cheio.
  for (let i = onset + lookaheadSamples; i < onset + lookaheadSamples + 480; i++) assert.ok(Math.abs(output[i] - input[i - lookaheadSamples]) < 1e-6, `amostra ${i - onset - lookaheadSamples} da sílaba atenuada`);
});

test("um clique curto (~5 ms) não abre o gate no nível agressivo", () => {
  const { gate } = loadGate(aggressive);
  const clickStart = blocksFor(100) * BLOCK;
  const click = tone(-10);
  run(gate, (index) => (index >= clickStart && index < clickStart + 2 * BLOCK ? click(index) : 0), blocksFor(300));
  assert.equal(gate.port.messages.length, 0, "o gate não pode ter aberto");
  assert.equal(gate.gain, aggressive.floor);
});

test("pausa curta entre palavras não fecha o gate (hold), e ele fecha com release até o piso depois", () => {
  const { gate } = loadGate(aggressive);
  const speech = tone(-20);
  let cursor = 0;
  cursor += run(gate, speech, blocksFor(300), cursor).output.length;
  assert.equal(gate.open, true);
  cursor += run(gate, () => 0, blocksFor(aggressive.holdMs - 50), cursor).output.length;
  assert.equal(gate.open, true, "uma pausa menor que o hold não pode fechar o gate");
  assert.equal(gate.gain, 1);
  cursor += run(gate, () => 0, blocksFor(100), cursor).output.length;
  assert.equal(gate.open, false);
  run(gate, () => 0, blocksFor(aggressive.releaseMs + 10), cursor);
  assert.equal(gate.gain, aggressive.floor);
  assert.deepEqual(gate.port.messages, [true, false], "só posta nas transições");
});

test("histerese: nível entre fechamento e abertura mantém aberto, mas não abre sozinho", () => {
  const between = tone(aggressive.openDb - 3);
  const closed = loadGate(aggressive).gate;
  run(closed, between, blocksFor(500));
  assert.equal(closed.open, false);

  const opened = loadGate(aggressive).gate;
  const speech = tone(-20);
  run(opened, speech, blocksFor(100));
  run(opened, between, blocksFor(1000), blocksFor(100) * BLOCK);
  assert.equal(opened.open, true, "fim de palavra/consoante baixa não pode derrubar o gate no meio da frase");
});

test("sem entrada conectada o processador continua vivo e emite silêncio", () => {
  const { gate } = loadGate(voiceGateParams("balanced", "aggressive"));
  const output = new Float32Array(BLOCK).fill(1);
  assert.equal(gate.process([[]], [[output]]), true);
  assert.ok(output.every((sample) => sample === 0));
});

// Fala contínua em nível baixo-normal depois do compressor (-35 dBFS RMS nas
// sílabas), com envelope silábico de 4 Hz e pausas de 150 ms entre palavras:
// depois de abrir, o gate não pode modular a voz em nenhum dos três níveis.
test("fala contínua em nível de fala baixa passa intacta: o gate não modula a voz", () => {
  for (const level of ["gentle", "medium", "aggressive"]) {
    const params = voiceGateParams("strong", level);
    const { gate } = loadGate(params);
    const lookahead = Math.round((params.lookaheadMs * SAMPLE_RATE) / 1000);
    const wordSamples = 0.6 * SAMPLE_RATE, pauseSamples = 0.15 * SAMPLE_RATE;
    const speech = (index) => {
      const inWord = index % (wordSamples + pauseSamples);
      if (inWord >= wordSamples) return 0;
      const syllable = 0.35 + 0.65 * Math.abs(Math.sin((Math.PI * 4 * index) / SAMPLE_RATE));
      return Math.SQRT2 * dbToAmplitude(-35) * syllable * Math.sin((2 * Math.PI * 180 * index) / SAMPLE_RATE);
    };
    const { input, output } = run(gate, speech, blocksFor(3000));
    assert.deepEqual(gate.port.messages, [true], `${level}: o gate fechou no meio da fala`);
    const opened = blocksFor(30) * BLOCK;
    for (let i = opened + lookahead; i < output.length; i++) assert.ok(Math.abs(output[i] - input[i - lookahead]) < 1e-6, `${level}: amostra ${i} atenuada`);
  }
});

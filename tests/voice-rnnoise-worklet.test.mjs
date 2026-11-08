import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { RNNOISE_FRAME, RNNOISE_PREFILL, VOICE_RNNOISE_WORKLET_NAME, VOICE_RNNOISE_WORKLET_SOURCE, voiceRnnoiseLatencySamples } from "../frontend/app/room-client/voice-rnnoise-worklet.ts";
import { NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB, VOICE_ACTIVITY, VOICE_VAD_FLOOR_DB, VOICE_VAD_LOOKAHEAD_FRAMES, dryMixGain, voiceVadGateParams } from "../frontend/app/voice-settings.ts";

// Executa a MESMA string que vai para o AudioWorklet do supressor, com o
// WASM REAL do RNNoise do pacote instalado — se uma atualização do pacote
// mudar a API do WASM ou o tamanho do quadro, estes testes quebram antes da
// chamada.
const SAMPLE_RATE = 48000;
const BLOCK = 128;
const wasmFile = readFileSync(new URL("../frontend/node_modules/@sapphi-red/web-noise-suppressor/dist/rnnoise.wasm", import.meta.url));
const wasmBinary = wasmFile.buffer.slice(wasmFile.byteOffset, wasmFile.byteOffset + wasmFile.byteLength);

function load(params, binary = wasmBinary) {
  let registered = null;
  const messages = [];
  const sandbox = {
    sampleRate: SAMPLE_RATE,
    WebAssembly,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (message) => messages.push(message) }; } },
    registerProcessor: (name, processorClass) => { registered = { name, processorClass }; },
  };
  vm.runInNewContext(VOICE_RNNOISE_WORKLET_SOURCE, sandbox);
  assert.ok(registered, "o processador precisa se registrar");
  return { name: registered.name, processor: new registered.processorClass({ processorOptions: { wasmBinary: binary, ...params } }), messages };
}

const params = (profile, overrides = {}) => ({ dryGain: dryMixGain(profile), vad: VOICE_ACTIVITY, gate: voiceVadGateParams(profile, "aggressive"), lookaheadFrames: VOICE_VAD_LOOKAHEAD_FRAMES, ...overrides });

function run(processor, input) {
  const output = new Float32Array(input.length);
  for (let start = 0; start + BLOCK <= input.length; start += BLOCK) {
    const out = new Float32Array(BLOCK);
    assert.equal(processor.process([[input.subarray(start, start + BLOCK)]], [[out]]), true);
    output.set(out, start);
  }
  return output;
}

// Vogal sintética (f0 com vibrato, 3 formantes, envelope de 4 Hz) — o RNNoise a reconhece como voz.
function vowel(length) {
  const input = new Float32Array(length);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    const f0 = 130 + 25 * Math.sin(2 * Math.PI * 3 * t);
    phase += (2 * Math.PI * f0) / SAMPLE_RATE;
    let sample = 0;
    for (let harmonic = 1; harmonic * f0 < 20000 && harmonic <= 40; harmonic++) {
      const f = harmonic * f0;
      const formants = Math.exp(-((f - 700) ** 2) / (2 * 300 ** 2)) + 0.6 * Math.exp(-((f - 1200) ** 2) / (2 * 400 ** 2)) + 0.3 * Math.exp(-((f - 2600) ** 2) / (2 * 500 ** 2)) + 0.05;
      sample += (formants * Math.sin(harmonic * phase)) / Math.sqrt(harmonic);
    }
    input[i] = 0.08 * sample * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t));
  }
  return input;
}

function whiteNoise(length, amplitude) {
  let seed = 1;
  return Float32Array.from({ length }, () => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed / 1073741824 - 1) * amplitude; });
}

// O mesmo passa-altas de DC que o RNNoise aplica por dentro (denoise.c).
function dcFilter(input) {
  const output = new Float32Array(input.length);
  let z1 = 0, z2 = 0;
  for (let i = 0; i < input.length; i++) { const x = input[i]; const y = x + z1; z1 = z2 - 2 * x + 1.99599 * y; z2 = x - 0.996 * y; output[i] = y; }
  return output;
}

const rms = (signal, from = 0, to = signal.length, offset = 0) => { let sum = 0; for (let i = from; i < to; i++) sum += signal[i + offset] ** 2; return Math.sqrt(sum / (to - from)); };
const db = (ratio) => 20 * Math.log10(ratio);

test("registra o processador com o nome que a cadeia usa", () => {
  assert.equal(load(params("balanced")).name, VOICE_RNNOISE_WORKLET_NAME);
});

test("latência declarada é exata: seco puro sai atrasado voiceRnnoiseLatencySamples amostras", () => {
  assert.equal(voiceRnnoiseLatencySamples(0), RNNOISE_PREFILL + RNNOISE_FRAME);
  for (const lookaheadFrames of [0, 1, 2]) {
    const { processor } = load(params("balanced", { dryGain: 1, gate: null, lookaheadFrames }));
    const input = vowel(SAMPLE_RATE);
    const output = run(processor, input);
    const latency = voiceRnnoiseLatencySamples(lookaheadFrames);
    const reference = dcFilter(input);
    let error = 0;
    for (let i = 0; i + latency < input.length; i++) error = Math.max(error, Math.abs(output[i + latency] - reference[i]));
    assert.ok(error < 1e-5, `lookahead ${lookaheadFrames}: erro máximo ${error}`);
  }
});

test("molhado e seco saem alinhados (o limite de atenuação não vira filtro pente)", () => {
  const length = SAMPLE_RATE * 2;
  const input = vowel(length);
  const reference = dcFilter(input);
  const { processor } = load(params("balanced", { dryGain: 0, gate: null }));
  const output = run(processor, input);
  const residualDb = (lag) => { let error = 0, energy = 0; for (let i = SAMPLE_RATE / 2; i < length - 2400; i++) { error += (output[i + lag] - reference[i]) ** 2; energy += output[i + lag] ** 2; } return 10 * Math.log10(error / energy); };
  let bestLag = 0, bestResidual = Infinity;
  for (let lag = 400; lag <= 2000; lag++) { const residual = residualDb(lag); if (residual < bestResidual) { bestResidual = residual; bestLag = lag; } }
  assert.equal(bestLag, voiceRnnoiseLatencySamples(VOICE_VAD_LOOKAHEAD_FRAMES));
  assert.ok(bestResidual < -30, `resíduo molhado×seco ${bestResidual.toFixed(1)} dB`);
});

test("voz contínua passa com ganho unitário nos dois perfis (nada de abafar)", () => {
  const input = vowel(SAMPLE_RATE * 2);
  for (const profile of ["balanced", "strong"]) {
    const { processor, messages } = load(params(profile));
    const gainDb = db(rms(run(processor, input), SAMPLE_RATE / 2) / rms(input, SAMPLE_RATE / 2));
    assert.ok(Math.abs(gainDb) < 0.5, `${profile}: ${gainDb.toFixed(2)} dB`);
    assert.deepEqual(messages, [true], `${profile}: o VAD tem que abrir uma vez e ficar aberto`);
  }
});

test("gate por VAD: começo da sílaba não é cortado e a pausa cai até o piso", () => {
  const length = SAMPLE_RATE * 3;
  const speech = vowel(length);
  const hiss = whiteNoise(length, 0.0005);
  const input = new Float32Array(length);
  for (let i = 0; i < length; i++) { const t = i / SAMPLE_RATE; input[i] = hiss[i] + ((t >= 0.5 && t < 1) || (t >= 1.8 && t < 2.3) ? speech[i] : 0); }
  const { processor, messages } = load(params("strong"));
  const output = run(processor, input);
  const latency = voiceRnnoiseLatencySamples(VOICE_VAD_LOOKAHEAD_FRAMES);
  const segmentDb = (from, to) => db(rms(output, from * SAMPLE_RATE, to * SAMPLE_RATE, latency) / rms(input, from * SAMPLE_RATE, to * SAMPLE_RATE));
  for (const onset of [0.5, 1.8]) {
    assert.ok(segmentDb(onset, onset + 0.02) > -1, `primeiros 20 ms da sílaba em ${onset} s: ${segmentDb(onset, onset + 0.02).toFixed(1)} dB`);
    assert.ok(segmentDb(onset + 0.02, onset + 0.5) > -1, `sílaba em ${onset} s cortada`);
  }
  assert.ok(segmentDb(1.4, 1.7) < VOICE_VAD_FLOOR_DB.strong.aggressive + 3, `pausa: ${segmentDb(1.4, 1.7).toFixed(1)} dB`);
  assert.deepEqual(messages, [true, false, true, false]);
});

test("limite de atenuação: Padrão 18 dB, Forte 50 dB (bancada de 2026-10-29); Desligado sem supressor", () => {
  assert.equal(NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.balanced, 18);
  assert.equal(NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.strong, 50);
  assert.equal(dryMixGain("light"), null);
  assert.equal(voiceVadGateParams("light", "aggressive"), null);
  assert.ok(Math.abs(db(dryMixGain("balanced")) + 18) < 1e-9);
});

test("ruído sem voz: o Forte atenua bem mais que o Padrão, e nenhum zera (piso nunca é mudo)", () => {
  const input = whiteNoise(SAMPLE_RATE * 3, 0.01);
  const attenuation = Object.fromEntries(["balanced", "strong"].map((profile) => { const { processor } = load(params(profile)); return [profile, -db(rms(run(processor, input), SAMPLE_RATE) / rms(input, SAMPLE_RATE))]; }));
  assert.ok(attenuation.balanced >= 9, `Padrão: ${attenuation.balanced.toFixed(1)} dB`);
  assert.ok(attenuation.strong >= attenuation.balanced + 10, `Forte: ${attenuation.strong.toFixed(1)} dB`);
  assert.ok(Number.isFinite(attenuation.strong) && attenuation.strong < 60);
});

test("sem entrada emite silêncio e continua vivo; destroy encerra o processador", () => {
  const { processor } = load(params("balanced"));
  const output = new Float32Array(BLOCK).fill(1);
  assert.equal(processor.process([[]], [[output]]), true);
  assert.ok(output.every((sample) => sample === 0));
  processor.port.onmessage({ data: "destroy" });
  assert.equal(processor.process([[new Float32Array(BLOCK)]], [[new Float32Array(BLOCK)]]), false);
});

test("WASM inválido não trava em silêncio mudo: avisa a thread principal", async () => {
  const { processor, messages } = load(params("balanced"), new Uint8Array([0, 97, 115, 109, 9, 9, 9, 9]).buffer);
  const output = new Float32Array(BLOCK).fill(1);
  assert.equal(processor.process([[new Float32Array(BLOCK)]], [[output]]), true);
  assert.ok(output.every((sample) => sample === 0));
  for (let attempt = 0; attempt < 50 && messages.length === 0; attempt++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(messages.length, 1);
  assert.match(messages[0].error, /\S/);
});

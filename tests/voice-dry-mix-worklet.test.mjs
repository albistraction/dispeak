import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { VOICE_DRY_MIX_WORKLET_NAME, VOICE_DRY_MIX_WORKLET_SOURCE } from "../app/room-client/voice-dry-mix-worklet.ts";
import { NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB, RNNOISE_DC_FILTER, RNNOISE_LATENCY_SAMPLES, dryMixGain } from "../app/voice-settings.ts";

// Executa a MESMA string que vai para o AudioWorklet do limite de atenuação.
const SAMPLE_RATE = 48000;
const BLOCK = 128;

function loadMix(params) {
  let registered = null;
  const sandbox = {
    sampleRate: SAMPLE_RATE,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage() {} }; } },
    registerProcessor: (name, processorClass) => { registered = { name, processorClass }; },
  };
  vm.runInNewContext(VOICE_DRY_MIX_WORKLET_SOURCE, sandbox);
  assert.ok(registered, "o processador precisa se registrar");
  return { name: registered.name, mix: new registered.processorClass({ processorOptions: params }) };
}

function runMix(mix, wet, dry) {
  const output = new Float32Array(dry.length);
  for (let start = 0; start + BLOCK <= dry.length; start += BLOCK) {
    const out = new Float32Array(BLOCK);
    mix.process([[wet.subarray(start, start + BLOCK)], [dry.subarray(start, start + BLOCK)]], [[out]]);
    output.set(out, start);
  }
  return output;
}

// O mesmo biquad de DC que o RNNoise aplica por dentro (denoise.c).
function dcFilter(input) {
  const output = new Float32Array(input.length);
  let z1 = 0, z2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i]; const y = x + z1;
    z1 = z2 + RNNOISE_DC_FILTER.b1 * x - RNNOISE_DC_FILTER.a1 * y;
    z2 = RNNOISE_DC_FILTER.b2 * x - RNNOISE_DC_FILTER.a2 * y;
    output[i] = y;
  }
  return output;
}

function delayed(input, samples) {
  const output = new Float32Array(input.length);
  output.set(input.subarray(0, input.length - samples), samples);
  return output;
}

const rms = (signal, from) => { let sum = 0; for (let i = from; i < signal.length; i++) sum += signal[i] * signal[i]; return Math.sqrt(sum / (signal.length - from)); };
const sine = (frequency, length) => Float32Array.from({ length }, (_, i) => 0.25 * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE));
const FREQUENCIES = [100, 150, 200, 300, 500, 700, 1000, 1500, 2000, 3000, 4000, 6000, 8000, 10000, 12000, 16000, 20000];

// "Supressor perfeito" deixando a fala passar inteira: molhado = seco filtrado
// e atrasado exatamente a latência do RNNoise. Resposta da mistura por
// frequência, em dB, relativa ao molhado.
function mixResponseDb(delaySamples, profile) {
  return FREQUENCIES.map((frequency) => {
    const dry = sine(frequency, SAMPLE_RATE / 2);
    const wet = delayed(dcFilter(dry), RNNOISE_LATENCY_SAMPLES);
    const { mix } = loadMix({ dryGain: dryMixGain(profile), delaySamples, dcFilter: RNNOISE_DC_FILTER });
    const output = runMix(mix, wet, dry);
    const from = RNNOISE_LATENCY_SAMPLES + 4800;
    return 20 * Math.log10(rms(output, from) / rms(wet, from));
  });
}

test("registra o processador com o nome que o room-client usa", () => {
  assert.equal(loadMix({ dryGain: 0.1, delaySamples: 10, dcFilter: null }).name, VOICE_DRY_MIX_WORKLET_NAME);
});

test("limite de atenuação: 18 dB no Padrão, 30 dB no Forte, nenhum no Desligado", () => {
  assert.equal(NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.balanced, 18);
  assert.equal(NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.strong, 30);
  assert.equal(dryMixGain("light"), null);
  assert.ok(Math.abs(20 * Math.log10(dryMixGain("balanced")) + 18) < 1e-9);
  assert.ok(Math.abs(20 * Math.log10(dryMixGain("strong")) + 30) < 1e-9);
});

test("seco alinhado não vira filtro pente: resposta plana (±0,5 dB) de 100 Hz a 20 kHz", () => {
  for (const profile of ["balanced", "strong"]) {
    const response = mixResponseDb(RNNOISE_LATENCY_SAMPLES, profile);
    response.forEach((db, index) => assert.ok(Math.abs(db) <= 0.5, `${profile}: ${FREQUENCIES[index]} Hz saiu ${db.toFixed(2)} dB`));
  }
});

test("o teste é sensível: seco atrasado só 480 amostras (10 ms) gera pente audível", () => {
  const response = mixResponseDb(480, "balanced");
  const ripple = Math.max(...response) - Math.min(...response);
  assert.ok(ripple > 1.5, `esperava ondulação > 1,5 dB, veio ${ripple.toFixed(2)} dB`);
});

test("ruído que o supressor removeu inteiro volta exatamente no limite de atenuação", () => {
  for (const profile of ["balanced", "strong"]) {
    const dry = sine(1000, SAMPLE_RATE / 4);
    const { mix } = loadMix({ dryGain: dryMixGain(profile), delaySamples: RNNOISE_LATENCY_SAMPLES, dcFilter: RNNOISE_DC_FILTER });
    const output = runMix(mix, new Float32Array(dry.length), dry);
    const from = RNNOISE_LATENCY_SAMPLES + 2400;
    const attenuationDb = 20 * Math.log10(rms(output, from) / rms(dry, from));
    assert.ok(Math.abs(attenuationDb + NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB[profile]) < 0.1, `${profile}: ${attenuationDb.toFixed(2)} dB`);
  }
});

test("sem entrada conectada o processador continua vivo e emite silêncio", () => {
  const { mix } = loadMix({ dryGain: 0.1, delaySamples: RNNOISE_LATENCY_SAMPLES, dcFilter: RNNOISE_DC_FILTER });
  const output = new Float32Array(BLOCK).fill(1);
  assert.equal(mix.process([[], []], [[output]]), true);
  assert.ok(output.every((sample) => sample === 0));
});

// Mede a latência do RnnoiseWorkletNode REAL (worklet + WASM do pacote
// instalado) por correlação cruzada com uma vogal sintética — se o pacote
// mudar o buffer interno numa atualização, este teste quebra antes do pente
// chegar na chamada.
test("RNNOISE_LATENCY_SAMPLES bate com a latência medida do worklet do pacote", async () => {
  const packageDir = fileURLToPath(new URL("../node_modules/@sapphi-red/web-noise-suppressor/dist/", import.meta.url));
  let Processor = null;
  globalThis.sampleRate = SAMPLE_RATE;
  globalThis.__dirname = packageDir; // o loader do Emscripten detecta Node e quer __dirname
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = { addEventListener() {}, postMessage() {} }; } };
  globalThis.registerProcessor = (_name, processorClass) => { Processor = processorClass; };
  await import(pathToFileURL(`${packageDir}rnnoise/workletProcessor.js`).href);
  const wasm = readFileSync(`${packageDir}rnnoise.wasm`);
  const processor = new Processor({ processorOptions: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength), maxChannels: 1 } });
  for (let attempt = 0; attempt < 100 && !processor.processor; attempt++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(processor.processor, "o WASM do RNNoise não carregou");

  const length = SAMPLE_RATE * 3;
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
  const output = new Float32Array(length);
  for (let start = 0; start + BLOCK <= length; start += BLOCK) {
    const out = new Float32Array(BLOCK);
    processor.process([[input.subarray(start, start + BLOCK)]], [[out]]);
    output.set(out, start);
  }
  const from = SAMPLE_RATE;
  const reference = dcFilter(input);
  const residualDb = (lag) => {
    let error = 0, energy = 0;
    for (let i = from; i < length - 1200; i++) { const wet = output[i + lag]; error += (wet - reference[i]) ** 2; energy += wet * wet; }
    return 10 * Math.log10(error / energy);
  };
  let bestLag = 0, bestResidual = Infinity;
  for (let lag = 400; lag <= 1100; lag += 1) { const residual = residualDb(lag); if (residual < bestResidual) { bestResidual = residual; bestLag = lag; } }
  assert.equal(bestLag, RNNOISE_LATENCY_SAMPLES, `latência medida: ${bestLag} amostras`);
  assert.ok(bestResidual < -30, `molhado e seco alinhados deviam bater (resíduo ${bestResidual.toFixed(1)} dB)`);
});

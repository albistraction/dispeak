import assert from "node:assert/strict";
import test from "node:test";
import { FRAME, SAMPLE_RATE, align, classifyFrames, decodeWav, dropouts, encodeWav, estimateDelay, noiseReduction, speechDistortion } from "../frontend/scripts/voice-bench-metrics.mjs";

// Métricas puras da bancada de voz (scripts/voice-bench.mjs). A bancada em
// si precisa de navegador e fica fora do npm test; as contas são travadas aqui.

function random(seed) { return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }; }

// "Fala" sintética: rajadas de 300 ms de tom + harmônicos com pausas de 200 ms.
function fakeSpeech(seconds = 3, amplitude = 0.2) {
  const out = new Float32Array(seconds * SAMPLE_RATE);
  for (let i = 0; i < out.length; i++) {
    const inBurst = (i % (SAMPLE_RATE / 2)) < 0.3 * SAMPLE_RATE;
    if (inBurst) out[i] = amplitude * (Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE) + 0.5 * Math.sin((2 * Math.PI * 1760 * i) / SAMPLE_RATE) + 0.3 * Math.sin((2 * Math.PI * 5200 * i) / SAMPLE_RATE));
  }
  return out;
}
const whiteNoise = (length, amplitude, seed = 7) => { const rand = random(seed); return Float32Array.from({ length }, () => (rand() * 2 - 1) * amplitude); };
const add = (a, b) => Float32Array.from(a, (value, i) => value + b[i]);
const scale = (a, gain) => Float32Array.from(a, (value) => value * gain);

test("estimateDelay acha o atraso exato da cadeia", () => {
  const input = add(fakeSpeech(2), whiteNoise(2 * SAMPLE_RATE, 0.01));
  const delayed = new Float32Array(input.length);
  delayed.set(input.subarray(0, input.length - 1952), 1952);
  assert.equal(estimateDelay(input, delayed), 1952);
  assert.equal(align(delayed, 1952, 100)[10], input[10]);
});

test("dropouts: saída idêntica (com ganho) não tem corte; um buraco de 100 ms vira 1 corte", () => {
  const clean = fakeSpeech();
  assert.deepEqual(dropouts(clean, scale(clean, 2)).count, 0);
  assert.ok(Math.abs(dropouts(clean, scale(clean, 2)).gainDb - 6.02) < 0.05);
  const holed = new Float32Array(clean);
  holed.fill(0, 0.05 * SAMPLE_RATE, 0.15 * SAMPLE_RATE);
  const result = dropouts(clean, holed);
  assert.equal(result.count, 1);
  assert.equal(result.totalMs, 100);
  // Buraco curto (20 ms) fica abaixo do mínimo de 30 ms.
  const short = new Float32Array(clean);
  short.fill(0, 0.05 * SAMPLE_RATE, 0.07 * SAMPLE_RATE);
  assert.equal(dropouts(clean, short).count, 0);
});

test("noiseReduction: redução absoluta e relativa à fala", () => {
  const clean = fakeSpeech();
  const noise = whiteNoise(clean.length, 0.01);
  const input = add(clean, noise);
  const output = add(clean, scale(noise, 0.1)); // −20 dB no ruído, fala intacta
  const result = noiseReduction(clean, input, output);
  assert.ok(Math.abs(result.absoluteDb - 20) < 0.5, `abs ${result.absoluteDb}`);
  assert.ok(result.relativeDb > 19 && result.relativeDb < 21, `rel ${result.relativeDb}`);
  // Ganho de +10 dB em tudo: redução absoluta cai 10 dB, a relativa não muda.
  const boosted = noiseReduction(clean, input, scale(output, Math.pow(10, 10 / 20)));
  assert.ok(Math.abs(boosted.absoluteDb - 10) < 0.5);
  assert.ok(Math.abs(boosted.relativeDb - result.relativeDb) < 0.01);
});

test("speechDistortion: sinal idêntico tem LSD 0; passa-baixas aparece no balanço > 4 kHz", () => {
  const clean = fakeSpeech();
  const same = speechDistortion(clean, clean);
  assert.ok(same.lsdDb < 0.01 && Math.abs(same.highBandDb) < 0.01);
  const muffled = new Float32Array(clean.length);
  let y = 0;
  const a = Math.exp((-2 * Math.PI * 1500) / SAMPLE_RATE);
  for (let i = 0; i < clean.length; i++) { y = (1 - a) * clean[i] + a * y; muffled[i] = y; }
  assert.ok(speechDistortion(clean, muffled).highBandDb < -6);
});

test("classifyFrames separa fala de silêncio real em quadros de 10 ms", () => {
  const { speech, silence } = classifyFrames(fakeSpeech(1));
  assert.equal(FRAME, 480);
  assert.ok(speech.length >= 55 && speech.length <= 62, `fala ${speech.length}`);
  assert.ok(silence.length >= 35, `silêncio ${silence.length}`);
});

test("WAV 16-bit mono ida e volta", () => {
  const signal = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10) * 0.5);
  const { sampleRate, samples } = decodeWav(encodeWav(signal));
  assert.equal(sampleRate, SAMPLE_RATE);
  assert.ok(samples.every((value, i) => Math.abs(value - signal[i]) < 1e-4));
});

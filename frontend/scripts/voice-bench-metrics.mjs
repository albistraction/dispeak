// Métricas puras do scripts/voice-bench.mjs (sem navegador, testadas em
// tests/voice-bench-metrics.test.mjs). Tudo em Float32Array mono a 48 kHz.
export const SAMPLE_RATE = 48000;
export const FRAME = 480; // 10 ms

const EPS = 1e-12;
export const toDb = (power) => 10 * Math.log10(power + EPS);

export function frameEnergies(signal, frame = FRAME) {
  const count = Math.floor(signal.length / frame);
  const energies = new Float64Array(count);
  for (let f = 0; f < count; f++) {
    let sum = 0;
    for (let i = f * frame, end = i + frame; i < end; i++) sum += signal[i] * signal[i];
    energies[f] = sum / frame;
  }
  return energies;
}

// FFT radix-2 in-place (re/im Float64Array, tamanho potência de 2).
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    const wRe = Math.cos(angle), wIm = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let curRe = 1, curIm = 0;
      for (let k = 0; k < size / 2; k++) {
        const a = start + k, b = a + size / 2;
        const tRe = re[b] * curRe - im[b] * curIm, tIm = re[b] * curIm + im[b] * curRe;
        re[b] = re[a] - tRe; im[b] = im[a] - tIm;
        re[a] += tRe; im[a] += tIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe; curRe = nextRe;
      }
    }
  }
}

// Atraso (em amostras, ≥ 0) de `output` em relação a `reference`, por
// correlação cruzada via FFT, procurando em [0, maxLag].
export function estimateDelay(reference, output, maxLag = 9600) {
  const length = Math.min(reference.length, output.length);
  let size = 1;
  while (size < length + maxLag) size <<= 1;
  const aRe = new Float64Array(size), aIm = new Float64Array(size), bRe = new Float64Array(size), bIm = new Float64Array(size);
  for (let i = 0; i < length; i++) { aRe[i] = reference[i]; bRe[i] = output[i]; }
  fft(aRe, aIm); fft(bRe, bIm);
  // conj(A)·B → correlação; IFFT = conj(FFT(conj(X)))/n
  for (let i = 0; i < size; i++) {
    const re = aRe[i] * bRe[i] + aIm[i] * bIm[i];
    const im = aRe[i] * bIm[i] - aIm[i] * bRe[i];
    aRe[i] = re; aIm[i] = -im;
  }
  fft(aRe, aIm);
  let best = 0, bestValue = -Infinity;
  for (let lag = 0; lag <= maxLag; lag++) if (aRe[lag] > bestValue) { bestValue = aRe[lag]; best = lag; }
  return best;
}

export function align(output, delay, length) {
  const aligned = new Float32Array(length);
  aligned.set(output.subarray(delay, Math.min(output.length, delay + length)));
  return aligned;
}

const median = (values) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
const meanPowerDb = (energies, frames) => frames.length ? toDb(frames.reduce((sum, f) => sum + energies[f], 0) / frames.length) : -Infinity;

/**
 * Classifica quadros de 10 ms pela fala limpa (VAD de energia):
 * fala = até 30 dB abaixo do quadro mais forte; silêncio real = 60 dB abaixo.
 */
export function classifyFrames(clean) {
  const energies = frameEnergies(clean);
  const peakDb = toDb(Math.max(...energies));
  const speech = [], silence = [];
  for (let f = 0; f < energies.length; f++) {
    const db = toDb(energies[f]);
    if (db > peakDb - 30) speech.push(f);
    else if (db < peakDb - 60) silence.push(f);
  }
  return { speech, silence, energies };
}

/**
 * Cortes: quadro de fala em que a saída cai mais que `thresholdDb` abaixo da
 * referência limpa (descontado o ganho mediano da cadeia); evento = sequência
 * de ≥ minMs. Com `noise`, só conta fala AUDÍVEL na entrada (quadro da fala
 * limpa acima do ruído daquele quadro): tirar fala que já estava enterrada
 * no ruído não é corte que alguém ouça. Devolve { count, totalMs, gainDb, events }.
 */
export function dropouts(clean, output, { thresholdDb = 10, minMs = 30, frames, noise } = {}) {
  const ref = frameEnergies(clean), out = frameEnergies(output);
  const noiseE = noise ? frameEnergies(noise) : null;
  const speech = (frames ?? classifyFrames(clean).speech).filter((f) => !noiseE || ref[f] >= noiseE[f]);
  const diff = new Map(speech.map((f) => [f, toDb(out[f]) - toDb(ref[f])]));
  const gainDb = median([...diff.values()]);
  const minFrames = Math.ceil((minMs * SAMPLE_RATE) / 1000 / FRAME);
  let count = 0, totalFrames = 0, run = 0, previous = -2;
  const events = [];
  const flush = () => { if (run >= minFrames) { count++; totalFrames += run; events.push({ atMs: ((previous - run) * FRAME * 1000) / SAMPLE_RATE, ms: (run * FRAME * 1000) / SAMPLE_RATE }); } run = 0; };
  for (const f of speech) {
    if (f !== previous + 1) flush();
    previous = f;
    if (diff.get(f) < gainDb - thresholdDb) run++;
    else flush();
  }
  flush();
  return { count, totalMs: (totalFrames * FRAME * 1000) / SAMPLE_RATE, gainDb, events };
}

/**
 * Ruído: nível nos quadros de silêncio real (entrada × saída, dBFS) e a
 * redução RELATIVA à fala (o que o ouvinte percebe depois de qualquer ganho
 * da cadeia): (fala_saída − ruído_saída) − (fala_entrada − ruído_entrada).
 */
export function noiseReduction(clean, input, output) {
  const { speech, silence } = classifyFrames(clean);
  const inE = frameEnergies(input), outE = frameEnergies(output);
  const noiseInDb = meanPowerDb(inE, silence), noiseOutDb = meanPowerDb(outE, silence);
  const speechInDb = meanPowerDb(inE, speech), speechOutDb = meanPowerDb(outE, speech);
  return { noiseInDb, noiseOutDb, speechInDb, speechOutDb, absoluteDb: noiseInDb - noiseOutDb, relativeDb: (speechOutDb - noiseOutDb) - (speechInDb - noiseInDb) };
}

function powerSpectra(signal, frames, size = 1024) {
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  return frames.map((f) => {
    const re = new Float64Array(size), im = new Float64Array(size);
    const start = f * FRAME + FRAME / 2 - size / 2;
    for (let i = 0; i < size; i++) { const index = start + i; re[i] = index >= 0 && index < signal.length ? signal[index] * window[i] : 0; }
    fft(re, im);
    const power = new Float64Array(size / 2);
    for (let k = 0; k < size / 2; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    return power;
  });
}

/**
 * Distorção da fala: distância log-espectral (dB, 100 Hz–12 kHz) entre saída
 * (ganho mediano removido) e referência limpa nos quadros de fala, e o
 * balanço acima de 4 kHz (dB; negativo = abafado).
 */
export function speechDistortion(clean, output, { gainDb = 0, frames } = {}) {
  const speech = (frames ?? classifyFrames(clean).speech).filter((_, index) => index % 2 === 0);
  const size = 1024, binHz = SAMPLE_RATE / size;
  const lo = Math.ceil(100 / binHz), hi = Math.floor(12000 / binHz), split = Math.round(4000 / binHz);
  const scale = Math.pow(10, -gainDb / 10);
  const ref = powerSpectra(clean, speech, size), out = powerSpectra(output, speech, size);
  let lsdSum = 0, refHigh = 0, refAll = 0, outHigh = 0, outAll = 0;
  let counted = 0;
  for (let i = 0; i < speech.length; i++) {
    // Só as bandas onde a fala existe (até 40 dB abaixo do pico do quadro):
    // banda vazia da referência só mediria o ruído, não a distorção da voz.
    let peak = 0;
    for (let k = lo; k <= hi; k++) peak = Math.max(peak, ref[i][k]);
    const floor = peak * 1e-4;
    let sum = 0, bins = 0;
    for (let k = lo; k <= hi; k++) {
      const r = ref[i][k], o = out[i][k] * scale;
      refAll += r; outAll += o;
      if (k >= split) { refHigh += r; outHigh += o; }
      if (r < floor) continue;
      const d = toDb(o + 1e-10) - toDb(r + 1e-10);
      sum += d * d; bins++;
    }
    if (bins) { lsdSum += Math.sqrt(sum / bins); counted++; }
  }
  return { lsdDb: counted ? lsdSum / counted : 0, highBandDb: toDb(outHigh / (outAll + EPS)) - toDb(refHigh / (refAll + EPS)) };
}

// WAV PCM 16-bit mono (leitura e escrita).
export function encodeWav(samples, sampleRate = SAMPLE_RATE) {
  const buffer = Buffer.alloc(44 + samples.length * 2);
  buffer.write("RIFF", 0); buffer.writeUInt32LE(36 + samples.length * 2, 4); buffer.write("WAVE", 8);
  buffer.write("fmt ", 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24); buffer.writeUInt32LE(sampleRate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36); buffer.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buffer;
}

export function decodeWav(buffer) {
  let offset = 12, format = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4), size = buffer.readUInt32LE(offset + 4);
    if (id === "fmt ") format = { channels: buffer.readUInt16LE(offset + 10), sampleRate: buffer.readUInt32LE(offset + 12), bits: buffer.readUInt16LE(offset + 22) };
    if (id === "data") {
      if (!format || format.bits !== 16) throw new Error("WAV precisa ser PCM 16-bit.");
      const frames = Math.floor(size / 2 / format.channels);
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) samples[i] = buffer.readInt16LE(offset + 8 + i * 2 * format.channels) / 32768;
      return { sampleRate: format.sampleRate, samples };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error("WAV sem bloco data.");
}

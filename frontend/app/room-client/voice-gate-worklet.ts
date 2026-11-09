// Gate de atividade de voz do microfone (AudioWorklet próprio, 2026-10-30).
// Fica DEPOIS do supressor escolhido e decide o que sai para a chamada:
// - energia por bloco de 128 amostras (média de x² em todos os canais);
//   rms = raiz da média das 4 últimas energias;
// - piso de ruído: histograma do rms em dB (240 bins de 0,5 dB, −120 a 0 dB)
//   numa janela móvel de 2 s; piso = percentil 10 × 1,5
//   (histogramBin e noiseFloorFromHistogram, abaixo, embutidas na string
//   pelo toString — a mesma função testada, não uma cópia);
// - limiar automático = clamp(piso × 3, 0,000003, 0,04) (autoGateThreshold)
//   ou o manual (sensitivityToGateThreshold em app/voice-activity.ts);
// - "semente": nos primeiros 0,3 s (e depois de reset) o gate fica aberto;
// - abre na hora em que a raiz da energia do bloco atual passa do limiar;
//   conta silêncio só com rms < 0,7 × limiar e fecha depois de 180 ms (entre
//   0,7× e 1× o contador zera);
// - o áudio sai 10 ms atrasado (lookahead): o gate abre antes da sílaba;
// - ganho: ataque linear de 5 ms até 1; release exponencial (20 ms) até 0;
// - amostra não finita vira 0 e é avisada;
// - posta { type: "level", rms, floorRms, thresholdRms } ~15×/s (medidor),
//   só com reportLevels ligado (padrão; a chamada liga só com o medidor aberto).
// Mensagens: { type: "config", apply, auto, manualThresholdRms }, "reset"
// (zera o piso e reinicia a semente — ao trocar fonte/supressor), "dispose"
// e { type: "report", enabled } (liga/desliga os relatórios de nível).
// O processador é executado de verdade em tests/voice-gate-worklet.test.mjs.
// Sem imports de propósito: o teste carrega este arquivo direto no Node.

export const VOICE_GATE = {
  blockSize: 128,
  /** rms = raiz da média das últimas N energias de bloco */
  rmsBlocks: 4,
  histogramBins: 240,
  floorWindowS: 2,
  minThresholdRms: 0.000003,
  maxThresholdRms: 0.04,
  /** Nos primeiros 0,3 s (e depois de reset) o gate fica aberto enquanto o piso se forma. */
  seedS: 0.3,
  /** Só conta silêncio abaixo de 0,7 × limiar; entre 0,7× e 1× o contador zera (histerese). */
  closeRatio: 0.7,
  closeHoldMs: 180,
  lookaheadMs: 10,
  attackMs: 5,
  releaseMs: 20,
  reportsPerSecond: 15,
} as const;

// As três funções abaixo são AUTOCONTIDAS de propósito (nada de fora, nem
// constantes): a string do worklet as embute pelo toString().

/** Limiar automático: piso × 3, limitado a [0,000003, 0,04]. */
export function autoGateThreshold(floorRms: number): number {
  return Math.min(0.04, Math.max(0.000003, floorRms * 3));
}

/** Índice do bin do histograma (0,5 dB de −120 a 0 dB) para um RMS. */
export function histogramBin(rms: number): number {
  const db = 20 * Math.log10(Math.max(1e-6, rms));
  return Math.min(239, Math.max(0, Math.floor((db + 120) * 2)));
}

/** Piso de ruído: percentil 10 do histograma × 1,5, limitado a [minRms/3, maxRms]. Sem amostras = maxRms. */
export function noiseFloorFromHistogram(histogram: ArrayLike<number>, total: number, minRms: number, maxRms: number): number {
  if (!(total > 0)) return maxRms;
  const target = total * 0.1;
  let seen = 0;
  let bin = 0;
  for (; bin < histogram.length; bin++) { seen += histogram[bin]; if (seen >= target) break; }
  const floor = Math.pow(10, (bin / 2 - 120) / 20) * 1.5;
  return Math.min(maxRms, Math.max(minRms / 3, floor));
}

export const VOICE_GATE_WORKLET_NAME = "dispeak-voice-gate";

export type VoiceGateConfig = { apply: boolean; auto: boolean; manualThresholdRms: number; /** Relatórios de nível ~15×/s (padrão ligado). */ reportLevels?: boolean };
export type VoiceGateLevel = { rms: number; floorRms: number; thresholdRms: number };

export const VOICE_GATE_WORKLET_SOURCE = `
const G = ${JSON.stringify(VOICE_GATE)};
const noiseFloorFromHistogram = (${noiseFloorFromHistogram.toString()});
const histogramBin = (${histogramBin.toString()});
const autoGateThreshold = (${autoGateThreshold.toString()});
class ConcordVoiceGateProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const config = (options && options.processorOptions) || {};
    this.apply = config.apply !== false;
    this.auto = config.auto !== false;
    this.manual = typeof config.manualThresholdRms === "number" ? config.manualThresholdRms : 0.008;
    this.reportLevels = config.reportLevels !== false;
    this.blockS = G.blockSize / sampleRate;
    this.windowBlocks = Math.max(1, Math.round(G.floorWindowS / this.blockS));
    this.bins = new Float64Array(G.histogramBins);
    this.window = new Int16Array(this.windowBlocks);
    this.energies = new Float64Array(G.rmsBlocks);
    this.delay = new Float32Array(Math.max(1, Math.round(G.lookaheadMs * sampleRate / 1000)));
    this.attackStep = 1 / Math.max(1, G.attackMs * sampleRate / 1000);
    this.releaseFactor = Math.exp(-1 / (G.releaseMs * sampleRate / 1000));
    this.reportEvery = Math.max(1, Math.round(sampleRate / G.reportsPerSecond));
    this.sinceReport = 0;
    this.nonFinite = false;
    this.disposed = false;
    this.reset();
    this.port.onmessage = (event) => {
      const data = event.data;
      if (data === "reset") this.reset();
      else if (data === "dispose") this.disposed = true;
      else if (data && data.type === "report") this.reportLevels = data.enabled === true;
      else if (data && data.type === "config") {
        this.apply = data.apply !== false;
        this.auto = data.auto !== false;
        if (typeof data.manualThresholdRms === "number" && data.manualThresholdRms > 0) this.manual = data.manualThresholdRms;
      }
    };
  }
  reset() {
    this.bins.fill(0);
    this.windowFill = 0;
    this.windowIndex = 0;
    this.energies.fill(0);
    this.energyIndex = 0;
    this.energyCount = 0;
    this.rms = 0;
    this.floor = G.maxThresholdRms;
    this.threshold = this.auto ? G.maxThresholdRms : this.manual;
    this.seedLeft = G.seedS;
    this.open = false;
    this.silentMs = 0;
    this.gain = 1;
  }
  measure(energy) {
    this.energies[this.energyIndex] = energy;
    this.energyIndex = (this.energyIndex + 1) % G.rmsBlocks;
    this.energyCount = Math.min(G.rmsBlocks, this.energyCount + 1);
    let sum = 0;
    for (let i = 0; i < this.energyCount; i++) sum += this.energies[i];
    this.rms = Math.sqrt(Math.max(0, sum / this.energyCount));
    const bin = histogramBin(this.rms);
    if (this.windowFill === this.windowBlocks) this.bins[this.window[this.windowIndex]]--;
    else this.windowFill++;
    this.window[this.windowIndex] = bin;
    this.bins[bin]++;
    this.windowIndex = (this.windowIndex + 1) % this.windowBlocks;
    this.floor = noiseFloorFromHistogram(this.bins, this.windowFill, G.minThresholdRms, G.maxThresholdRms);
    this.threshold = this.auto ? autoGateThreshold(this.floor) : this.manual;
    const seeding = this.seedLeft > 0;
    if (seeding) this.seedLeft -= this.blockS;
    if (Math.sqrt(energy) >= this.threshold) { if (!seeding) this.open = true; this.silentMs = 0; }
    else if (this.rms < this.threshold * G.closeRatio) {
      this.silentMs += this.blockS * 1000;
      if (this.silentMs >= G.closeHoldMs) this.open = false;
    } else this.silentMs = 0;
    return seeding;
  }
  process(inputs, outputs) {
    if (this.disposed) return false;
    const input = inputs[0] || [];
    const output = outputs[0] || [];
    const length = (output[0] && output[0].length) || (input[0] && input[0].length) || G.blockSize;
    let energy = 0;
    for (let c = 0; c < input.length; c++) {
      const channel = input[c];
      for (let i = 0; i < channel.length; i++) {
        let x = channel[i];
        if (!Number.isFinite(x)) { x = 0; channel[i] = 0; this.nonFinite = true; }
        energy += x * x;
      }
    }
    energy /= Math.max(1, input.length * length);
    const seeding = this.measure(energy);
    const target = !this.apply || seeding || this.open ? 1 : 0;
    const delay = this.delay, size = delay.length;
    const source = input[0];
    let index = this.delayIndex || 0;
    for (let i = 0; i < length; i++) {
      const x = source ? source[i] : 0;
      const delayed = delay[index];
      delay[index] = x;
      index = (index + 1) % size;
      if (target === 1) this.gain = Math.min(1, this.gain + this.attackStep);
      else this.gain *= this.releaseFactor;
      const y = delayed * this.gain;
      for (let c = 0; c < output.length; c++) output[c][i] = y;
    }
    this.delayIndex = index;
    this.sinceReport += length;
    if (this.sinceReport >= this.reportEvery) {
      this.sinceReport = 0;
      if (this.reportLevels) this.port.postMessage({ type: "level", rms: this.rms, floorRms: this.floor, thresholdRms: this.threshold });
      if (this.nonFinite) { this.nonFinite = false; this.port.postMessage({ type: "non-finite" }); }
    }
    return true;
  }
}
registerProcessor("${VOICE_GATE_WORKLET_NAME}", ConcordVoiceGateProcessor);
`;

export async function loadVoiceGateWorkletModule(context: BaseAudioContext): Promise<void> {
  const url = URL.createObjectURL(new Blob([VOICE_GATE_WORKLET_SOURCE], { type: "application/javascript" }));
  try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
}

export type VoiceGateNode = AudioWorkletNode & { configure(config: VoiceGateConfig): void; reset(): void; dispose(): void; setLevelReporting(enabled: boolean): void };

export function createVoiceGateNode(context: BaseAudioContext, config: VoiceGateConfig): VoiceGateNode {
  const node = new AudioWorkletNode(context, VOICE_GATE_WORKLET_NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit", channelInterpretation: "speakers", processorOptions: config }) as VoiceGateNode;
  node.configure = (next) => node.port.postMessage({ type: "config", ...next });
  node.reset = () => node.port.postMessage("reset");
  node.dispose = () => node.port.postMessage("dispose");
  node.setLevelReporting = (enabled) => node.port.postMessage({ type: "report", enabled });
  return node;
}

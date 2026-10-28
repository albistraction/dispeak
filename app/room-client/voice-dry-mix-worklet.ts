// Limite de atenuação do supressor neural (o `atten_lim_db` do DeepFilterNet)
// em AudioWorklet: duas entradas — 0 = saída do RNNoise ("molhado"), 1 = o
// mesmo sinal ANTES dele ("seco") — e uma saída:
//   saída = molhado·(1 − dryGain) + seco_alinhado·dryGain
// O seco é atrasado por um ring buffer de exatamente `delaySamples` amostras
// (a latência do RnnoiseWorkletNode, RNNOISE_LATENCY_SAMPLES) e passa pelo
// mesmo passa-altas de DC que o RNNoise aplica por dentro, então molhado e
// seco somam em fase: sem filtro pente. DelayNode não serve: o atraso em
// segundos não é múltiplo exato de amostra e a interpolação dele filtra o seco.
// Mesmo padrão de voice-gate-worklet.ts: string JS carregada via Blob e
// exportada para o teste executar o processador real em Node.
export const VOICE_DRY_MIX_WORKLET_NAME = "concord-voice-dry-mix";

export type VoiceDryMixParams = {
  dryGain: number;
  delaySamples: number;
  dcFilter: { b1: number; b2: number; a1: number; a2: number } | null;
};

export const VOICE_DRY_MIX_WORKLET_SOURCE = `
class ConcordVoiceDryMixProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const params = options.processorOptions;
    this.dryGain = params.dryGain;
    this.wetGain = 1 - params.dryGain;
    this.delay = new Float32Array(Math.max(1, params.delaySamples));
    this.useDelay = params.delaySamples > 0;
    this.writeIndex = 0;
    this.filter = params.dcFilter;
    this.z1 = 0;
    this.z2 = 0;
  }
  process(inputs, outputs) {
    const output = outputs[0] && outputs[0][0];
    if (!output) return true;
    const wet = inputs[0] && inputs[0][0];
    const dry = inputs[1] && inputs[1][0];
    const delay = this.delay;
    const filter = this.filter;
    for (let i = 0; i < output.length; i++) {
      let x = dry ? dry[i] : 0;
      // Biquad em forma direta II transposta, idêntico ao do RNNoise (b0 = 1).
      if (filter) { const y = x + this.z1; this.z1 = this.z2 + filter.b1 * x - filter.a1 * y; this.z2 = filter.b2 * x - filter.a2 * y; x = y; }
      let aligned = x;
      if (this.useDelay) {
        aligned = delay[this.writeIndex];
        delay[this.writeIndex] = x;
        this.writeIndex = this.writeIndex + 1 === delay.length ? 0 : this.writeIndex + 1;
      }
      output[i] = (wet ? wet[i] : 0) * this.wetGain + aligned * this.dryGain;
    }
    return true;
  }
}
registerProcessor("${VOICE_DRY_MIX_WORKLET_NAME}", ConcordVoiceDryMixProcessor);
`;

/** Registra o processador no AudioContext dado (createVoiceSuppressor sempre cria um contexto novo, então não há registro duplicado). */
export async function loadVoiceDryMixWorkletModule(context: AudioContext): Promise<void> {
  const url = URL.createObjectURL(new Blob([VOICE_DRY_MIX_WORKLET_SOURCE], { type: "application/javascript" }));
  try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
}

export function createVoiceDryMixNode(context: AudioContext, params: VoiceDryMixParams): AudioWorkletNode {
  return new AudioWorkletNode(context, VOICE_DRY_MIX_WORKLET_NAME, { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit", processorOptions: params });
}

// Gate de voz em AudioWorklet (thread de áudio), depois do supressor neural
// (RNNoise + seco alinhado) — substitui o gate antigo de setInterval(40ms) +
// AnalyserNode na thread principal, que media só 5 ms a cada 40 ms, fechava na
// hora sem hold e exigia 70 ms contínuos para reabrir (comia começo de frase e
// fim de palavra). Este decide a cada bloco de 128 amostras (2,7 ms a 48 kHz):
// - abre quando o nível passa de openDb por confirmMs (rejeita clique curto de
//   teclado) — o áudio sai com lookaheadMs de atraso (ring buffer), maior que
//   confirmação + ataque, então o começo da sílaba nunca é cortado;
// - histerese: só conta como "caiu" abaixo de closeDb (openDb - 6 dB);
// - hold de holdMs depois disso antes de começar a fechar (pausa entre
//   palavras não fecha) e release linear de releaseMs até o piso (nunca 0).
// Mesmo padrão de voice-enhance-capture-worklet.ts: processador autoral fica
// como string (JS puro) carregada via Blob — `?url` só serve pra asset já
// compilado de pacote. A fonte é exportada para o teste executar o
// processador de verdade em Node (tests/voice-gate-worklet.test.mjs).
import type { VoiceGateParams } from "../voice-settings";

export const VOICE_GATE_WORKLET_NAME = "concord-voice-gate";

export const VOICE_GATE_WORKLET_SOURCE = `
class ConcordVoiceGateProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const params = options.processorOptions;
    const toSamples = (ms) => Math.max(1, Math.round(ms * sampleRate / 1000));
    this.openPower = Math.pow(10, params.openDb / 10);
    this.closePower = Math.pow(10, params.closeDb / 10);
    this.floor = params.floor;
    this.confirmSamples = Math.round(params.confirmMs * sampleRate / 1000);
    this.holdSamples = toSamples(params.holdMs);
    this.attackStep = (1 - params.floor) / toSamples(params.attackMs);
    this.releaseStep = (1 - params.floor) / toSamples(params.releaseMs);
    this.delay = new Float32Array(toSamples(params.lookaheadMs));
    this.writeIndex = 0;
    this.previousPower = 0;
    this.aboveSamples = 0;
    this.holdLeft = 0;
    this.open = false;
    this.gain = params.floor;
  }
  process(inputs, outputs) {
    const output = outputs[0] && outputs[0][0];
    if (!output) return true;
    const input = inputs[0] && inputs[0][0];
    const length = output.length;
    let sum = 0;
    if (input) for (let i = 0; i < length; i++) sum += input[i] * input[i];
    const blockPower = sum / length;
    // Janela de 2 blocos (~5 ms): um bloco só cai no vale entre dois pulsos
    // glotais de voz grave e pareceria "silêncio" sem ser.
    const power = (blockPower + this.previousPower) / 2;
    this.previousPower = blockPower;
    if (power >= this.openPower) this.aboveSamples += length;
    else if (power < this.closePower) this.aboveSamples = 0;
    const wasOpen = this.open;
    if (!this.open) {
      if (power >= this.openPower && this.aboveSamples >= this.confirmSamples) { this.open = true; this.holdLeft = this.holdSamples; }
    } else if (power >= this.closePower) this.holdLeft = this.holdSamples;
    else { this.holdLeft -= length; if (this.holdLeft <= 0) this.open = false; }
    // Só nas transições (não por bloco): o nivelador na thread principal
    // usa isso para ajustar o ganho apenas enquanto há fala de verdade.
    if (this.open !== wasOpen) this.port.postMessage(this.open);
    const target = this.open ? 1 : this.floor;
    const delay = this.delay;
    for (let i = 0; i < length; i++) {
      const delayed = delay[this.writeIndex];
      delay[this.writeIndex] = input ? input[i] : 0;
      this.writeIndex = this.writeIndex + 1 === delay.length ? 0 : this.writeIndex + 1;
      if (this.gain < target) this.gain = Math.min(target, this.gain + this.attackStep);
      else if (this.gain > target) this.gain = Math.max(target, this.gain - this.releaseStep);
      output[i] = delayed * this.gain;
    }
    return true;
  }
}
registerProcessor("${VOICE_GATE_WORKLET_NAME}", ConcordVoiceGateProcessor);
`;

/** Registra o processador no AudioContext dado (createVoiceSuppressor sempre cria um contexto novo, então não há registro duplicado). */
export async function loadVoiceGateWorkletModule(context: AudioContext): Promise<void> {
  const url = URL.createObjectURL(new Blob([VOICE_GATE_WORKLET_SOURCE], { type: "application/javascript" }));
  try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
}

export function createVoiceGateNode(context: AudioContext, params: VoiceGateParams): AudioWorkletNode {
  return new AudioWorkletNode(context, VOICE_GATE_WORKLET_NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit", processorOptions: params });
}

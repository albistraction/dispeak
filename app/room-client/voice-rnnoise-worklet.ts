// Supressor de ruído do microfone em AudioWorklet: o RNNoise (WASM do
// @sapphi-red/web-noise-suppressor, mesmo binário, carregado da própria
// origem) rodando num processador NOSSO, não no do pacote. Medido na bancada
// (scripts/voice-bench.mjs, 2026-10-28) o processador do pacote tinha dois
// problemas que nenhum ajuste de fora resolvia:
// - descarta a probabilidade de voz (VAD) que o rnnoise_process_frame
//   devolve. Sem ela, o único jeito de fechar o som entre as falas era um
//   gate de ENERGIA depois do supressor, que corta sílaba fraca no meio da
//   frase (13 cortes / 1 s em 40 s de fala no "Forte") e abre para qualquer
//   clique de teclado ou TV (redução 0 dB nesses ruídos);
// - a latência dele (buffer circular de 512 + 480) obrigava o seco do limite
//   de atenuação a ser realinhado de fora, num segundo worklet.
// Aqui, por quadro de 10 ms (480 amostras a 48 kHz):
//   1. o RNNoise limpa o quadro e devolve o VAD;
//   2. o limite de atenuação mistura de volta o seco ALINHADO por construção
//      (o RNNoise devolve o quadro anterior: o seco é o quadro anterior, com
//      o mesmo passa-altas de DC que ele aplica por dentro);
//   3. um gate guiado pelo VAD (não por energia) abaixa para `floor` só
//      quando o RNNoise diz que não há voz há `holdMs` — fala baixa não
//      fecha o gate, teclado e ventilador sem voz não abrem. O áudio sai
//      `lookaheadFrames` quadros atrasado: quando o VAD sobe, o começo da
//      sílaba ainda não saiu, e o gate abre antes dela.
// Posta `true`/`false` nas transições do VAD (o nivelador só ajusta o ganho
// com voz). Mesmo padrão dos outros worklets: string JS carregada por Blob e
// exportada para o teste executar o processador real em Node
// (tests/voice-rnnoise-worklet.test.mjs).
export const VOICE_RNNOISE_WORKLET_NAME = "concord-voice-rnnoise";

/** Detector de voz (sempre ligado: o nivelador depende dele). */
export type VoiceActivityParams = {
  /** VAD do RNNoise que, sozinho, conta como voz. */
  openProbability: number;
  /** Com voz, VAD acima disto renova o hold. */
  closeProbability: number;
  holdMs: number;
  /** Fricativa/começo de palavra ("s", "f", "ch") tem VAD baixo (0,05-0,3):
   * conta como voz se o VAD passar de softProbability E o quadro estiver
   * softAboveFloorDb acima do piso de ruído medido por softConfirmFrames
   * quadros seguidos (clique de teclado é curto, fricativa não) — e só
   * segura softHoldMs. */
  softProbability: number;
  softAboveFloorDb: number;
  softConfirmFrames: number;
  softHoldMs: number;
};

export type VoiceRnnoiseParams = {
  /** Ganho do seco no limite de atenuação, 10^(−lim/20) (dryMixGain). */
  dryGain: number;
  vad: VoiceActivityParams;
  /** Atenuação sem voz; null = só supressor + limite (o detector continua avisando). */
  gate: { floor: number; attackMs: number; releaseMs: number } | null;
  /** Quadros de 10 ms de atraso extra para o gate abrir antes do começo da sílaba. */
  lookaheadFrames: number;
};

// Latência total do processador, em amostras: 448 de pré-enchimento da fila
// de saída (o pior resto de 128·k mod 480 — a saída nunca fica sem amostra)
// + 480 do próprio RNNoise (janela com sobreposição de meio quadro) + o
// lookahead. Medida em tests/voice-rnnoise-worklet.test.mjs.
export const RNNOISE_FRAME = 480;
export const RNNOISE_PREFILL = 448;
export function voiceRnnoiseLatencySamples(lookaheadFrames: number) {
  return RNNOISE_PREFILL + RNNOISE_FRAME * (1 + lookaheadFrames);
}

export const VOICE_RNNOISE_WORKLET_SOURCE = `
const FRAME = ${RNNOISE_FRAME};
const PREFILL = ${RNNOISE_PREFILL};
// Mesmo passa-altas de DC que o denoise.c aplica na entrada (b = [1, -2, 1], a = [1, -1.99599, 0.996]).
const DC_B1 = -2, DC_B2 = 1, DC_A1 = -1.99599, DC_A2 = 0.996;
class ConcordVoiceRnnoiseProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const params = options.processorOptions;
    this.dryGain = params.dryGain;
    this.wetGain = 1 - params.dryGain;
    this.vad = params.vad;
    this.gate = params.gate;
    const toSamples = (ms) => Math.max(1, Math.round(ms * sampleRate / 1000));
    this.holdFrames = Math.max(1, Math.round(this.vad.holdMs / 10));
    this.softHoldFrames = Math.max(1, Math.round(this.vad.softHoldMs / 10));
    if (this.gate) {
      this.attackStep = (1 - this.gate.floor) / toSamples(this.gate.attackMs);
      this.releaseStep = (1 - this.gate.floor) / toSamples(this.gate.releaseMs);
    }
    this.gain = this.gate ? this.gate.floor : 1;
    this.speech = false;
    this.holdLeft = 0;
    this.softFrames = 0;
    // Piso de ruído (dB) por mínimo: desce na hora, sobe 5 dB/s.
    this.floorDb = null;
    this.input = new Float32Array(FRAME);
    this.inputCount = 0;
    this.dry = new Float32Array(FRAME);
    this.previousDry = new Float32Array(FRAME);
    this.z1 = 0; this.z2 = 0;
    // Quadros limpos esperando a decisão do gate (lookahead) e o estoque de
    // buffers reaproveitados — nada é alocado por quadro na thread de áudio.
    this.lookahead = params.lookaheadFrames;
    this.queue = [];
    this.pool = Array.from({ length: params.lookaheadFrames + 1 }, () => new Float32Array(FRAME));
    // Fila de saída (ring), pré-enchida com zeros: PREFILL + os quadros do lookahead.
    this.out = new Float32Array(4096);
    this.readIndex = 0;
    this.writeIndex = PREFILL + FRAME * params.lookaheadFrames;
    this.destroyed = false;
    this.wasm = null;
    this.port.onmessage = (event) => { if (event.data === "destroy") this.destroy(); };
    const bytes = params.wasmBinary;
    try { this.init(new WebAssembly.Instance(new WebAssembly.Module(bytes), this.imports())); }
    catch { WebAssembly.instantiate(bytes, this.imports()).then(({ instance }) => this.init(instance)).catch((error) => { this.port.postMessage({ error: String(error) }); }); }
  }
  imports() {
    const self = this;
    return { env: {
      emscripten_memcpy_big: (dest, src, num) => { new Uint8Array(self.memory.buffer).copyWithin(dest, src, src + num); return dest; },
      emscripten_resize_heap: (size) => { const memory = self.memory; const pages = Math.ceil((size - memory.buffer.byteLength) / 65536); try { memory.grow(pages); return 1; } catch { return 0; } },
      __assert_fail: () => { throw new Error("RNNoise: assert"); },
    } };
  }
  init(instance) {
    if (this.destroyed) return;
    const api = instance.exports;
    this.memory = api.memory;
    api.emscripten_stack_init();
    api.__wasm_call_ctors();
    if (api.rnnoise_get_frame_size() !== FRAME) throw new Error("RNNoise: quadro inesperado");
    const state = api.rnnoise_create(0), inPtr = api.malloc(FRAME * 4), outPtr = api.malloc(FRAME * 4);
    if (!state || !inPtr || !outPtr) throw new Error("RNNoise: sem memória");
    this.wasm = { api, state, inPtr, outPtr };
  }
  destroy() {
    this.destroyed = true;
    const wasm = this.wasm;
    this.wasm = null;
    if (wasm) { wasm.api.rnnoise_destroy(wasm.state); wasm.api.free(wasm.inPtr); wasm.api.free(wasm.outPtr); }
  }
  processFrame() {
    const { api, state, inPtr, outPtr } = this.wasm;
    const heap = new Float32Array(this.memory.buffer);
    const input = this.input, dry = this.dry, inBase = inPtr >> 2, outBase = outPtr >> 2;
    let energy = 0;
    for (let i = 0; i < FRAME; i++) {
      const x = input[i];
      energy += x * x;
      heap[inBase + i] = x * 32768;
      const y = x + this.z1; this.z1 = this.z2 + DC_B1 * x - DC_A1 * y; this.z2 = DC_B2 * x - DC_A2 * y; dry[i] = y;
    }
    const vad = api.rnnoise_process_frame(state, outPtr, inPtr);
    const wetHeap = new Float32Array(this.memory.buffer);
    // Saída do RNNoise = quadro ANTERIOR limpo; o seco certo é o quadro anterior.
    const mixed = this.pool.pop();
    const previousDry = this.previousDry;
    for (let i = 0; i < FRAME; i++) mixed[i] = (wetHeap[outBase + i] / 32768) * this.wetGain + previousDry[i] * this.dryGain;
    this.previousDry = dry; this.dry = previousDry;
    const frameDb = 10 * Math.log10(energy / FRAME + 1e-12);
    this.floorDb = this.floorDb === null || frameDb < this.floorDb ? frameDb : this.floorDb + 0.05;
    const v = this.vad, wasSpeech = this.speech;
    this.softFrames = vad >= v.softProbability && frameDb >= this.floorDb + v.softAboveFloorDb ? this.softFrames + 1 : 0;
    if (vad >= v.openProbability) { this.speech = true; this.holdLeft = this.holdFrames; }
    else if (this.softFrames >= v.softConfirmFrames) { this.speech = true; this.holdLeft = Math.max(this.holdLeft, this.softHoldFrames); }
    else if (this.speech && vad >= v.closeProbability) this.holdLeft = this.holdFrames;
    else if (this.speech && --this.holdLeft <= 0) this.speech = false;
    if (this.speech !== wasSpeech) this.port.postMessage(this.speech);
    this.queue.push(mixed);
    if (this.queue.length <= this.lookahead) return;
    const ready = this.queue.shift();
    const target = this.speech || !this.gate ? 1 : this.gate.floor;
    const out = this.out, mask = out.length - 1;
    for (let i = 0; i < FRAME; i++) {
      if (this.gain < target) this.gain = Math.min(target, this.gain + this.attackStep);
      else if (this.gain > target) this.gain = Math.max(target, this.gain - this.releaseStep);
      out[this.writeIndex] = ready[i] * this.gain;
      this.writeIndex = (this.writeIndex + 1) & mask;
    }
    this.pool.push(ready);
  }
  process(inputs, outputs) {
    const output = outputs[0] && outputs[0][0];
    if (!output || this.destroyed) return !this.destroyed;
    const input = inputs[0] && inputs[0][0];
    if (!this.wasm) { output.fill(0); return true; }
    for (let i = 0; i < output.length; i++) {
      this.input[this.inputCount++] = input ? input[i] : 0;
      if (this.inputCount === FRAME) { this.processFrame(); this.inputCount = 0; }
    }
    const out = this.out, mask = out.length - 1;
    for (let i = 0; i < output.length; i++) { output[i] = out[this.readIndex]; out[this.readIndex] = 0; this.readIndex = (this.readIndex + 1) & mask; }
    return true;
  }
}
registerProcessor("${VOICE_RNNOISE_WORKLET_NAME}", ConcordVoiceRnnoiseProcessor);
`;

/** Registra o processador no contexto dado (createVoiceSuppressor sempre cria um contexto novo, então não há registro duplicado). */
export async function loadVoiceRnnoiseWorkletModule(context: BaseAudioContext): Promise<void> {
  const url = URL.createObjectURL(new Blob([VOICE_RNNOISE_WORKLET_SOURCE], { type: "application/javascript" }));
  try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
}

export type VoiceRnnoiseNode = AudioWorkletNode & { destroy(): void };

export function createVoiceRnnoiseNode(context: BaseAudioContext, params: VoiceRnnoiseParams & { wasmBinary: ArrayBuffer }): VoiceRnnoiseNode {
  const node = new AudioWorkletNode(context, VOICE_RNNOISE_WORKLET_NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit", channelInterpretation: "speakers", processorOptions: params }) as VoiceRnnoiseNode;
  node.destroy = () => node.port.postMessage("destroy");
  return node;
}

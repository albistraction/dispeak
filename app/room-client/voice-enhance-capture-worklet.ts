// AudioWorkletProcessor que converte o microfone (Float32, já passado pelo
// resto da cadeia — ver createVoiceSuppressor em room-client.tsx) para os
// frames binários que o backend de aprimoramento de voz espera: cabeçalho de
// 8 bytes LE (sequence, timestampMs) + 960 amostras PCM16LE (20ms a 48kHz) —
// ver voice-enhance-connection.ts para o contrato completo.
//
// O processador é código-fonte do PRÓPRIO repositório, não um pacote npm
// (diferente do RnnoiseWorkletNode, carregado via `?url` de dentro de
// @sapphi-red/web-noise-suppressor): `addModule` busca a URL e avalia como
// módulo ES dentro do AudioWorkletGlobalScope, mas essa busca NÃO passa pelo
// pipeline de transformação TS/bundling do Vite — só o `?url` de um asset já
// compilado (JS/wasm de pacote) funciona de primeira. Por isso o processador
// vive como string (JS puro, sem import/export) carregada via
// Blob+URL.createObjectURL, o mesmo padrão já usado pelo worklet do ring
// buffer de áudio nativo em app/desktop-capture-audio.ts
// (RING_READER_WORKLET_SOURCE) — a distinção já estabelecida no código é:
// asset pronto de pacote → `?url`; processador autoral deste repositório →
// Blob.
import { VOICE_ENHANCE_FRAME_HEADER_BYTES, VOICE_ENHANCE_FRAME_SAMPLES } from "./voice-enhance-connection";

export const VOICE_ENHANCE_CAPTURE_WORKLET_NAME = "concord-voice-enhance-capture";

const CAPTURE_WORKLET_SOURCE = `
class ConcordVoiceEnhanceCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(${VOICE_ENHANCE_FRAME_SAMPLES});
    this.filled = 0;
    this.sequence = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      const clamped = Math.max(-1, Math.min(1, channel[i]));
      this.samples[this.filled++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      if (this.filled === ${VOICE_ENHANCE_FRAME_SAMPLES}) {
        const buffer = new ArrayBuffer(${VOICE_ENHANCE_FRAME_HEADER_BYTES} + ${VOICE_ENHANCE_FRAME_SAMPLES} * 2);
        const header = new DataView(buffer, 0, ${VOICE_ENHANCE_FRAME_HEADER_BYTES});
        header.setUint32(0, this.sequence >>> 0, true);
        header.setUint32(4, (Date.now() % 0x100000000) >>> 0, true);
        new Int16Array(buffer, ${VOICE_ENHANCE_FRAME_HEADER_BYTES}).set(this.samples);
        this.sequence = (this.sequence + 1) >>> 0;
        this.filled = 0;
        this.port.postMessage(buffer, [buffer]);
      }
    }
    return true;
  }
}
registerProcessor("${VOICE_ENHANCE_CAPTURE_WORKLET_NAME}", ConcordVoiceEnhanceCaptureProcessor);
`;

/** Registra o processador no AudioContext dado. Chamado uma vez por contexto (createVoiceSuppressor sempre cria um AudioContext novo), então não precisa de proteção contra registro duplicado. */
export async function loadVoiceEnhanceCaptureWorkletModule(context: AudioContext): Promise<void> {
  const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET_SOURCE], { type: "application/javascript" }));
  try {
    await context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// AudioWorkletProcessor que recebe os frames já aprimorados pelo backend
// (payload PCM16LE puro — SEM o cabeçalho de 8 bytes, já retirado em
// VoiceEnhanceConnection.handleFrame) via port.onmessage e os devolve como
// áudio contínuo (Float32) pro resto da cadeia (proximityCut em diante, ver
// createVoiceSuppressor em room-client.tsx). Mantém um jitter buffer pequeno
// (até 4 frames ≈ 80ms): nunca emite silêncio abrupto num underrun — repete
// o último frame bom com fade-out leve — e reporta o contador de underruns
// consecutivos de volta (port.postMessage) pra alimentar shouldDegradeToLocal
// (ver voice-enhance-connection.ts).
//
// Mesmo motivo de voice-enhance-capture-worklet.ts para carregar via
// Blob+URL.createObjectURL em vez de `?url`: é um processador autoral deste
// repositório, não um asset já compilado de um pacote npm. O tamanho do
// frame não precisa ser importado aqui — o comprimento de cada payload
// decodificado (Int16Array) já vem implícito em `event.data.byteLength`.
export const VOICE_ENHANCE_PLAYBACK_WORKLET_NAME = "concord-voice-enhance-playback";
const MAX_JITTER_FRAMES = 4; // ~80ms a 20ms/frame
const UNDERRUN_FADE_DECAY = 0.6; // cada repetição do último frame bom fica mais quieta, nunca corta pro silêncio de uma vez

const PLAYBACK_WORKLET_SOURCE = `
class ConcordVoiceEnhancePlaybackProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.current = null;
    this.readOffset = 0;
    this.lastGoodFrame = null;
    this.fadeGain = 1;
    this.consecutiveUnderruns = 0;
    this.port.onmessage = (event) => {
      const payload = new Int16Array(event.data);
      this.queue.push(payload);
      // Nunca deixa o jitter buffer crescer: um backend lento/engasgado não
      // pode acumular atraso indefinidamente — descarta o frame mais antigo.
      while (this.queue.length > ${MAX_JITTER_FRAMES}) this.queue.shift();
    };
  }
  process(_inputs, outputs) {
    const output = outputs[0][0];
    let offset = 0;
    while (offset < output.length) {
      if (!this.current) {
        if (this.queue.length > 0) {
          this.current = this.queue.shift();
          this.lastGoodFrame = this.current;
          this.fadeGain = 1;
          if (this.consecutiveUnderruns > 0) { this.consecutiveUnderruns = 0; this.port.postMessage(0); }
        } else if (this.lastGoodFrame) {
          this.current = this.lastGoodFrame;
          this.fadeGain *= ${UNDERRUN_FADE_DECAY};
          this.consecutiveUnderruns++;
          this.port.postMessage(this.consecutiveUnderruns);
        } else {
          output.fill(0, offset);
          break;
        }
        this.readOffset = 0;
      }
      const toCopy = Math.min(this.current.length - this.readOffset, output.length - offset);
      for (let i = 0; i < toCopy; i++) output[offset + i] = (this.current[this.readOffset + i] / 0x8000) * this.fadeGain;
      this.readOffset += toCopy;
      offset += toCopy;
      if (this.readOffset >= this.current.length) this.current = null;
    }
    return true;
  }
}
registerProcessor("${VOICE_ENHANCE_PLAYBACK_WORKLET_NAME}", ConcordVoiceEnhancePlaybackProcessor);
`;

/** Registra o processador no AudioContext dado. Chamado uma vez por contexto (createVoiceSuppressor sempre cria um AudioContext novo), então não precisa de proteção contra registro duplicado. */
export async function loadVoiceEnhancePlaybackWorkletModule(context: AudioContext): Promise<void> {
  const url = URL.createObjectURL(new Blob([PLAYBACK_WORKLET_SOURCE], { type: "application/javascript" }));
  try {
    await context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

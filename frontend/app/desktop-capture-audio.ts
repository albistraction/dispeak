/**
 * Consumidor do ring buffer de áudio do Concord Desktop
 * (desktop/Concord.Desktop/Bridge/NativeAudioBridge.cs). O shared buffer chega
 * via `chrome.webview.addEventListener("sharedbufferreceived", ...)` como um
 * ArrayBuffer comum (não precisa de SharedArrayBuffer/COOP+COEP porque só a
 * thread principal o lê). A leitura pura (o que muda a cada quadro) fica em
 * `readNewFrames`, testável sem DOM; a parte com AudioWorklet/AudioContext é
 * só encanamento e não tem teste unitário — ver `desktop-capture-audio.test.mjs`.
 */
export interface DesktopAudioRingLayout {
  capacityFrames: number;
  sampleRate: number;
  channels: number;
  headerBytes: number;
}

/**
 * `additionalData` de `PostSharedBufferToScript` chega no evento
 * `sharedbufferreceived` já como valor JS (o WebView2 desserializa sozinho,
 * igual `PostWebMessageAsJson`/`postMessage` — "AsJson" descreve o formato de
 * saída do lado nativo, não algo que o lado web precise re-parsear). Um
 * `JSON.parse` aqui lançava `SyntaxError: "[object Object]" is not valid
 * JSON` sempre (mesmo bug do lado de vídeo, ver desktop-capture-video.ts).
 */
export function parseRingLayout(additionalData: unknown): DesktopAudioRingLayout {
  const parsed = additionalData as Partial<DesktopAudioRingLayout>;
  if (!parsed?.capacityFrames || !parsed.sampleRate || !parsed.channels || parsed.headerBytes === undefined)
    throw new Error("Layout do ring buffer de áudio nativo veio incompleto.");
  return parsed as DesktopAudioRingLayout;
}

/** Lê tudo que foi escrito desde `lastReadFrame`. Em overrun (produtor deu muitas voltas
 * no ring antes do consumo), pula para o quadro mais recente em vez de tentar reconstruir
 * dados já sobrescritos — perder um pedaço de áudio é preferível a devolver lixo. */
export function readNewFrames(
  header: DataView,
  data: Float32Array,
  layout: DesktopAudioRingLayout,
  lastReadFrame: number,
): { nextReadFrame: number; samples: Float32Array } {
  const writeFrame = header.getUint32(0, true) >>> 0;
  let available = (writeFrame - lastReadFrame) >>> 0;
  if (available > layout.capacityFrames) {
    lastReadFrame = (writeFrame - layout.capacityFrames) >>> 0;
    available = layout.capacityFrames;
  }
  if (available === 0) return { nextReadFrame: lastReadFrame, samples: new Float32Array(0) };

  const samples = new Float32Array(available * layout.channels);
  for (let i = 0; i < available; i++) {
    const frameIndex = (lastReadFrame + i) % layout.capacityFrames;
    const base = frameIndex * layout.channels;
    for (let channel = 0; channel < layout.channels; channel++) samples[i * layout.channels + channel] = data[base + channel];
  }
  return { nextReadFrame: (lastReadFrame + available) >>> 0, samples };
}

/**
 * A captura (relógio do WASAPI) e o AudioContext (relógio da saída de som) nunca andam exatamente juntos: sem corrigir a
 * diferença, a folga da fila acaba depois de alguns minutos e o som passa a pipocar até reabrir a transmissão. Este
 * leitor segura ~60 ms de folga e ajusta a velocidade de leitura em até 0,5 % (na prática, centésimos de %), com
 * interpolação sinc de 16 pontos; se a fila secar, espera a folga voltar em vez de falhar a cada bloco.
 * Exportado para o teste executar a MESMA string (tests/desktop-capture-audio.test.mjs).
 */
export const RING_READER_WORKLET_SOURCE = `
const RING = 65536, MASK = RING - 1; // quadros (~1,4 s)
const TARGET = 2880, TARGET_STEP = 960, TARGET_MAX = 9600; // folga: 60 ms; +20 ms a cada falha, até 200 ms
const MAX_FILL = 24000; // acima de 500 ms descarta o excesso
const REAL_PAUSE = 12000; // 250 ms sem dado é a fonte calada, não falha
const MAX_CORRECTION = 0.005, STATS_EVERY = 12000;
const TAPS = 16, BEFORE = 7, AFTER = 8, PHASES = 256;
const SINC = new Float32Array((PHASES + 1) * TAPS);
for (let phase = 0; phase <= PHASES; phase++) {
  let sum = 0;
  for (let tap = 0; tap < TAPS; tap++) {
    const x = tap - BEFORE - phase / PHASES;
    const value = Math.abs(x) < 1e-9 ? 1 : Math.abs(x) >= AFTER ? 0 : (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / AFTER));
    SINC[phase * TAPS + tap] = value; sum += value;
  }
  for (let tap = 0; tap < TAPS; tap++) SINC[phase * TAPS + tap] /= sum;
}
class ConcordRingReaderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.left = new Float32Array(RING); this.right = new Float32Array(RING);
    this.write = 0; this.read = 0; this.frac = 0;
    this.target = TARGET; this.fill = TARGET;
    this.buffering = true; this.played = false; this.silence = 0; this.waited = 0;
    this.stats = { captured: 0, gaps: 0, gapFrames: 0, skippedFrames: 0, queueFrames: 0, correctionPpm: 0 };
    this.sinceStats = 0;
    this.port.onmessage = (event) => this.push(event.data);
  }
  push(chunk) {
    const frames = chunk.length / 2;
    for (let i = 0; i < frames; i++) { const at = (this.write + i) & MASK; this.left[at] = chunk[i * 2]; this.right[at] = chunk[i * 2 + 1]; }
    this.write += frames;
    this.stats.captured += frames;
    const excess = this.write - this.read - this.target;
    if (this.write - this.read > MAX_FILL) { this.read += excess; this.stats.skippedFrames += excess; this.fill = this.target; }
  }
  resume() {
    if (this.played && this.silence < REAL_PAUSE) {
      this.stats.gaps++; this.stats.gapFrames += this.silence;
      this.target = Math.min(TARGET_MAX, this.target + TARGET_STEP);
    }
    this.buffering = false; this.played = true; this.silence = 0; this.waited = 0;
    this.fill = this.write - this.read;
  }
  process(_inputs, outputs) {
    const left = outputs[0][0], right = outputs[0][1], size = left.length;
    const queued = this.write - this.read;
    let frame = 0, correction = 0;
    if (this.buffering && queued > AFTER) {
      this.waited += size;
      if (queued >= this.target || this.waited >= this.target) this.resume(); // resto curto no fim do som também sai
    }
    if (!this.buffering) {
      this.fill += (queued - this.fill) * (size / sampleRate); // média de ~1 s: ignora o vaivém dos pacotes
      correction = Math.max(-MAX_CORRECTION, Math.min(MAX_CORRECTION, ((this.fill - this.target) / sampleRate) * 0.1));
      for (; frame < size; frame++) {
        if (this.write - this.read <= AFTER) { this.buffering = true; break; }
        const position = this.frac * PHASES, phase = Math.floor(position), blend = position - phase, row = phase * TAPS;
        let l = 0, r = 0;
        for (let tap = 0; tap < TAPS; tap++) {
          const gain = SINC[row + tap] + (SINC[row + tap + TAPS] - SINC[row + tap]) * blend, at = (this.read + tap - BEFORE) & MASK;
          l += this.left[at] * gain; r += this.right[at] * gain;
        }
        left[frame] = l; if (right) right[frame] = r;
        this.frac += 1 + correction;
        while (this.frac >= 1) { this.frac -= 1; this.read++; }
      }
    }
    if (this.buffering) { this.silence += size - frame; for (; frame < size; frame++) { left[frame] = 0; if (right) right[frame] = 0; } }
    this.sinceStats += size;
    if (this.sinceStats >= STATS_EVERY) {
      this.sinceStats = 0;
      this.stats.queueFrames = Math.max(0, this.write - this.read); this.stats.correctionPpm = Math.round(correction * 1e6);
      this.port.postMessage({ ...this.stats });
    }
    return true;
  }
}
registerProcessor("dispeak-ring-reader", ConcordRingReaderProcessor);
`;

/** Contadores acumulados do som da captura nativa, para o log da transmissão (stream-log.ts). */
export type DesktopAudioStats = {
  /** quadros (48 kHz) que chegaram do app nativo */
  captured: number;
  /** vezes que a fila secou com a fonte tocando, e quadros de silêncio que isso custou */
  gaps: number;
  gapFrames: number;
  /** quadros descartados porque a fila cresceu demais */
  skippedFrames: number;
  /** tamanho atual da fila e correção de velocidade em uso */
  queueFrames: number;
  correctionPpm: number;
  /** leituras da página que atrasaram mais de LATE_POLL_MS (PC ou página travando) */
  latePolls: number;
  /** falhas que o próprio Windows sinalizou na captura, antes do Dispeak; null = app antigo, que não informa */
  windowsGlitches: number | null;
};

/** Leitura da página atrasada: a folga normal é de ~60 ms. */
const LATE_POLL_MS = 50;
/** Posição, no cabeçalho do ring, do contador de falhas do Windows (HeaderBytes ≥ 32 em NativeAudioBridge.cs). */
const WINDOWS_GLITCHES_OFFSET = 16;

export function readWindowsGlitches(header: DataView, layout: DesktopAudioRingLayout): number | null {
  return layout.headerBytes >= 32 ? header.getUint32(WINDOWS_GLITCHES_OFFSET, true) : null;
}

const statsByTrack = new WeakMap<MediaStreamTrack, () => DesktopAudioStats>();

/** null = a faixa não veio da captura nativa (navegador) */
export function desktopAudioStats(track: MediaStreamTrack): DesktopAudioStats | null {
  return statsByTrack.get(track)?.() ?? null;
}

/**
 * Conecta o ring buffer nativo a uma MediaStreamTrack de áudio pronta para
 * `RTCPeerConnection`. Resolve assim que o primeiro shared buffer chega.
 */
export async function createDesktopGameAudioTrack(audioContext: AudioContext): Promise<MediaStreamTrack> {
  const workletUrl = URL.createObjectURL(new Blob([RING_READER_WORKLET_SOURCE], { type: "application/javascript" }));
  try {
    await audioContext.audioWorklet.addModule(workletUrl);
  } finally {
    URL.revokeObjectURL(workletUrl);
  }

  const node = new AudioWorkletNode(audioContext, "dispeak-ring-reader", { numberOfOutputs: 1, outputChannelCount: [2] });
  const destination = audioContext.createMediaStreamDestination();
  node.connect(destination);

  let layout: DesktopAudioRingLayout | null = null;
  let header: DataView | null = null;
  let data: Float32Array | null = null;
  let readFrame = 0;
  let pollTimer: number | null = null;
  let raw: ArrayBuffer | null = null;
  let latePolls = 0, lastPollAt = 0;
  let reader = { captured: 0, gaps: 0, gapFrames: 0, skippedFrames: 0, queueFrames: 0, correctionPpm: 0 };
  node.port.onmessage = (event: MessageEvent<typeof reader>) => { reader = event.data; };

  const webview = window.chrome!.webview!;
  const onSharedBuffer = (event: { getBuffer(): ArrayBuffer; additionalData: unknown }) => {
    const candidate = event.additionalData as Partial<DesktopAudioRingLayout> | undefined;
    if (!candidate?.capacityFrames) return; // o mesmo evento também entrega vídeo
    layout = parseRingLayout(event.additionalData);
    if (raw) (webview as unknown as { releaseBuffer?(buffer: ArrayBuffer): void }).releaseBuffer?.(raw);
    raw = event.getBuffer();
    header = new DataView(raw, 0, layout.headerBytes);
    data = new Float32Array(raw, layout.headerBytes);
    readFrame = header.getUint32(0, true) >>> 0; // não reproduz o que já estava no ring antes de conectar
  };
  const events = webview as unknown as {
    addEventListener(type: "sharedbufferreceived", listener: typeof onSharedBuffer): void;
    removeEventListener(type: "sharedbufferreceived", listener: typeof onSharedBuffer): void;
    releaseBuffer?(buffer: ArrayBuffer): void;
  };
  events
    .addEventListener("sharedbufferreceived", onSharedBuffer);

  pollTimer = window.setInterval(() => {
    if (!layout || !header || !data) return;
    const now = performance.now();
    if (lastPollAt && now - lastPollAt > LATE_POLL_MS) latePolls++;
    lastPollAt = now;
    const result = readNewFrames(header, data, layout, readFrame);
    readFrame = result.nextReadFrame;
    if (result.samples.length > 0) node.port.postMessage(result.samples, [result.samples.buffer]);
  }, 10);

  const track = destination.stream.getAudioTracks()[0];
  statsByTrack.set(track, () => ({ ...reader, latePolls, windowsGlitches: header && layout ? readWindowsGlitches(header, layout) : null }));
  const originalStop = track.stop.bind(track);
  track.stop = () => {
    if (pollTimer !== null) window.clearInterval(pollTimer);
    events.removeEventListener("sharedbufferreceived", onSharedBuffer);
    if (raw) events.releaseBuffer?.(raw);
    raw = null;
    header = null; // o buffer foi devolvido: não ler mais
    data = null;
    node.disconnect();
    originalStop();
  };
  return track;
}

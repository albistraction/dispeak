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

const RING_READER_WORKLET_SOURCE = `
class ConcordRingReaderProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.queue = []; this.readOffset = 0; this.port.onmessage = (e) => this.queue.push(e.data); }
  process(_inputs, outputs) {
    const [left, right] = outputs[0];
    let frame = 0;
    while (frame < left.length) {
      if (this.queue.length === 0) { for (; frame < left.length; frame++) { left[frame] = 0; if (right) right[frame] = 0; } break; }
      const chunk = this.queue[0];
      const framesInChunk = chunk.length / 2;
      const available = framesInChunk - this.readOffset;
      const toCopy = Math.min(available, left.length - frame);
      for (let i = 0; i < toCopy; i++) { left[frame + i] = chunk[(this.readOffset + i) * 2]; if (right) right[frame + i] = chunk[(this.readOffset + i) * 2 + 1]; }
      frame += toCopy;
      this.readOffset += toCopy;
      if (this.readOffset >= framesInChunk) { this.queue.shift(); this.readOffset = 0; }
    }
    return true;
  }
}
registerProcessor("concord-ring-reader", ConcordRingReaderProcessor);
`;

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

  const node = new AudioWorkletNode(audioContext, "concord-ring-reader", { numberOfOutputs: 1, outputChannelCount: [2] });
  const destination = audioContext.createMediaStreamDestination();
  node.connect(destination);

  let layout: DesktopAudioRingLayout | null = null;
  let header: DataView | null = null;
  let data: Float32Array | null = null;
  let readFrame = 0;
  let pollTimer: number | null = null;
  let raw: ArrayBuffer | null = null;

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
    const result = readNewFrames(header, data, layout, readFrame);
    readFrame = result.nextReadFrame;
    if (result.samples.length > 0) node.port.postMessage(result.samples, [result.samples.buffer]);
  }, 10);

  const track = destination.stream.getAudioTracks()[0];
  const originalStop = track.stop.bind(track);
  track.stop = () => {
    if (pollTimer !== null) window.clearInterval(pollTimer);
    events.removeEventListener("sharedbufferreceived", onSharedBuffer);
    if (raw) events.releaseBuffer?.(raw);
    raw = null;
    node.disconnect();
    originalStop();
  };
  return track;
}

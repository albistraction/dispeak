/**
 * Consumidor do shared buffer de vídeo do Concord Desktop
 * (desktop/Concord.Desktop/Bridge/NativeVideoBridge.cs e o layout em
 * VideoSharedBufferLayout.cs). Usa `MediaStreamTrackGenerator` (Breakout Box),
 * disponível no Chromium que alimenta o WebView2, para virar uma
 * `MediaStreamTrack` de verdade sem `<canvas>` nem `captureStream()`.
 *
 * Três layouts, porque a página é publicada separada do app nativo (o desktop
 * carrega a web ao vivo) e precisa funcionar com todas as versões instaladas:
 * - versão 3 (atual): a 2 com o formato por quadro no metadado do slot
 *   ([20..24): 0 = BGRA, 1 = NV12). O app converte para NV12 na GPU, e o
 *   Chromium deixa de converter BGRA→NV12 na CPU antes do encoder.
 * - versão 2 (app 1.0.4 e anteriores): três slots com seq-lock por slot, só
 *   BGRA. O nativo escreve o próximo quadro num slot diferente do que o JS
 *   está copiando (sem tearing) e o JS lê todos os quadros não lidos de uma
 *   vez (um tick do timer atrasado pela thread principal não perde quadro).
 * - versão 1 (app antigo): buffer único, "último quadro vence".
 */
export interface DesktopVideoFrameLayout { headerBytes: number; capacityBytes: number }
export interface SlottedVideoFrameLayout { version: 2 | 3; headerBytes: number; slotCount: number; slotBytes: number; totalBytes: number }

/**
 * `additionalData` de `PostSharedBufferToScript` chega no evento
 * `sharedbufferreceived` já como valor JS (o WebView2 desserializa sozinho,
 * igual `PostWebMessageAsJson`/`postMessage` — o sufixo "AsJson" nos dois
 * casos descreve o formato de saída do lado nativo, não algo que o lado web
 * precise re-parsear). Um `JSON.parse` aqui lançava
 * `SyntaxError: "[object Object]" is not valid JSON` sempre — silenciosamente
 * capturado como "layout nunca chega", nunca resolvido enquanto o vídeo em si
 * publicava com sucesso do lado nativo.
 */
export function parseVideoLayout(additionalData: unknown): DesktopVideoFrameLayout | SlottedVideoFrameLayout {
  const parsed = additionalData as Partial<DesktopVideoFrameLayout & SlottedVideoFrameLayout>;
  if (parsed?.version === 2 || parsed?.version === 3) {
    const { version, headerBytes, slotCount, slotBytes, totalBytes } = parsed;
    if (!headerBytes || !slotCount || slotCount < 2 || !slotBytes || !totalBytes || headerBytes + slotCount * slotBytes > totalBytes) throw new Error("Layout do buffer de vídeo nativo veio incompleto.");
    return { version, headerBytes, slotCount, slotBytes, totalBytes };
  }
  if (parsed?.headerBytes === undefined || !parsed.capacityBytes) throw new Error("Layout do buffer de vídeo nativo veio incompleto.");
  return parsed as DesktopVideoFrameLayout;
}

/** O mesmo evento `sharedbufferreceived` também entrega o ring de áudio: só estes são de vídeo. */
export function isVideoLayoutData(additionalData: unknown): boolean {
  const candidate = additionalData as { kind?: unknown; capacityBytes?: unknown } | null | undefined;
  return candidate?.kind === "video" || Boolean(candidate?.capacityBytes);
}

export function isSlottedLayout(layout: DesktopVideoFrameLayout | SlottedVideoFrameLayout): layout is SlottedVideoFrameLayout {
  const { version } = layout as SlottedVideoFrameLayout;
  return version === 2 || version === 3;
}

export interface LatestFrameHeader { frameCounter: number; width: number; height: number; timestampMicros: bigint }

/** Cabeçalho da versão 1 (app nativo antigo). */
export function readFrameHeader(header: DataView): LatestFrameHeader {
  return {
    frameCounter: header.getUint32(0, true) >>> 0,
    width: header.getInt32(4, true),
    height: header.getInt32(8, true),
    // Instante real de captura do quadro (ver NativeVideoBridge.PublishFrame),
    // não o instante em que este tick de polling rodou — usado como timestamp
    // do VideoFrame abaixo.
    timestampMicros: header.getBigInt64(16, true),
  };
}

const SLOT_METADATA_OFFSET = 16;
const SLOT_METADATA_BYTES = 32;

/**
 * Quadros da versão 2 que ainda dá para ler, em ordem. O nativo escreve o
 * quadro n no slot n % slotCount; enquanto escreve o próximo (latest + 1), ele
 * está sobrescrevendo o slot de latest + 1 - slotCount — então só os
 * slotCount - 1 quadros mais novos são seguros. Os mais antigos que isso já
 * foram (ou estão sendo) sobrescritos.
 */
export function framesToRead(latestFrame: number, lastReadFrame: number, slotCount: number): number[] {
  if (latestFrame <= 0 || latestFrame <= lastReadFrame) return [];
  const first = Math.max(lastReadFrame + 1, latestFrame - (slotCount - 2), 1);
  const frames: number[] = [];
  for (let frame = first; frame <= latestFrame; frame++) frames.push(frame);
  return frames;
}

export type NativePixelFormat = "BGRA" | "NV12";
export interface SlotFrame { frame: number; width: number; height: number; stride: number; timestampMicros: bigint; pixelOffset: number; format: NativePixelFormat; byteLength: number }

/**
 * Tamanho em bytes de um quadro com linhas de `stride` bytes. NV12: plano Y
 * (`height` linhas) e, logo depois em `stride·height`, o plano UV intercalado
 * (`height/2` linhas, mesmo stride). Null quando as dimensões não servem para
 * o formato (NV12 é 4:2:0: lados pares; a linha cabe a largura útil).
 */
export function nativeFrameBytes(format: NativePixelFormat, width: number, height: number, stride: number): number | null {
  if (width <= 0 || height <= 0) return null;
  if (format === "BGRA") return stride >= width * 4 ? stride * height : null;
  if (width % 2 !== 0 || height % 2 !== 0 || stride < width) return null;
  return stride * height * 3 / 2;
}

/** Metadados do quadro `frame` se o slot dele terminou de ser escrito com ESTE quadro; null se já é outro. */
export function readSlotFrame(view: DataView, layout: SlottedVideoFrameLayout, frame: number): SlotFrame | null {
  const slot = frame % layout.slotCount;
  const meta = SLOT_METADATA_OFFSET + slot * SLOT_METADATA_BYTES;
  if (view.getUint32(meta + 4, true) !== frame) return null; // endFrame: o slot não guarda (mais) este quadro
  const width = view.getInt32(meta + 8, true);
  const height = view.getInt32(meta + 12, true);
  const stride = view.getInt32(meta + 16, true);
  // A versão 2 só tem BGRA (o campo é sempre 0); código desconhecido = app mais novo: ignora o quadro.
  const code = layout.version === 3 ? view.getInt32(meta + 20, true) : 0;
  const format: NativePixelFormat | null = code === 0 ? "BGRA" : code === 1 ? "NV12" : null;
  if (!format) return null;
  const byteLength = nativeFrameBytes(format, width, height, stride);
  if (byteLength === null || byteLength > layout.slotBytes) return null;
  return { frame, width, height, stride, timestampMicros: view.getBigInt64(meta + 24, true), pixelOffset: layout.headerBytes + slot * layout.slotBytes, format, byteLength };
}

/**
 * `VideoFrameInit` de um quadro nativo. NV12 vai com os dois planos em
 * `layout` e espaço de cor BT.709 de faixa limitada (o que o video processor
 * do app gera), sem `alpha`. BGRA mantém `alpha: "discard"`: a textura do DXGI
 * Desktop Duplication normalmente vem com o byte de alfa zerado (conteúdo de
 * desktop é opaco, o driver não preenche esse canal) e, sem "discard" (o padrão
 * é "keep"), isso é lido como transparência total e o quadro sai 100% preto.
 */
export function nativeVideoFrameInit(format: NativePixelFormat, width: number, height: number, stride: number, timestamp: number) {
  if (format === "NV12") {
    return {
      format, codedWidth: width, codedHeight: height, timestamp,
      layout: [{ offset: 0, stride }, { offset: stride * height, stride }],
      colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false },
    } as const;
  }
  return { format, codedWidth: width, codedHeight: height, timestamp, layout: [{ offset: 0, stride }], alpha: "discard" } as const;
}

/**
 * Segunda metade do seq-lock: depois de copiar os pixels (o `VideoFrame` copia
 * no construtor), o `beginFrame` do slot ainda é o mesmo quadro? Se o nativo
 * começou a escrever outro quadro ali durante a cópia, o begin mudou e a cópia
 * pode estar rasgada — descarta.
 */
export function slotStillHolds(view: DataView, layout: SlottedVideoFrameLayout, frame: number): boolean {
  return view.getUint32(SLOT_METADATA_OFFSET + (frame % layout.slotCount) * SLOT_METADATA_BYTES, true) === frame;
}

/**
 * Janela parada (página do navegador sem mudar, texto, menu): a captura do Windows só
 * entrega quadro quando o conteúdo muda, e sem quadro quem assiste via "Carregando…"
 * (STREAM_STALL_LOADING_MS, 1,5 s) com a conexão perfeita. Enquanto a fonte está parada,
 * o último quadro é reenviado a cada IDLE_REPEAT_MS — com folga sob esse limite. Quadro
 * idêntico custa poucos bytes ao encoder e ainda deixa ele refinar a nitidez da imagem parada.
 */
export const IDLE_REPEAT_MS = 250;

export function idleRepeatDue(nowMs: number, lastWriteAtMs: number | null): boolean {
  return lastWriteAtMs !== null && nowMs - lastWriteAtMs >= IDLE_REPEAT_MS;
}

/** Timestamp do quadro repetido: segue o relógio real desde o último escrito, sempre crescente. */
export function repeatTimestampMicros(lastTimestampMicros: number, elapsedMs: number): number {
  return Math.max(lastTimestampMicros + 1, lastTimestampMicros + Math.round(elapsedMs * 1000));
}

export async function createDesktopGameVideoTrack(): Promise<MediaStreamTrack> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- MediaStreamTrackGenerator ainda não tem lib.dom.d.ts completo em todo TS
  const generator = new (window as any).MediaStreamTrackGenerator({ kind: "video" });
  const writer = generator.writable.getWriter();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- idem MediaStreamTrackGenerator
  const VideoFrameCtor = (window as any).VideoFrame;

  let layout: DesktopVideoFrameLayout | SlottedVideoFrameLayout | null = null;
  let raw: ArrayBuffer | null = null;
  let lastFrame = -1;
  let timer: number | null = null;
  let firstTimestampMicros: bigint | null = null;
  let lastTimestampMicros = -1;
  let stopped = false;

  const webview = window.chrome!.webview!;
  const onSharedBuffer = (event: { getBuffer(): ArrayBuffer; additionalData: unknown }) => {
    if (!isVideoLayoutData(event.additionalData)) return;
    try {
      if (raw) (webview as unknown as { releaseBuffer?(buffer: ArrayBuffer): void }).releaseBuffer?.(raw);
      layout = parseVideoLayout(event.additionalData);
      raw = event.getBuffer();
      // Buffer novo recomeça a numeração: 0 na versão 2 (quadros começam em 1), -1 na versão 1.
      lastFrame = isSlottedLayout(layout) ? 0 : -1;
    } catch { /* buffer inválido: aguarda a próxima sessão nativa */ }
  };
  const events = webview as unknown as {
    addEventListener(type: "sharedbufferreceived", listener: typeof onSharedBuffer): void;
    removeEventListener(type: "sharedbufferreceived", listener: typeof onSharedBuffer): void;
    releaseBuffer?(buffer: ArrayBuffer): void;
  };
  events
    .addEventListener("sharedbufferreceived", onSharedBuffer);

  // timestamp usa o instante REAL de captura (do buffer), não performance.now()
  // no momento deste tick — quadros novos chegam em intervalos irregulares, e
  // carimbar com o horário do polling dava espaçamento artificial e errático
  // entre quadros, que o pacer/jitter buffer do WebRTC de quem assiste lia
  // como "trava e depois pula".
  const nextTimestamp = (timestampMicros: bigint) => {
    firstTimestampMicros ??= timestampMicros;
    lastTimestampMicros = Math.max(lastTimestampMicros + 1, Number(timestampMicros - firstTimestampMicros));
    return lastTimestampMicros;
  };
  // O VideoFrame copia os bytes no construtor; em NV12 a cópia é de 1,5 B/px
  // e não há conversão de cor na CPU (ver nativeVideoFrameInit).
  const makeFrame = (data: Uint8Array, format: NativePixelFormat, width: number, height: number, stride: number, timestampMicros: bigint) =>
    new VideoFrameCtor(data, nativeVideoFrameInit(format, width, height, stride, nextTimestamp(timestampMicros))) as VideoFrame;

  const collectSlotted = (buffer: ArrayBuffer, current: SlottedVideoFrameLayout): VideoFrame[] => {
    const view = new DataView(buffer, 0, current.headerBytes);
    const latest = view.getUint32(0, true);
    const frames: VideoFrame[] = [];
    for (const number of framesToRead(latest, lastFrame, current.slotCount)) {
      const slot = readSlotFrame(view, current, number);
      if (!slot) continue;
      const frame = makeFrame(new Uint8Array(buffer, slot.pixelOffset, slot.byteLength), slot.format, slot.width, slot.height, slot.stride, slot.timestampMicros);
      if (slotStillHolds(view, current, number)) frames.push(frame);
      else frame.close(); // sobrescrito durante a cópia: sairia rasgado
    }
    lastFrame = Math.max(lastFrame, latest);
    return frames;
  };

  const collectLegacy = (buffer: ArrayBuffer, current: DesktopVideoFrameLayout): VideoFrame[] => {
    const { frameCounter, width, height, timestampMicros } = readFrameHeader(new DataView(buffer, 0, current.headerBytes));
    if (frameCounter === lastFrame || width <= 0 || height <= 0) return [];
    lastFrame = frameCounter;
    return [makeFrame(new Uint8Array(buffer, current.headerBytes, width * height * 4), "BGRA", width, height, width * 4, timestampMicros)];
  };

  // Clone do último quadro escrito (o original é fechado depois do write), para repetir com a fonte parada.
  let lastWritten: VideoFrame | null = null;
  let lastWriteAt: number | null = null;
  const remember = (frame: VideoFrame) => {
    lastWritten?.close();
    lastWritten = frame.clone();
    lastWriteAt = performance.now();
  };
  const idleRepeat = (): VideoFrame[] => {
    const now = performance.now();
    if (!lastWritten || lastWriteAt === null || !idleRepeatDue(now, lastWriteAt)) return [];
    lastTimestampMicros = repeatTimestampMicros(lastTimestampMicros, now - lastWriteAt);
    return [new VideoFrameCtor(lastWritten, { timestamp: lastTimestampMicros }) as VideoFrame];
  };

  let writeInFlight = false;
  timer = window.setInterval(async () => {
    // Sem isto, um writer.write(frame) lento (o encoder segurando por
    // backpressure) deixa vários ticks assíncronos sobrepostos rodarem ao
    // mesmo tempo, escrevendo quadros fora de ordem. Na versão 2 o tick
    // pulado não perde quadro: o próximo lê os que ficaram nos slots.
    if (writeInFlight || !layout || !raw || stopped) return;
    let frames: VideoFrame[] = [];
    try {
      frames = isSlottedLayout(layout) ? collectSlotted(raw, layout) : collectLegacy(raw, layout);
    } catch { /* buffer trocado/liberado no meio da leitura: o próximo tick lê o novo */ }
    if (frames.length === 0) {
      try { frames = idleRepeat(); } catch { /* clone já fechado: espera o próximo quadro real */ }
      if (frames.length === 0) return;
    }
    writeInFlight = true;
    try {
      for (const frame of frames) { remember(frame); await writer.write(frame); }
    } catch { /* faixa encerrada: o stop() abaixo já limpa o resto */ } finally {
      for (const frame of frames) frame.close();
      writeInFlight = false;
    }
    // 16ms (~62,5Hz de checagem): a Desktop Duplication só entrega quadro novo
    // quando a tela muda (no máximo ~60fps). Mais rápido que isto só gastava
    // CPU do WebView2; o atraso de um tick é absorvido pelos slots da versão 2.
  }, 16);

  const track = generator as MediaStreamTrack;
  const originalStop = track.stop.bind(track);
  track.stop = () => {
    stopped = true;
    if (timer !== null) window.clearInterval(timer);
    events.removeEventListener("sharedbufferreceived", onSharedBuffer);
    if (raw) events.releaseBuffer?.(raw);
    raw = null;
    lastWritten?.close();
    lastWritten = null;
    void writer.close();
    originalStop();
  };
  return track;
}

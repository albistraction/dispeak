/**
 * Consumidor do shared buffer de vídeo do Concord Desktop
 * (desktop/Concord.Desktop/Bridge/NativeVideoBridge.cs) — "quadro mais recente
 * vence" em vez de ring buffer, porque perder um quadro de vídeo atrasado é
 * aceitável e simplifica a leitura. Usa `MediaStreamTrackGenerator` (Breakout
 * Box), disponível no Chromium que alimenta o WebView2, para virar uma
 * `MediaStreamTrack` de verdade sem `<canvas>` nem `captureStream()`.
 */
export interface DesktopVideoFrameLayout { headerBytes: number; capacityBytes: number }

export function parseVideoLayout(additionalDataJson: string): DesktopVideoFrameLayout {
  const parsed = JSON.parse(additionalDataJson) as Partial<DesktopVideoFrameLayout>;
  if (parsed.headerBytes === undefined || !parsed.capacityBytes) throw new Error("Layout do buffer de vídeo nativo veio incompleto.");
  return parsed as DesktopVideoFrameLayout;
}

export interface LatestFrameHeader { frameCounter: number; width: number; height: number }

export function readFrameHeader(header: DataView): LatestFrameHeader {
  return { frameCounter: header.getUint32(0, true) >>> 0, width: header.getInt32(4, true), height: header.getInt32(8, true) };
}

export async function createDesktopGameVideoTrack(): Promise<MediaStreamTrack> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- MediaStreamTrackGenerator ainda não tem lib.dom.d.ts completo em todo TS
  const generator = new (window as any).MediaStreamTrackGenerator({ kind: "video" });
  const writer = generator.writable.getWriter();

  let layout: DesktopVideoFrameLayout | null = null;
  let raw: ArrayBuffer | null = null;
  let lastFrameCounter = -1;
  let timer: number | null = null;

  const webview = window.chrome!.webview!;
  const onSharedBuffer = (event: { getBuffer(): ArrayBuffer; additionalData: string }) => {
    layout = parseVideoLayout(event.additionalData);
    raw = event.getBuffer();
    lastFrameCounter = -1;
  };
  (webview as unknown as { addEventListener(type: "sharedbufferreceived", listener: typeof onSharedBuffer): void })
    .addEventListener("sharedbufferreceived", onSharedBuffer);

  timer = window.setInterval(async () => {
    if (!layout || !raw) return;
    const header = new DataView(raw, 0, layout.headerBytes);
    const { frameCounter, width, height } = readFrameHeader(header);
    if (frameCounter === lastFrameCounter || width <= 0 || height <= 0) return;
    lastFrameCounter = frameCounter;

    const bgra = new Uint8Array(raw, layout.headerBytes, width * height * 4);
    // alpha: "discard" é essencial aqui — a textura que o Windows Graphics
    // Capture entrega pra tela/janela inteira normalmente vem com o byte de
    // alfa zerado (conteúdo de desktop é opaco por natureza, o driver não se
    // importa em preencher esse canal). Sem "discard" (o padrão do VideoFrame
    // é "keep"), isso é lido como transparência total — o quadro renderiza
    // 100% preto tanto no preview local quanto pra quem assiste, mesmo com
    // RGB correto por baixo (por isso IsLikelyBlankFrame nunca disparava: ele
    // só olha RGB, e o RGB nunca esteve realmente em branco).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- idem MediaStreamTrackGenerator
    const frame = new (window as any).VideoFrame(bgra, { format: "BGRA", codedWidth: width, codedHeight: height, timestamp: performance.now() * 1000, alpha: "discard" });
    try { await writer.write(frame); } finally { frame.close(); }
  }, 33);

  const track = generator as MediaStreamTrack;
  const originalStop = track.stop.bind(track);
  track.stop = () => {
    if (timer !== null) window.clearInterval(timer);
    void writer.close();
    originalStop();
  };
  return track;
}

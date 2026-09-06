/**
 * Consumidor do shared buffer de vídeo do Concord Desktop
 * (desktop/Concord.Desktop/Bridge/NativeVideoBridge.cs) — "quadro mais recente
 * vence" em vez de ring buffer, porque perder um quadro de vídeo atrasado é
 * aceitável e simplifica a leitura. Usa `MediaStreamTrackGenerator` (Breakout
 * Box), disponível no Chromium que alimenta o WebView2, para virar uma
 * `MediaStreamTrack` de verdade sem `<canvas>` nem `captureStream()`.
 */
export interface DesktopVideoFrameLayout { headerBytes: number; capacityBytes: number }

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
export function parseVideoLayout(additionalData: unknown): DesktopVideoFrameLayout {
  const parsed = additionalData as Partial<DesktopVideoFrameLayout>;
  if (parsed?.headerBytes === undefined || !parsed.capacityBytes) throw new Error("Layout do buffer de vídeo nativo veio incompleto.");
  return parsed as DesktopVideoFrameLayout;
}

export interface LatestFrameHeader { frameCounter: number; width: number; height: number; timestampMicros: bigint }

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

/** DIAGNÓSTICO TEMPORÁRIO — mesmo painel acumulado que os avisos nativos usam
 * (room-client.tsx cria #concord-video-diagnostic-log), pra ver TUDO numa
 * timeline só: se o lado nativo publica mas o JS nunca lê, ou lê mas nunca
 * escreve, ou escreve mas dá erro — sem depender de nada do React, caso o
 * bug esteja em algo que quebra o próprio caminho de estado. Remover depois
 * de achar a causa real da tela preta. */
function logVideoDiagnostic(text: string) {
  let panel = document.getElementById("concord-video-diagnostic-log");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "concord-video-diagnostic-log";
    panel.style.cssText = "position:fixed;top:8px;left:8px;z-index:999999;max-width:92vw;max-height:60vh;overflow-y:auto;padding:10px 12px;background:rgba(0,0,0,.92);color:#0f0;font:11px/1.5 monospace;white-space:pre-wrap;border:2px solid #0f0;pointer-events:none;";
    document.body.appendChild(panel);
  }
  const line = document.createElement("div");
  line.style.color = "#6cf";
  line.textContent = `${new Date().toISOString().slice(11, 23)} [JS] ${text}`;
  panel.appendChild(line);
  while (panel.childNodes.length > 40) panel.removeChild(panel.firstChild!);
  panel.scrollTop = panel.scrollHeight;
}

export async function createDesktopGameVideoTrack(): Promise<MediaStreamTrack> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- MediaStreamTrackGenerator ainda não tem lib.dom.d.ts completo em todo TS
  const generator = new (window as any).MediaStreamTrackGenerator({ kind: "video" });
  const writer = generator.writable.getWriter();

  let layout: DesktopVideoFrameLayout | null = null;
  let raw: ArrayBuffer | null = null;
  let lastFrameCounter = -1;
  let timer: number | null = null;
  let framesSeen = 0;

  logVideoDiagnostic(`createDesktopGameVideoTrack iniciado, MediaStreamTrackGenerator=${typeof (window as any).MediaStreamTrackGenerator} VideoFrame=${typeof (window as any).VideoFrame}`);

  const webview = window.chrome!.webview!;
  const onSharedBuffer = (event: { getBuffer(): ArrayBuffer; additionalData: unknown }) => {
    try {
      layout = parseVideoLayout(event.additionalData);
      raw = event.getBuffer();
      lastFrameCounter = -1;
      logVideoDiagnostic(`sharedbufferreceived OK additionalData=${JSON.stringify(event.additionalData)} rawBytes=${raw.byteLength}`);
    } catch (err) {
      logVideoDiagnostic(`sharedbufferreceived ERRO: ${err instanceof Error ? `${err.name} ${err.message}` : String(err)} additionalData=${JSON.stringify(event.additionalData)}`);
    }
  };
  (webview as unknown as { addEventListener(type: "sharedbufferreceived", listener: typeof onSharedBuffer): void })
    .addEventListener("sharedbufferreceived", onSharedBuffer);

  let intervalTicks = 0;
  let writeInFlight = false;
  timer = window.setInterval(async () => {
    intervalTicks++;
    // Sem isto, um writer.write(frame) lento (o encoder segurando por
    // backpressure) deixa vários ticks assíncronos sobrepostos rodarem ao
    // mesmo tempo — cada um lendo o mesmo buffer, escrevendo quadros fora de
    // ordem/atrasados no writer, o que lido como "meio travado" por quem
    // assiste mesmo com dados chegando direitinho.
    if (writeInFlight) return;
    try {
      if (!layout || !raw) { if (intervalTicks <= 5 || intervalTicks % 90 === 0) logVideoDiagnostic(`tick #${intervalTicks} sem layout/raw ainda (layout=${!!layout} raw=${!!raw})`); return; }
      const header = new DataView(raw, 0, layout.headerBytes);
      const { frameCounter, width, height, timestampMicros } = readFrameHeader(header);
      if (frameCounter === lastFrameCounter || width <= 0 || height <= 0) {
        if (intervalTicks <= 5) logVideoDiagnostic(`tick #${intervalTicks} sem quadro novo: frameCounter=${frameCounter} last=${lastFrameCounter} ${width}x${height}`);
        return;
      }
      lastFrameCounter = frameCounter;

      const bgra = new Uint8Array(raw, layout.headerBytes, width * height * 4);
      framesSeen++;
      if (framesSeen <= 5 || framesSeen % 60 === 0) {
        logVideoDiagnostic(`quadro JS #${framesSeen} counter=${frameCounter} ${width}x${height} primeiros8=[${Array.from(bgra.slice(0, 8)).join(",")}]`);
      }
      // alpha: "discard" é essencial aqui — a textura que o Windows Graphics
      // Capture entrega pra tela/janela inteira normalmente vem com o byte de
      // alfa zerado (conteúdo de desktop é opaco por natureza, o driver não se
      // importa em preencher esse canal). Sem "discard" (o padrão do VideoFrame
      // é "keep"), isso é lido como transparência total — o quadro renderiza
      // 100% preto tanto no preview local quanto pra quem assiste, mesmo com
      // RGB correto por baixo.
      // timestamp usa o instante REAL de captura (lido do header), não
      // performance.now() no momento deste tick — o polling roda num timer
      // fixo de 8ms, mas quadros novos só chegam quando a tela realmente
      // muda, em intervalos irregulares; carimbar com o horário do polling
      // dava espaçamento artificial e errático entre quadros, o que o
      // pacer/jitter buffer do WebRTC de quem assiste lia como "trava e
      // depois pula" — exatamente o sintoma relatado.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- idem MediaStreamTrackGenerator
      const frame = new (window as any).VideoFrame(bgra, { format: "BGRA", codedWidth: width, codedHeight: height, timestamp: Number(timestampMicros), alpha: "discard" });
      writeInFlight = true;
      try {
        await writer.write(frame);
        if (framesSeen <= 5 || framesSeen % 60 === 0) logVideoDiagnostic(`quadro JS #${framesSeen} escrito no writer OK`);
      } finally { frame.close(); writeInFlight = false; }
    } catch (err) {
      writeInFlight = false;
      logVideoDiagnostic(`tick #${intervalTicks} EXCEÇÃO: ${err instanceof Error ? `${err.name} ${err.message}` : String(err)}`);
    }
    // 16ms (~62,5Hz de checagem) — 8ms (125Hz) rodava o dobro de rápido do
    // que qualquer conteúdo real pode mudar (nenhum monitor atualiza acima de
    // ~60fps/16,6ms, e a Desktop Duplication só entrega quadro novo quando a
    // tela realmente muda), sem ganhar nenhum quadro a mais capturado — só
    // custava CPU do processo do WebView2 rodando esse timer o tempo inteiro
    // da transmissão. 16ms ainda cobre até 60fps de captura sem ser o próprio
    // polling a virar o teto.
  }, 16);

  const track = generator as MediaStreamTrack;
  const originalStop = track.stop.bind(track);
  track.stop = () => {
    if (timer !== null) window.clearInterval(timer);
    void writer.close();
    originalStop();
  };
  return track;
}

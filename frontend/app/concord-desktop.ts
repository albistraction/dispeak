/**
 * Ponte para o app desktop do Dispeak (WPF + WebView2). Só existe
 * `window.dispeakDesktop` dentro do app nativo — a versão web comum roda sem
 * nada disto, `chrome.webview` nunca existe num navegador normal.
 */
export type CaptureSource = { kind: "window" | "screen"; processId: number; windowHandle: number; processName: string; windowTitle: string; iconBase64: string | null; thumbnailBase64: string | null };
export type CaptureState = { state: "Idle" | "Starting" | "Capturing" | "Stopping" | "Failed"; processId: number | null; audioLevel: number; reason: string | null; audioAvailable: boolean };
export type CaptureErrorInfo = { code: string; message: string };
/** ~1×/s durante a captura nativa: quadros/s que o Windows entregou (fonte) e que foram publicados. */
/** `sourceMinimized`: a janela transmitida está minimizada (app nativo 1.0.16+; ausente = false). */
export type CaptureStats = { sourceFps: number; publishedFps: number; sourceMinimized: boolean };
export type CaptureStartOutcome = { audioAvailable: boolean; warning: string | null };
type Capabilities = { appVersion: string; osBuild: string; processLoopbackSupported: boolean; windowCaptureSupported: boolean; devToolsEnabled: boolean };

export type CaptureSourcesResult = { sources: CaptureSource[]; diagnostic: string | null };
/** Pedido do menu da bandeja do app desktop (mensagem nativa `shell.audioCommand`). */
export type TrayAudioAction = "toggleMic" | "toggleOutput";

interface ConcordDesktopBridge {
  listCaptureSources(): Promise<CaptureSourcesResult>;
  startGameCapture(source: CaptureSource, quality: 480 | 720 | 1080, fps: 15 | 30 | 60): Promise<CaptureStartOutcome>;
  stopGameCapture(): Promise<void>;
  getVersion(): string;
  getCapabilities(): Capabilities | null;
  onCaptureState(listener: (state: CaptureState) => void): () => void;
  onCaptureError(listener: (error: CaptureErrorInfo) => void): () => void;
  onCaptureStats(listener: (stats: CaptureStats) => void): () => void;
  /** Nome + avatar do servidor/sala ativo, para a barra de título nativa. */
  reportServerContext(name: string, avatarUrl: string | null): void;
  /** Se o usuário está numa chamada de voz: o app nativo só reinicia para atualizar fora de chamada. */
  reportCallState(inCall: boolean): void;
  /** Mudo do microfone e do áudio (o mesmo da barra do app) e se estou falando na chamada,
   *  para o menu e o ícone da bandeja mostrarem. */
  reportAudioState(micMuted: boolean, outputMuted: boolean, speaking?: boolean): void;
  /** O menu da bandeja pediu para alternar o microfone ou o áudio. */
  onAudioCommand(listener: (action: TrayAudioAction) => void): () => void;
}

const CAPTURE_START_TIMEOUT_MS = 20_000;
const CAPTURE_STOP_TIMEOUT_MS = 10_000;

declare global {
  interface Window {
    dispeakDesktop?: ConcordDesktopBridge;
    chrome?: { webview?: { postMessage(message: unknown): void; addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void } };
  }
}

function createBridge(): ConcordDesktopBridge {
  const webview = window.chrome!.webview!;
  let capabilities: Capabilities | null = null;
  let lastAudioState = "";
  const audioCommandListeners = new Set<(action: TrayAudioAction) => void>();
  const stateListeners = new Set<(state: CaptureState) => void>();
  const errorListeners = new Set<(error: CaptureErrorInfo) => void>();
  const statsListeners = new Set<(stats: CaptureStats) => void>();
  let pendingStart: { resolve: (outcome: CaptureStartOutcome) => void; reject: (reason: Error) => void; timer: number; sourceKind: CaptureSource["kind"] } | null = null;
  let pendingStop: { resolve: () => void; reject: (reason: Error) => void; timer: number } | null = null;
  let pendingStopPromise: Promise<void> | null = null;
  let lastCaptureState: CaptureState["state"] = "Idle";
  let pendingSourcesRequest: { resolve: (result: CaptureSourcesResult) => void; reject: (reason: Error) => void } | null = null;
  let lastServerContext = "";
  let lastCallState: boolean | null = null;

  function post(type: string, payload: Record<string, unknown> = {}) {
    // window.chrome.webview.postMessage já serializa objetos sozinho — o
    // WebView2 entrega isso pro lado nativo como JSON de verdade
    // (CoreWebView2WebMessageReceivedEventArgs.WebMessageAsJson). Passar uma
    // string pré-serializada aqui faz o nativo receber uma string JSON
    // *contendo* JSON (tudo entre aspas e escapado), que nunca bate com um
    // objeto `{"type":...}` na validação — toda mensagem era descartada
    // silenciosamente antes de chegar ao native.ready/capture.listProcesses.
    webview.postMessage({ type, payload });
  }

  webview.addEventListener("message", (event) => {
    // Simetricamente: quando o nativo manda via PostWebMessageAsJson, o
    // WebView2 já entrega event.data como valor JS pronto, não como string —
    // um JSON.parse aqui lançava (dado não é string) e o catch descartava a
    // mensagem inteira em silêncio.
    const envelope = event.data as { type?: string; payload?: unknown } | null;
    if (!envelope || !envelope.type) return;

    if (envelope.type === "native.capabilities") capabilities = envelope.payload as Capabilities;
    else if (envelope.type === "capture.listProcesses") {
      const payload = envelope.payload as { sources?: CaptureSource[]; diagnostic?: string | null } | undefined;
      pendingSourcesRequest?.resolve({ sources: payload?.sources ?? [], diagnostic: payload?.diagnostic ?? null });
      pendingSourcesRequest = null;
    }
    else if (envelope.type === "capture.state") {
      const state = envelope.payload as CaptureState;
      lastCaptureState = state.state;
      stateListeners.forEach((listener) => listener(state));
      if (state.state === "Capturing" && pendingStart) {
        window.clearTimeout(pendingStart.timer);
        pendingStart.resolve({ audioAvailable: state.audioAvailable ?? pendingStart.sourceKind === "window", warning: state.reason });
        pendingStart = null;
      } else if ((state.state === "Failed" || state.state === "Idle") && pendingStart) {
        window.clearTimeout(pendingStart.timer);
        pendingStart.reject(new Error(state.reason ?? "A captura nativa terminou antes de iniciar."));
        pendingStart = null;
      }
      if (state.state === "Idle" && pendingStop) {
        window.clearTimeout(pendingStop.timer);
        pendingStop.resolve();
        pendingStop = null;
        pendingStopPromise = null;
      }
    }
    else if (envelope.type === "capture.stats") {
      const stats = envelope.payload as Partial<CaptureStats> | undefined;
      if (typeof stats?.sourceFps === "number" && typeof stats.publishedFps === "number") statsListeners.forEach((listener) => listener({ sourceFps: stats.sourceFps!, publishedFps: stats.publishedFps!, sourceMinimized: stats.sourceMinimized === true }));
    }
    else if (envelope.type === "shell.audioCommand") {
      // Só as duas ações conhecidas; qualquer outra coisa é descartada.
      const action = (envelope.payload as { action?: unknown } | undefined)?.action;
      if (action === "toggleMic" || action === "toggleOutput") audioCommandListeners.forEach((listener) => listener(action));
    }
    else if (envelope.type === "capture.error") {
      const error = envelope.payload as CaptureErrorInfo;
      errorListeners.forEach((listener) => listener(error));
      if (pendingStart) {
        window.clearTimeout(pendingStart.timer);
        pendingStart.reject(new Error(error.message));
        pendingStart = null;
      }
    }
  });

  post("native.ready");

  return {
    listCaptureSources() {
      return new Promise<CaptureSourcesResult>((resolve, reject) => {
        pendingSourcesRequest = { resolve, reject };
        post("capture.listProcesses");
        setTimeout(() => {
          if (pendingSourcesRequest?.resolve === resolve) { pendingSourcesRequest = null; reject(new Error("Tempo esgotado ao listar janelas capturáveis.")); }
        }, 5000);
      });
    },
    startGameCapture(source, quality, fps) {
      if (pendingStart) return Promise.reject(new Error("A captura nativa já está iniciando."));
      return new Promise<CaptureStartOutcome>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          if (!pendingStart || pendingStart.resolve !== resolve) return;
          pendingStart = null;
          reject(new Error("O Windows não confirmou o início da captura a tempo."));
        }, CAPTURE_START_TIMEOUT_MS);
        pendingStart = { resolve, reject, timer, sourceKind: source.kind };
        post("capture.start", { kind: source.kind, processId: source.processId, windowHandle: source.windowHandle, quality, fps });
      });
    },
    stopGameCapture() {
      if (lastCaptureState === "Idle" || lastCaptureState === "Failed") return Promise.resolve();
      if (pendingStopPromise) return pendingStopPromise;
      pendingStopPromise = new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          if (!pendingStop || pendingStop.resolve !== resolve) return;
          pendingStop = null;
          pendingStopPromise = null;
          reject(new Error("O Windows não confirmou o encerramento da captura a tempo."));
        }, CAPTURE_STOP_TIMEOUT_MS);
        pendingStop = { resolve, reject, timer };
        post("capture.stop");
      });
      return pendingStopPromise;
    },
    getVersion() { return capabilities?.appVersion ?? ""; },
    getCapabilities() { return capabilities; },
    onCaptureState(listener) { stateListeners.add(listener); return () => stateListeners.delete(listener); },
    onCaptureError(listener) { errorListeners.add(listener); return () => errorListeners.delete(listener); },
    onCaptureStats(listener) { statsListeners.add(listener); return () => statsListeners.delete(listener); },
    reportServerContext(name, avatarUrl) {
      // Evita reenviar a cada poll de 3s quando nada realmente mudou — o
      // array de servidores/conversas é recriado a cada atualização mesmo
      // sem mudança de conteúdo.
      const key = `${name}${avatarUrl ?? ""}`;
      if (key === lastServerContext) return;
      lastServerContext = key;
      post("shell.serverContext", { name, avatarUrl });
    },
    reportCallState(inCall) {
      if (inCall === lastCallState) return;
      lastCallState = inCall;
      post("shell.callState", { inCall });
    },
    reportAudioState(micMuted, outputMuted, speaking = false) {
      const key = `${micMuted}:${outputMuted}:${speaking}`;
      if (key === lastAudioState) return;
      lastAudioState = key;
      post("shell.audioState", { micMuted, outputMuted, speaking });
    },
    onAudioCommand(listener) { audioCommandListeners.add(listener); return () => audioCommandListeners.delete(listener); },
  };
}

export function isConcordDesktop(): boolean {
  return typeof window !== "undefined" && !!window.chrome?.webview;
}

/** Chame uma vez, cedo (ex.: no módulo de topo de app/room-client.tsx). Idempotente. */
export function ensureConcordDesktopBridge(): ConcordDesktopBridge | undefined {
  if (typeof window === "undefined" || !window.chrome?.webview) return undefined;
  if (!window.dispeakDesktop) window.dispeakDesktop = createBridge();
  return window.dispeakDesktop;
}

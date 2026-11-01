/**
 * Ponte para o Concord Desktop (WPF + WebView2). Só existe
 * `window.concordDesktop` dentro do app nativo — a versão web comum roda sem
 * nada disto, `chrome.webview` nunca existe num navegador normal.
 */
export type CaptureSource = { kind: "window" | "screen"; processId: number; windowHandle: number; processName: string; windowTitle: string; iconBase64: string | null; thumbnailBase64: string | null };
export type CaptureState = { state: "Idle" | "Starting" | "Capturing" | "Stopping" | "Failed"; processId: number | null; audioLevel: number; reason: string | null };
export type CaptureErrorInfo = { code: string; message: string };
type Capabilities = { appVersion: string; osBuild: string; processLoopbackSupported: boolean; windowCaptureSupported: boolean; devToolsEnabled: boolean };

export type CaptureSourcesResult = { sources: CaptureSource[]; diagnostic: string | null };

interface ConcordDesktopBridge {
  listCaptureSources(): Promise<CaptureSourcesResult>;
  startGameCapture(source: CaptureSource, quality: 480 | 720 | 1080, fps: 15 | 30 | 60): Promise<void>;
  stopGameCapture(): Promise<void>;
  getVersion(): string;
  getCapabilities(): Capabilities | null;
  onCaptureState(listener: (state: CaptureState) => void): () => void;
  onCaptureError(listener: (error: CaptureErrorInfo) => void): () => void;
  /** Nome + avatar do servidor/sala ativo, para a barra de título nativa. */
  reportServerContext(name: string, avatarUrl: string | null): void;
  /** Se o usuário está numa chamada de voz: o app nativo só reinicia para atualizar fora de chamada. */
  reportCallState(inCall: boolean): void;
}

declare global {
  interface Window {
    concordDesktop?: ConcordDesktopBridge;
    chrome?: { webview?: { postMessage(message: unknown): void; addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void } };
  }
}

function createBridge(): ConcordDesktopBridge {
  const webview = window.chrome!.webview!;
  let capabilities: Capabilities | null = null;
  const stateListeners = new Set<(state: CaptureState) => void>();
  const errorListeners = new Set<(error: CaptureErrorInfo) => void>();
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
    else if (envelope.type === "capture.state") stateListeners.forEach((listener) => listener(envelope.payload as CaptureState));
    else if (envelope.type === "capture.error") errorListeners.forEach((listener) => listener(envelope.payload as CaptureErrorInfo));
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
    async startGameCapture(source, quality, fps) {
      post("capture.start", { kind: source.kind, processId: source.processId, windowHandle: source.windowHandle, quality, fps });
    },
    async stopGameCapture() {
      post("capture.stop");
    },
    getVersion() { return capabilities?.appVersion ?? ""; },
    getCapabilities() { return capabilities; },
    onCaptureState(listener) { stateListeners.add(listener); return () => stateListeners.delete(listener); },
    onCaptureError(listener) { errorListeners.add(listener); return () => errorListeners.delete(listener); },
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
  };
}

export function isConcordDesktop(): boolean {
  return typeof window !== "undefined" && !!window.chrome?.webview;
}

/** Chame uma vez, cedo (ex.: no módulo de topo de app/room-client.tsx). Idempotente. */
export function ensureConcordDesktopBridge(): ConcordDesktopBridge | undefined {
  if (typeof window === "undefined" || !window.chrome?.webview) return undefined;
  if (!window.concordDesktop) window.concordDesktop = createBridge();
  return window.concordDesktop;
}

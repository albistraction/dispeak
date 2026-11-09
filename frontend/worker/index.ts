/** Entrada do servidor do frontend (roda em `vinext start`): CSP, headers de segurança, versão no ar e otimização de imagem. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { configFromEnv } from "../app/runtime-config";
import { LEGACY_RUNTIME_CONFIG_PATH, RUNTIME_CONFIG_PATH, runtimeConfigResponse } from "./runtime-config-endpoint";
import { LEGACY_VERSION_PATH, VERSION_PATH, versionResponse } from "./version";

interface Env {
  ASSETS: Fetcher;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

/* CSP do Concord. O connect-src não repete domínio de backend à mão: a origem wss: sai da mesma API_URL de runtime que o
   layout entrega ao navegador (ADR 0002), então o WebSocket de sinalização só é liberado para o backend deste ambiente. */

/** `https://api.exemplo` → `wss://api.exemplo` (e `http:` → `ws:`); URL inválida ou de outro esquema → null. */
function socketOriginFor(apiUrl: string | undefined): string | null {
  if (!apiUrl) return null;
  try {
    const url = new URL(apiUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.protocol === "https:" ? "wss:" : "ws:"}//${url.host}`;
  } catch { return null; /* API_URL malformada: sem origem wss extra, o resto da CSP continua valendo */ }
}

// "blob:" em script-src (além de worker-src) é necessário pro AudioWorkletNode do Concord Desktop
// (app/desktop-capture-audio.ts, createDesktopGameAudioTrack) — o worklet é carregado de um Blob URL, e o carregador de
// AudioWorklet do Chromium/WebView2 checa script-src, não só worker-src, apesar do worklet não ser tecnicamente um Worker.
// "blob:" em img-src é necessário pro diálogo de recorte de imagem (app/ui/image-crop-dialog.tsx) carregar o arquivo
// escolhido via URL.createObjectURL antes de gerar o crop final — sem isso o navegador bloqueia o <img>/Image()
// silenciosamente e o onerror dispara "Não foi possível abrir esta imagem." pra qualquer arquivo.
function contentSecurityPolicy(apiUrl: string | undefined): string {
  const socketOrigin = socketOriginFor(apiUrl);
  // localhost fica sempre liberado (dev e o backend local do docker compose); a origem do backend só entra se não for local.
  const connectSrc = ["'self'", "https:", ...(socketOrigin && !/^wss?:\/\/localhost(:|$)/.test(socketOrigin) ? [socketOrigin] : []), "http://localhost:*", "ws://localhost:*"].join(" ");
  return `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://www.youtube.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https: http:; connect-src ${connectSrc}; object-src 'none'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; base-uri 'self'; form-action 'self'`;
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === VERSION_PATH || url.pathname === LEGACY_VERSION_PATH) return versionResponse(typeof process !== "undefined" && process.env ? process.env : {});
    if (url.pathname === RUNTIME_CONFIG_PATH || url.pathname === LEGACY_RUNTIME_CONFIG_PATH) return runtimeConfigResponse(typeof process !== "undefined" && process.env ? process.env : {});

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    const response = await handler.fetch(request, env, ctx);
    const secured = new Response(response.body, response);
    secured.headers.set("Referrer-Policy", "no-referrer");
    secured.headers.set("X-Content-Type-Options", "nosniff");
    secured.headers.set("X-Frame-Options", "DENY");
    secured.headers.set("Permissions-Policy", "camera=(self), microphone=(self), display-capture=(self), geolocation=(), browsing-topics=()");
    secured.headers.set("Cross-Origin-Opener-Policy", "same-origin");
    // A diretiva inteira (e o porquê de cada exceção) está em contentSecurityPolicy, acima; a origem wss: vem da API_URL de runtime, lida a cada requisição.
    secured.headers.set("Content-Security-Policy", contentSecurityPolicy(configFromEnv(typeof process !== "undefined" && process.env ? process.env : {}).apiUrl));
    return secured;
  },
};

export default worker;

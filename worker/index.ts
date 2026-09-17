/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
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

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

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
    // "blob:" em script-src (além de worker-src) é necessário pro
    // AudioWorkletNode do Concord Desktop (app/desktop-capture-audio.ts,
    // createDesktopGameAudioTrack) — o worklet é carregado de um Blob URL, e
    // o carregador de AudioWorklet do Chromium/WebView2 checa script-src, não
    // só worker-src, apesar do worklet não ser tecnicamente um Worker.
    // "blob:" em img-src é necessário pro diálogo de recorte de imagem
    // (app/ui/image-crop-dialog.tsx) carregar o arquivo escolhido via
    // URL.createObjectURL antes de gerar o crop final — sem isso o
    // navegador bloqueia o <img>/Image() silenciosamente e o onerror dispara
    // "Não foi possível abrir esta imagem." pra qualquer arquivo.
    secured.headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://www.youtube.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https: http:; connect-src 'self' https: wss://backend-concord-chat-production.up.railway.app wss://backend-concord-chat-homologacao.up.railway.app http://localhost:* ws://localhost:*; object-src 'none'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; base-uri 'self'; form-action 'self'");
    return secured;
  },
};

export default worker;

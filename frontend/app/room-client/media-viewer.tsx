"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PointerEvent as ReactPointerEvent } from "react";
import { RiCloseFill, RiDownloadFill, RiExternalLinkFill, RiLoader4Fill } from "@remixicon/react";
import { apiUrl } from "../api-client";
import { dismissOnBackdrop, useFocusTrap } from "../overlay-utils";

/** O que o visualizador mostra: imagem/GIF/figurinha do chat ou o `mensagem.txt` de uma mensagem longa. */
export type ViewerMedia =
  | { kind: "image"; url: string; name: string; alt: string }
  | { kind: "text"; url: string; name: string };

/** Imagem do chat para o visualizador: o nome sai do fim da URL (CDN ou `?url=` do proxy) e cai num genérico pelo tipo. */
export function chatImageViewerMedia(kind: "image" | "gif" | "sticker" | "audio" | "file" | null | undefined, url: string): ViewerMedia {
  const fallback = kind === "sticker" ? "figurinha" : kind === "gif" ? "gif.gif" : "imagem";
  let name = fallback;
  try {
    const parsed = new URL(url, "https://dispeak.invalid");
    const inner = parsed.searchParams.get("url");
    const path = inner ? new URL(inner).pathname : parsed.pathname;
    name = decodeURIComponent(path.split("/").pop() || "") || fallback;
  } catch { /* URL estranha: fica o nome genérico */ }
  return { kind: "image", url, name, alt: kind === "sticker" ? "Figurinha enviada" : kind === "gif" ? "GIF enviado no chat" : "Imagem enviada no chat" };
}

/** Quanto do texto o visualizador desenha (o arquivo pode ter até 1 MB; baixar é o caminho para o resto). */
const VIEWER_TEXT_CHARS = 200_000;

const PROXY_MARK = "/api/media/proxy?";

/** Busca um arquivo do chat. Mídia pelo proxy autenticado leva o cookie; CDN público vai sem credenciais e, se ele
 *  recusar a leitura (o bucket público do R2 não manda CORS), tenta de novo pelo proxy do backend, que lê o mesmo arquivo. */
async function fetchChatMedia(url: string): Promise<Response> {
  if (url.includes(PROXY_MARK)) return okOrThrow(await fetch(url, { credentials: "include" }));
  try { return okOrThrow(await fetch(url, { credentials: "omit" })); }
  catch { /* CDN sem CORS ou fora do ar: o proxy do backend é a segunda via */ }
  return okOrThrow(await fetch(`${apiUrl().replace(/\/$/, "")}${PROXY_MARK}url=${encodeURIComponent(url)}`, { credentials: "include" }));
}

function okOrThrow(response: Response) {
  if (!response.ok) throw new Error("Arquivo indisponível");
  return response;
}

/** Texto de um anexo do chat, buscado só quando `enabled`. `null` enquanto carrega; `{ error }` se o CDN recusar (sem CORS, fora do ar). */
export function useAttachmentText(url: string, enabled: boolean) {
  const [result, setResult] = useState<{ url: string; text: string } | { url: string; error: true } | null>(null);
  const loaded = result?.url === url ? result : null;
  useEffect(() => {
    if (!enabled || loaded) return;
    let active = true;
    // arquivo do chat no CDN/proxy de mídia (não é a API JSON: api() mandaria Content-Type JSON e trataria o corpo como JSON)
    void fetchChatMedia(url).then((response) => response.text()).then((text) => { if (active) setResult({ url, text }); })
      .catch(() => { if (active) setResult({ url, error: true }); /* sobra o abrir no navegador */ });
    return () => { active = false; };
  }, [enabled, loaded, url]);
  return loaded;
}

/** Baixa o arquivo com o nome certo. O atributo `download` é ignorado entre origens (CDN), então baixa como blob;
 *  se nem o CDN nem o proxy entregarem, abre no navegador como antes. */
export async function downloadMedia(url: string, name: string) {
  try {
    const response = await fetchChatMedia(url);
    const objectUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer"); // sem CORS no CDN: o navegador baixa/mostra por conta própria
  }
}

const TOOL_CLASS = "grid h-9 w-9 place-items-center rounded-lg text-stone-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-400";

/** Visualizador em tela cheia, por cima do app: a imagem no tamanho que couber ou o texto num painel rolável.
 *  Fecha com Esc, clique fora ou no X. Vai por portal para o body: nenhum ancestral com transform prende o `fixed`. */
export function MediaViewer({ media, onClose }: { media: ViewerMedia | null; onClose(): void }) {
  const layerRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => onClose(), [onClose]);
  useFocusTrap(layerRef, Boolean(media), false, close);
  const text = useAttachmentText(media?.kind === "text" ? media.url : "", media?.kind === "text");
  if (!media || typeof document === "undefined") return null;

  return createPortal(
    <div ref={layerRef} tabIndex={-1} className="fixed inset-0 z-[1100] flex flex-col bg-stone-950/85 outline-none backdrop-blur-[6px] motion-safe:animate-[dispeak-fade-in_140ms_ease-out]" role="dialog" aria-modal="true" aria-label={media.name}
      onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => dismissOnBackdrop(event, close)}>
      <header className="flex shrink-0 items-center gap-2 px-4 py-3" onPointerDown={(event: ReactPointerEvent<HTMLElement>) => dismissOnBackdrop(event, close)}>
        <b className="min-w-0 flex-1 truncate text-sm font-semibold text-stone-100">{media.name}</b>
        <button type="button" className={TOOL_CLASS} onClick={() => void downloadMedia(media.url, media.name)} aria-label={`Baixar ${media.name}`} data-tooltip="Baixar"><RiDownloadFill className="h-5 w-5" /></button>
        <a className={TOOL_CLASS} href={media.url} target="_blank" rel="noreferrer" aria-label="Abrir no navegador" data-tooltip="Abrir no navegador"><RiExternalLinkFill className="h-5 w-5" /></a>
        <button type="button" className={TOOL_CLASS} onClick={close} aria-label="Fechar" data-tooltip="Fechar (Esc)"><RiCloseFill className="h-6 w-6" /></button>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-6" onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => dismissOnBackdrop(event, close)}>
        {media.kind === "image"
          // eslint-disable-next-line @next/next/no-img-element -- mídia do chat vem do CDN/proxy em runtime
          ? <img className="max-h-full max-w-full rounded-md object-contain shadow-[0_24px_64px_-12px_rgb(0_0_0/0.7)] motion-safe:animate-[dispeak-pop-in_180ms_cubic-bezier(0.2,0.9,0.3,1.1)]" src={media.url} alt={media.alt} />
          : <section className="flex h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-[0_24px_64px_-12px_rgb(0_0_0/0.7)] dark:border-white/[0.08] dark:bg-stone-900">
            {text && "text" in text
              ? <pre className="thin-scroll min-h-0 flex-1 overflow-auto p-5 font-mono text-sm leading-6 whitespace-pre-wrap wrap-anywhere text-stone-800 dark:text-stone-200">{text.text.length > VIEWER_TEXT_CHARS ? `${text.text.slice(0, VIEWER_TEXT_CHARS)}\n…` : text.text}</pre>
              : <p className="m-auto flex items-center gap-2 px-6 text-center text-sm text-stone-500 dark:text-stone-400">{text
                ? "Não foi possível mostrar o arquivo aqui. Use o botão de baixar ou abra no navegador."
                : <><RiLoader4Fill className="h-4 w-4 animate-spin" aria-hidden="true" />Carregando o arquivo…</>}</p>}
          </section>}
      </div>
    </div>,
    document.body,
  );
}

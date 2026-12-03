"use client";

import { useEffect, useState } from "react";
import { RiArrowDownSFill, RiArrowUpSFill, RiDownloadFill, RiFileTextFill, RiLoader4Fill } from "@remixicon/react";
import { Button } from "../ui";
import { LONG_MESSAGE_FILE_NAME, formatAttachmentSize } from "./composer-attachments";

/** Quanto do texto a prévia mostra (o arquivo pode ter até 1 MB; baixar é o caminho para o resto). */
const PREVIEW_CHARS = 20_000;

/** Mensagem longa enviada como `mensagem.txt`: cartão de arquivo com baixar e prévia que expande no próprio chat.
 *  O texto só é buscado ao abrir a prévia; mídia pelo proxy autenticado leva o cookie, CDN público não. */
export function TextAttachmentCard({ url, label }: { url: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<{ url: string; text: string; size: number } | { url: string; error: true } | null>(null);
  const loaded = preview?.url === url ? preview : null;

  useEffect(() => {
    if (!open || loaded) return;
    let active = true;
    // arquivo do chat no CDN/proxy de mídia (não é a API: api() prefixaria o backend e mandaria Content-Type JSON)
    void fetch(url, { credentials: url.includes("/api/media/proxy?") ? "include" : "omit" }).then((response) => {
      if (!response.ok) throw new Error("Arquivo indisponível");
      return response.text();
    }).then((text) => { if (active) setPreview({ url, text, size: new TextEncoder().encode(text).length }); })
      .catch(() => { if (active) setPreview({ url, error: true }); /* CDN sem CORS ou fora do ar: sobra o botão de baixar */ });
    return () => { active = false; };
  }, [open, loaded, url]);

  const text = loaded && "text" in loaded ? loaded.text : null;
  return <div className="text-attachment mt-1.5 grid w-full max-w-[min(520px,100%)] min-w-0 gap-2 rounded-lg border border-stone-200 bg-stone-50 p-2.5 dark:border-stone-700 dark:bg-stone-900/60">
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-brand-100 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200" aria-hidden="true"><RiFileTextFill className="h-5 w-5" /></span>
      <span className="grid min-w-0 flex-1"><b className="truncate text-sm font-semibold text-stone-800 dark:text-stone-100">{LONG_MESSAGE_FILE_NAME}</b><small className="truncate text-xs text-stone-500 dark:text-stone-400">{text !== null ? `Texto · ${formatAttachmentSize(loaded && "size" in loaded ? loaded.size : 0)}` : "Mensagem longa em texto"}</small></span>
      <Button size="sm" variant="ghost" className="shrink-0" onClick={() => setOpen((current) => !current)} aria-expanded={open} aria-label={open ? `Esconder a prévia de ${label}` : `Mostrar a prévia de ${label}`}>{open ? <RiArrowUpSFill className="h-4 w-4" /> : <RiArrowDownSFill className="h-4 w-4" />}{open ? "Esconder" : "Prévia"}</Button>
      <a className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-stone-500 hover:bg-stone-200 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-100" href={url} download={LONG_MESSAGE_FILE_NAME} target="_blank" rel="noreferrer" aria-label={`Baixar ${label}`} data-tooltip="Baixar"><RiDownloadFill className="h-4 w-4" /></a>
    </div>
    {open && (text !== null
      ? <pre className="thin-scroll max-h-80 overflow-auto rounded-md bg-white p-2.5 font-mono text-xs leading-5 whitespace-pre-wrap wrap-anywhere text-stone-800 dark:bg-stone-950 dark:text-stone-200">{text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}\n…` : text}</pre>
      : loaded ? <small className="text-xs text-stone-500 dark:text-stone-400">Não foi possível mostrar a prévia aqui. Use o botão de baixar para abrir o arquivo.</small>
      : <small className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400"><RiLoader4Fill className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Carregando a prévia…</small>)}
  </div>;
}

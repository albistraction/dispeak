"use client";

import { RiDownloadFill, RiEyeFill, RiFileTextFill } from "@remixicon/react";
import { Button } from "../ui";
import { LONG_MESSAGE_FILE_NAME } from "./composer-attachments";
import { downloadMedia } from "./media-viewer";

/** Mensagem longa enviada como `mensagem.txt`: cartão de arquivo. Clicar abre o texto no visualizador do app
 *  (MediaViewer, quem chama controla); o botão de baixar salva o arquivo com o nome certo. */
export function TextAttachmentCard({ url, label, onOpen }: { url: string; label: string; onOpen(): void }) {
  return <div className="text-attachment mt-1.5 flex w-full max-w-[min(520px,100%)] min-w-0 items-center gap-2.5 rounded-lg border border-stone-200 bg-stone-50 p-2.5 dark:border-stone-700 dark:bg-stone-900/60">
    <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-brand-500" onClick={onOpen} aria-label={`Abrir ${label}`}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-brand-100 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200" aria-hidden="true"><RiFileTextFill className="h-5 w-5" /></span>
      <span className="grid min-w-0 flex-1"><b className="truncate text-sm font-semibold text-stone-800 hover:underline dark:text-stone-100">{LONG_MESSAGE_FILE_NAME}</b><small className="truncate text-xs text-stone-500 dark:text-stone-400">Mensagem longa em texto</small></span>
    </button>
    <Button size="sm" variant="ghost" className="shrink-0" onClick={onOpen} aria-label={`Abrir ${label}`}><RiEyeFill className="h-4 w-4" />Abrir</Button>
    <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-stone-500 hover:bg-stone-200 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-100" onClick={() => void downloadMedia(url, LONG_MESSAGE_FILE_NAME)} aria-label={`Baixar ${label}`} data-tooltip="Baixar"><RiDownloadFill className="h-4 w-4" /></button>
  </div>;
}

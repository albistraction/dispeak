"use client";

import { RiCloseFill } from "@remixicon/react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { dismissOnBackdrop } from "../overlay-utils";

/** Modal padrão do Concord: fundo + cartão centralizado com barra de título.
 * Fechar por Esc é responsabilidade de quem chama (useEscapeClose já é usado
 * no componente pai para não destruir estado de formulários por engano). */
export function Dialog({ open, onClose, title, children, className = "", closeDisabled = false, labelledBy }: { open: boolean; onClose(): void; title?: ReactNode; children: ReactNode; className?: string; closeDisabled?: boolean; labelledBy?: string }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-stone-950/55 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby={labelledBy} onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => dismissOnBackdrop(event, onClose)}>
      <section className={`flex max-h-[88vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-stone-900 ${className || "max-w-md"}`}>
        {title && <header className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-200 px-5 py-3.5 dark:border-stone-800">
          <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">{title}</span>
          <button type="button" className="inline-flex h-7 w-7 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 disabled:opacity-40 dark:text-stone-400 dark:hover:bg-white/10" onClick={onClose} disabled={closeDisabled} aria-label="Fechar" data-tooltip="Fechar"><RiCloseFill className="h-4 w-4" /></button>
        </header>}
        <div className="min-h-0 flex-1 overflow-y-auto thin-scroll">{children}</div>
      </section>
    </div>
  );
}

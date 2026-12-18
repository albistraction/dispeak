"use client";

import { RiCloseFill } from "@remixicon/react";
import { useId } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { dismissOnBackdrop } from "../overlay-utils";

type DialogSize = "sm" | "md" | "lg";
type DialogBody = "list" | "form" | "flush";

/* Régua do modal (2026-10-26, medida na referência a 1440x900): só geometria —
 * cor continua nos tokens do Concord (stone/brand) com par claro/escuro. */
const DIALOG_WIDTHS: Record<DialogSize, string> = { sm: "max-w-[444px]", md: "max-w-[576px]", lg: "max-w-[680px]" };
const DIALOG_BODIES: Record<DialogBody, string> = { list: "py-2 pl-6 pr-2", form: "px-6 py-4", flush: "pt-2" };

/** Item clicável de lista dentro de um modal: 54 de altura, raio 8, borda 1, ícone 20 a 17 da esquerda e texto 16/20 a 53. */
export const DIALOG_OPTION_CLASS = "flex h-[54px] w-full items-center gap-4 rounded-lg border border-stone-200 pl-4 pr-3 text-left text-base/5 font-medium text-stone-800 transition-[background-color,transform] duration-100 ease-out active:scale-[0.99] hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-700 dark:text-stone-100 dark:hover:bg-white/5";

/** Modal padrão do Concord: fundo + cartão centralizado com cabeçalho
 * centralizado (título 24/32, descrição 16/20), corpo rolável e rodapé de
 * ações opcional. Fechar por Esc é responsabilidade de quem chama
 * (useEscapeClose já é usado no componente pai para não destruir estado de
 * formulários por engano). `headerStart` espelha o fechar a 12 do topo e 16
 * da esquerda — ex.: o voltar de um modal em passos. */
export function Dialog({ open, onClose, title, description, footer, children, className = "", size = "sm", body = "form", closeDisabled = false, labelledBy, headerStart }: { open: boolean; onClose(): void; title?: ReactNode; description?: ReactNode; footer?: ReactNode; children?: ReactNode; className?: string; size?: DialogSize; body?: DialogBody; closeDisabled?: boolean; labelledBy?: string; headerStart?: ReactNode }) {
  const generatedId = useId();
  const titleId = labelledBy ?? generatedId;
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-stone-950/55 px-6 py-14 motion-safe:animate-[dispeak-fade-in_160ms_var(--ease-out)]" role="dialog" aria-modal="true" aria-labelledby={title ? titleId : labelledBy} onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => dismissOnBackdrop(event, onClose)}>
      <section className={`relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_2px_color-mix(in_oklab,var(--color-stone-900)_6%,transparent),0_24px_64px_-16px_color-mix(in_oklab,var(--color-stone-950)_35%,transparent)] motion-safe:animate-[dispeak-pop-in_220ms_var(--ease-out)] dark:border-white/[0.08] dark:bg-stone-900 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_24px_64px_-12px_rgb(0_0_0/0.7)] ${className || DIALOG_WIDTHS[size]}`}>
        {title && <header className="shrink-0 rounded-t-[12px] px-4 pt-6 text-center">
          <h1 id={titleId} className="text-balance px-8 text-2xl/8 font-bold text-stone-900 dark:text-stone-50">{title}</h1>
          {description && <div className="mt-2 px-4 text-base/5 font-normal text-stone-500 dark:text-stone-400">{description}</div>}
        </header>}
        {headerStart && <div className="absolute left-4 top-3">{headerStart}</div>}
        <button type="button" className="absolute right-4 top-3 inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 transition-[background-color,color,transform] duration-100 ease-out before:absolute before:-inset-1.5 before:content-[''] active:scale-[0.97] hover:bg-stone-100 hover:text-stone-800 disabled:opacity-40 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-100" onClick={onClose} disabled={closeDisabled} aria-label="Fechar" data-tooltip="Fechar"><RiCloseFill className="h-6 w-6" /></button>
        <div className={`thin-scroll min-h-0 flex-1 overflow-y-auto ${DIALOG_BODIES[body]} ${title ? "" : "mt-12"}`}>{children}</div>
        {footer && <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 rounded-b-[12px] px-6 py-4">{footer}</footer>}
      </section>
    </div>
  );
}

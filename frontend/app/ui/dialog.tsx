"use client";

import { CloseButton, Modal } from "@heroui/react";
import { RiCloseFill } from "@remixicon/react";
import type { ReactNode } from "react";

type DialogSize = "sm" | "md" | "lg";
type DialogBody = "list" | "form" | "flush";

/* Régua do modal (2026-10-26, medida na referência a 1440x900): só geometria —
 * cor continua nos tokens do Dispeak, entregues à HeroUI pelas variáveis de globals.css. */
const DIALOG_WIDTHS: Record<DialogSize, string> = { sm: "max-w-[444px]", md: "max-w-[576px]", lg: "max-w-[680px]" };
const DIALOG_BODIES: Record<DialogBody, string> = { list: "py-2 pl-6 pr-2", form: "px-6 py-4", flush: "pt-2" };

/** Item clicável de lista dentro de um modal: 54 de altura, raio 8, borda 1, ícone 20 a 17 da esquerda e texto 16/20 a 53. */
export const DIALOG_OPTION_CLASS = "flex h-[54px] w-full items-center gap-4 rounded-lg border border-stone-200 pl-4 pr-3 text-left text-base/5 font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-700 dark:text-stone-100 dark:hover:bg-white/5";

/** Modal padrão do Dispeak sobre o Modal da HeroUI (ADR 0008): fundo, cartão
 * centralizado com cabeçalho centralizado (título 24/32, descrição 16/20),
 * corpo rolável e rodapé de ações opcional. A HeroUI cuida de foco preso,
 * devolução do foco e leitor de tela. Fechar por Esc continua sendo de quem
 * chama (useEscapeClose no componente pai, para não destruir estado de
 * formulário por engano), por isso o Esc da HeroUI fica desligado. Clique no
 * fundo fecha, exceto com `closeDisabled`. `headerStart` espelha o fechar a 12
 * do topo e 16 da esquerda — ex.: o voltar de um modal em passos. */
export function Dialog({ open, onClose, title, description, footer, children, className = "", size = "sm", body = "form", closeDisabled = false, labelledBy, headerStart }: { open: boolean; onClose(): void; title?: ReactNode; description?: ReactNode; footer?: ReactNode; children?: ReactNode; className?: string; size?: DialogSize; body?: DialogBody; closeDisabled?: boolean; labelledBy?: string; headerStart?: ReactNode }) {
  return (
    <Modal.Backdrop
      isOpen={open}
      onOpenChange={(next) => { if (!next && !closeDisabled) onClose(); }}
      isDismissable={!closeDisabled}
      isKeyboardDismissDisabled
      className="z-[1000] bg-stone-950/55 backdrop-blur-[2px]"
    >
      <Modal.Container placement="center" scroll="inside" size={size} className="px-6 py-14">
        <Modal.Dialog aria-labelledby={title ? undefined : labelledBy} className={`relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-border p-0 shadow-2xl ${className || DIALOG_WIDTHS[size]}`}>
          {title && <Modal.Header className="shrink-0 px-4 pt-6 text-center">
            <Modal.Heading className="px-8 text-2xl/8 font-bold text-foreground">{title}</Modal.Heading>
            {description && <div className="mt-2 px-4 text-base/5 font-normal text-muted">{description}</div>}
          </Modal.Header>}
          {headerStart && <div className="absolute left-4 top-3 z-10">{headerStart}</div>}
          <CloseButton className="absolute right-4 top-3 z-10 h-8 w-8 rounded-md" onPress={onClose} isDisabled={closeDisabled} aria-label="Fechar" data-tooltip="Fechar"><RiCloseFill className="h-6 w-6" /></CloseButton>
          <Modal.Body className={`thin-scroll min-h-0 flex-1 overflow-y-auto ${DIALOG_BODIES[body]} ${title ? "" : "mt-12"}`}>{children}</Modal.Body>
          {footer && <Modal.Footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-6 py-4">{footer}</Modal.Footer>}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

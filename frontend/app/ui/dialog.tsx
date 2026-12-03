"use client";

import { Modal } from "@heroui/react";
import type { ReactNode } from "react";

type DialogSize = "sm" | "md" | "lg";
type DialogBody = "list" | "form" | "flush";

/** Item clicável de lista dentro de um modal (opções em passos, como "o que transmitir"). */
export const DIALOG_OPTION_CLASS = "flex min-h-[54px] w-full items-center gap-4 rounded-xl border border-border px-4 text-left text-base/5 font-medium text-foreground transition-colors hover:bg-default disabled:cursor-not-allowed disabled:opacity-50";

/** Modal padrão do Dispeak: o Modal da HeroUI com a aparência dela (ADR 0008) — foco preso, devolução do foco,
 * fechar no canto e leitor de tela vêm dela. Fechar por Esc continua sendo de quem chama (useEscapeClose no pai,
 * para não destruir estado de formulário por engano), por isso o Esc da HeroUI fica desligado. Clique no fundo
 * fecha, exceto com `closeDisabled`. `headerStart` fica no canto oposto ao fechar — ex.: o voltar de um modal em passos.
 * `body` é aceito por compatibilidade: o espaçamento agora é o da HeroUI. */
export function Dialog({ open, onClose, title, description, footer, children, className = "", size = "sm", closeDisabled = false, labelledBy, headerStart }: { open: boolean; onClose(): void; title?: ReactNode; description?: ReactNode; footer?: ReactNode; children?: ReactNode; className?: string; size?: DialogSize; body?: DialogBody; closeDisabled?: boolean; labelledBy?: string; headerStart?: ReactNode }) {
  return (
    <Modal.Backdrop
      isOpen={open}
      onOpenChange={(next) => { if (!next && !closeDisabled) onClose(); }}
      isDismissable={!closeDisabled}
      isKeyboardDismissDisabled
      variant="blur"
      className="z-[1000]"
    >
      <Modal.Container placement="center" scroll="inside" size={size}>
        <Modal.Dialog aria-labelledby={title ? undefined : labelledBy} className={className}>
          {!closeDisabled && <Modal.CloseTrigger aria-label="Fechar" />}
          {headerStart && <div className="absolute left-4 top-4 z-10">{headerStart}</div>}
          {title && <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
            {description && <p className="text-sm text-muted">{description}</p>}
          </Modal.Header>}
          <Modal.Body>{children}</Modal.Body>
          {footer && <Modal.Footer>{footer}</Modal.Footer>}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

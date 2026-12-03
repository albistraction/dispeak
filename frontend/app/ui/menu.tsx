"use client";

import { Dropdown } from "@heroui/react";
import { useRef } from "react";
import type { ReactNode } from "react";

export type MenuItem = {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Recebe o gatilho do menu (já fechado) para quem precisa ancorar algo ao lado dele. */
  onSelect(event: { currentTarget: HTMLElement }): void;
  /** Item ligado/desligado: aparece com o ponto de marcado. */
  checked?: boolean;
  /** Contador ao lado do rótulo (notificações). */
  badge?: number;
  /** Ação destrutiva (sair, remover): variante de perigo. */
  danger?: boolean;
  disabled?: boolean;
  /** Linha divisória antes do item, para separar grupos. */
  separatorBefore?: boolean;
};

/** Menu de ações do Dispeak sobre o Dropdown da HeroUI (ADR 0008): teclado (setas, Home/End, digitar para achar),
 * Esc, clique fora e devolução do foco vêm dela. `trigger` é o conteúdo do botão que abre; `isOpen`/`onOpenChange`
 * deixam quem chama fechar o menu de fora (ex.: ao abrir outro painel). */
export function Menu({ label, items, trigger, triggerLabel, triggerClassName = "", popoverClassName = "", placement = "bottom end", isOpen, onOpenChange }: { label: string; items: MenuItem[]; trigger: ReactNode; triggerLabel?: string; triggerClassName?: string; popoverClassName?: string; placement?: "bottom" | "bottom start" | "bottom end" | "top" | "top start" | "top end"; isOpen?: boolean; onOpenChange?(open: boolean): void }) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const groups: MenuItem[][] = [];
  for (const item of items) {
    if (item.separatorBefore || groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(item);
  }
  return <Dropdown isOpen={isOpen} onOpenChange={onOpenChange}>
    <Dropdown.Trigger ref={triggerRef} aria-label={triggerLabel} className={triggerClassName} data-tooltip={triggerLabel}>{trigger}</Dropdown.Trigger>
    <Dropdown.Popover placement={placement} className={`z-[600] min-w-52 ${popoverClassName}`}>
      <Dropdown.Menu aria-label={label} disabledKeys={items.filter((item) => item.disabled).map((item) => item.id)} onAction={(key) => {
        const item = items.find((candidate) => candidate.id === String(key));
        if (item && triggerRef.current) item.onSelect({ currentTarget: triggerRef.current });
      }}>
        {groups.map((group, index) => <Dropdown.Section key={group[0].id} className={index > 0 ? "mt-1 border-t border-border pt-1" : ""}>
          {group.map((item) => <Dropdown.Item key={item.id} id={item.id} textValue={item.label} variant={item.danger ? "danger" : "default"} className="gap-2.5 text-sm font-medium">
            {item.icon && <span className="grid h-5 w-5 shrink-0 place-items-center [&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{item.icon}</span>}
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.badge ? <span className="rounded-full bg-danger px-1.5 text-[10px] font-bold leading-4 text-danger-foreground">{item.badge > 99 ? "99+" : item.badge}</span> : null}
            {item.checked && <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="ativo" />}
          </Dropdown.Item>)}
        </Dropdown.Section>)}
      </Dropdown.Menu>
    </Dropdown.Popover>
  </Dropdown>;
}

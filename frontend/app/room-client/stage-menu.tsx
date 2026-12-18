"use client";

import { useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { RiMore2Fill } from "@remixicon/react";
import { IconButton } from "../ui";

export type StageMenuItem = {
  id: string;
  label: string;
  icon: ReactNode;
  onSelect(event: ReactMouseEvent<HTMLButtonElement>): void;
  /** Item ligado/desligado (depuração, painel de membros): aparece como marcado e anuncia aria-checked. */
  checked?: boolean;
  /** Contador que vira ponto no gatilho e número ao lado do rótulo (notificações). */
  badge?: number;
  /** Ação destrutiva (sair): texto vermelho. */
  danger?: boolean;
  /** Linha divisória antes do item, para separar o grupo da chamada do grupo da conta. */
  separatorBefore?: boolean;
};

const ITEM = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-stone-700 hover:bg-stone-100 focus-visible:bg-stone-100 dark:text-stone-200 dark:hover:bg-white/10 dark:focus-visible:bg-white/10";

/** Menu "Mais opções" do cabeçalho do palco da chamada: reúne o que não precisa estar sempre à vista.
 * Esc fecha (e não propaga para o atalho "Esc volta à grade"), clique fora fecha, setas movem entre itens. */
export function StageMenu({ items, triggerClassName }: { items: StageMenuItem[]; triggerClassName?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const pendingCount = items.reduce((sum, item) => sum + (item.badge ?? 0), 0);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      rootRef.current?.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  function moveFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    if (buttons.length === 0) return;
    event.preventDefault();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (index + 1) % buttons.length : (index - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  return <span ref={rootRef} className="relative">
    <IconButton size="sm" className={`${triggerClassName ?? ""} aria-expanded:!bg-white/15 aria-expanded:!text-white`} onClick={() => setOpen((current) => !current)} aria-haspopup="menu" aria-expanded={open} aria-label={pendingCount > 0 ? `Mais opções (${pendingCount} notificações)` : "Mais opções"} title="Mais opções"><RiMore2Fill className="h-5 w-5" />{pendingCount > 0 && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-danger-500 ring-2 ring-stone-950" aria-hidden="true" />}</IconButton>
    {open && <div ref={menuRef} role="menu" tabIndex={-1} aria-label="Mais opções" onKeyDown={moveFocus} className="absolute right-0 top-full z-[20] mt-2 grid w-60 gap-0.5 rounded-xl border border-stone-200 bg-white p-1.5 text-stone-800 shadow-2xl dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100">
      {items.map((item) => <div key={item.id} className="contents">
        {item.separatorBefore && <hr className="my-1 border-stone-200 dark:border-stone-700" />}
        <button type="button" role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={item.checked} className={`${ITEM} ${item.danger ? "!text-danger-600 dark:!text-danger-400" : ""}`} onClick={(event) => { item.onSelect(event); setOpen(false); }}>
          <span className="grid h-5 w-5 shrink-0 place-items-center [&>svg]:h-5 [&>svg]:w-5">{item.icon}</span>
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.badge ? <span className="rounded-full bg-danger-600 px-1.5 text-xs font-bold leading-4 text-white">{item.badge > 99 ? "99+" : item.badge}</span> : null}
          {item.checked && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-hidden="true" />}
        </button>
      </div>)}
    </div>}
  </span>;
}

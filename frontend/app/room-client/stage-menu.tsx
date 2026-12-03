"use client";

import { RiMore2Fill } from "@remixicon/react";
import { Menu, type MenuItem } from "../ui";

export type StageMenuItem = MenuItem;

/** Menu "Mais opções" do cabeçalho do palco da chamada: reúne o que não precisa estar sempre à vista.
 * É o Menu compartilhado (Dropdown da HeroUI): Esc fecha, clique fora fecha, setas movem entre itens. */
export function StageMenu({ items, triggerClassName }: { items: StageMenuItem[]; triggerClassName?: string }) {
  const pendingCount = items.reduce((sum, item) => sum + (item.badge ?? 0), 0);
  return <Menu
    label="Mais opções"
    items={items}
    triggerLabel={pendingCount > 0 ? `Mais opções (${pendingCount} notificações)` : "Mais opções"}
    triggerClassName={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-white/10 aria-expanded:!bg-white/15 aria-expanded:!text-white ${triggerClassName ?? ""}`}
    popoverClassName="w-60"
    trigger={<><RiMore2Fill className="h-5 w-5" />{pendingCount > 0 && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-stone-950" aria-hidden="true" />}</>}
  />;
}

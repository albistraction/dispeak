"use client";

import { Tabs as HeroTabs } from "@heroui/react";
import type { ReactNode } from "react";

/** Barra de abas do Dispeak sobre o Tabs da HeroUI (ADR 0008): teclado (setas, Home/End), foco e aria-selected vêm dela.
 * Só a barra: o conteúdo da aba escolhida continua com quem chama, que troca pelo `value`. */
export function Tabs<T extends string>({ label, items, value, onChange, variant = "secondary", className = "" }: { label: string; items: readonly { id: NoInfer<T>; label: ReactNode }[]; value: T; onChange(next: NoInfer<T>): void; variant?: "primary" | "secondary"; className?: string }) {
  return <HeroTabs selectedKey={value} onSelectionChange={(key) => onChange(String(key) as T)} variant={variant} className={`min-w-0 ${className}`}>
    <HeroTabs.ListContainer>
      <HeroTabs.List aria-label={label}>
        {items.map((item) => <HeroTabs.Tab key={item.id} id={item.id} className="gap-1.5">{item.label}<HeroTabs.Indicator /></HeroTabs.Tab>)}
      </HeroTabs.List>
    </HeroTabs.ListContainer>
  </HeroTabs>;
}

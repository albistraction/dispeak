"use client";

import { Switch as HeroSwitch } from "@heroui/react";

/** Interruptor do Dispeak sobre o Switch da HeroUI (ADR 0008). O rótulo visível mora fora, ligado por `labelledBy`. */
export function Switch({ checked, disabled, labelledBy, onChange, className = "" }: { checked: boolean; disabled?: boolean; labelledBy: string; onChange(next: boolean): void; className?: string }) {
  return <HeroSwitch isSelected={checked} isDisabled={disabled} onChange={onChange} aria-labelledby={labelledBy} className={`shrink-0 ${className}`}>
    {/* Content é obrigatório: é ele que leva o input do interruptor (sem ele, o visual aparece mas não alterna) */}
    <HeroSwitch.Content><HeroSwitch.Control><HeroSwitch.Thumb /></HeroSwitch.Control></HeroSwitch.Content>
  </HeroSwitch>;
}

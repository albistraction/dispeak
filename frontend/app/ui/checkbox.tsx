"use client";

import { Checkbox as HeroCheckbox } from "@heroui/react";
import type { ReactNode } from "react";

/** Caixa de seleção do Dispeak sobre o Checkbox da HeroUI (ADR 0008): o texto em `children` é o rótulo clicável e o nome acessível. */
export function Checkbox({ checked, disabled, onChange, children, className = "", tooltip, "aria-label": ariaLabel }: { checked: boolean; disabled?: boolean; onChange(next: boolean): void; children?: ReactNode; className?: string; tooltip?: string; "aria-label"?: string }) {
  return <HeroCheckbox isSelected={checked} isDisabled={disabled} onChange={onChange} aria-label={ariaLabel} data-tooltip={tooltip}>
    <HeroCheckbox.Content className={className}>
      <HeroCheckbox.Control><HeroCheckbox.Indicator /></HeroCheckbox.Control>
      {children}
    </HeroCheckbox.Content>
  </HeroCheckbox>;
}

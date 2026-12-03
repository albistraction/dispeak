"use client";

import { Surface } from "@heroui/react";
import type { HTMLAttributes, Ref } from "react";

/** Caixa dos popovers do Dispeak sobre o Surface da HeroUI (ADR 0008): fundo e borda do tema (claro e escuro).
 * Posição, abertura e fechamento continuam com cada popover — eles se ancoram no ponteiro, na dock de voz e no
 * host da janela destacada da transmissão, onde o Popover da HeroUI (sempre no corpo da página principal) não chega. */
export function PopoverSurface({ className = "", children, ...props }: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
  return <Surface {...props} className={`border-border text-foreground ${className}`}>{children}</Surface>;
}

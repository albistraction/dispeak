"use client";

import { Chip } from "@heroui/react";

/* Contador/etiqueta: o Chip da HeroUI com a aparência dela (ADR 0008). Aviso é a semântica de "instável/recuperando". */
const COLOR = { brand: "accent", danger: "danger", warning: "warning", neutral: "default" } as const;

export function Badge({ children, tone = "brand", className = "" }: { children: React.ReactNode; tone?: "brand" | "danger" | "warning" | "neutral"; className?: string }) {
  return <Chip color={COLOR[tone]} variant={tone === "neutral" ? "secondary" : "primary"} size="sm" className={className}>{children}</Chip>;
}

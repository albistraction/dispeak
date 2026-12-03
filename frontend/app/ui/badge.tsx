"use client";

import { Chip } from "@heroui/react";

/* Contador/etiqueta sobre o Chip da HeroUI (ADR 0008). Aviso (amber) é a semântica de "instável/recuperando" do design system. */
const COLOR = { brand: "accent", danger: "danger", warning: "warning", neutral: "default" } as const;

export function Badge({ children, tone = "brand", className = "" }: { children: React.ReactNode; tone?: "brand" | "danger" | "warning" | "neutral"; className?: string }) {
  return <Chip color={COLOR[tone]} variant={tone === "neutral" ? "secondary" : "primary"} size="sm" className={`min-w-[18px] justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${className}`}>{children}</Chip>;
}

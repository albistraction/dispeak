"use client";

import { Spinner as HeroSpinner } from "@heroui/react";

/** Indicador de carregamento sobre o Spinner da HeroUI (ADR 0008), na cor do texto em volta. Decorativo: quem chama dá o rótulo. */
export function Spinner({ size = "md", className = "" }: { size?: "sm" | "md" | "lg" | "xl"; className?: string }) {
  return <HeroSpinner size={size} color="current" className={`motion-reduce:animate-none ${className}`} aria-hidden="true" />;
}

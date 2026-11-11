"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

type RailTone = "neutral" | "brand" | "image";

/* Ícone da barra vertical de servidores: círculo que vira squircle no hover/ativo, com indicador em
   pílula na borda esquerda (ponto = não lido, médio = hover/foco, alto = ativo). O rótulo sai como
   tooltip pela direita (data-tooltip-side, ver tooltip-provider.tsx). */
export function RailButton({ label, active = false, unread = false, badge, tone = "neutral", className = "", children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; unread?: boolean; badge?: ReactNode; tone?: RailTone }) {
  const tones: Record<RailTone, string> = {
    neutral: active ? "bg-brand-500 text-white" : "bg-white text-stone-600 hover:bg-brand-500 hover:text-white dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-brand-500 dark:hover:text-white",
    brand: active ? "bg-brand-500 text-white" : "bg-white text-brand-600 hover:bg-brand-500 hover:text-white dark:bg-stone-800 dark:text-brand-300 dark:hover:bg-brand-500 dark:hover:text-white",
    image: "bg-white dark:bg-stone-800",
  };
  return <div className="group relative flex w-full shrink-0 justify-center py-0.5">
    <span className={`pointer-events-none absolute left-0 top-1/2 w-[0.35rem] -translate-y-1/2 rounded-r-full bg-stone-800 transition-[height,opacity] duration-200 ease-out dark:bg-stone-100 ${active ? "h-10 opacity-100" : unread ? "h-2 opacity-100 group-hover:h-5 group-focus-within:h-5" : "h-2 opacity-0 group-hover:h-5 group-hover:opacity-100 group-focus-within:h-5 group-focus-within:opacity-100"}`} aria-hidden="true" />
    <button type="button" className={`relative grid h-11 w-11 place-items-center overflow-hidden text-sm font-semibold transition-[border-radius,background-color,color] duration-[70ms] ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${active ? "rounded-[30%]" : "rounded-full hover:rounded-[30%] focus-visible:rounded-[30%]"} ${tones[tone]} ${className}`} aria-label={label} aria-current={active ? "page" : undefined} data-tooltip={label} data-tooltip-side="right" {...props}>{children}</button>
    {badge && <span className="pointer-events-none absolute -bottom-0.5 right-2.5 rounded-full ring-[3px] ring-stone-200 dark:ring-stone-950">{badge}</span>}
  </div>;
}

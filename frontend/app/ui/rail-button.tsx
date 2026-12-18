"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type RailTone = "neutral" | "brand" | "image";

const CARD_DELAY_MS = 60;

/* Ícone da barra vertical de servidores: círculo que vira squircle no hover/ativo, com indicador em
   pílula na borda esquerda (ponto = não lido, médio = hover/foco, alto = ativo). Sem `card`, o rótulo sai
   como tooltip pela direita (data-tooltip-side, ver tooltip-provider.tsx). Com `card`, sai um cartão
   rico pela direita (posição fixa: a lista rola com overflow escondido e cortaria um absoluto);
   `onPreview` avisa o pai para buscar o que o cartão mostra. */
export function RailButton({ label, active = false, unread = false, badge, tone = "neutral", card, onPreview, className = "", children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; unread?: boolean; badge?: ReactNode; tone?: RailTone; card?: ReactNode; onPreview?: () => void }) {
  const tones: Record<RailTone, string> = {
    neutral: active ? "bg-brand-500 text-white" : "bg-white text-stone-600 hover:bg-brand-500 hover:text-white dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-brand-500 dark:hover:text-white",
    brand: active ? "bg-brand-500 text-white" : "bg-white text-brand-600 hover:bg-brand-500 hover:text-white dark:bg-stone-800 dark:text-brand-300 dark:hover:bg-brand-500 dark:hover:text-white",
    image: "bg-white dark:bg-stone-800",
  };
  const buttonRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | null>(null);
  const [cardAt, setCardAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => () => { if (timerRef.current !== null) window.clearTimeout(timerRef.current); }, []);
  function openCard() {
    if (!card) return;
    onPreview?.();
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const rect = buttonRef.current?.getBoundingClientRect();
      if (rect) setCardAt({ x: rect.right + 14, y: rect.top + rect.height / 2 });
    }, CARD_DELAY_MS);
  }
  function closeCard() {
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    setCardAt(null);
  }
  return <div className="group relative flex w-full shrink-0 justify-center py-0.5" onPointerEnter={(event) => { if (event.pointerType !== "touch") openCard(); }} onPointerLeave={closeCard}>
    <span className={`pointer-events-none absolute left-0 top-1/2 h-10 w-[0.35rem] -translate-y-1/2 rounded-r-full bg-stone-800 transition-[scale,opacity] duration-220 ease-out dark:bg-stone-100 ${active ? "scale-y-100 opacity-100" : unread ? "scale-y-20 opacity-100 group-hover:scale-y-50 group-focus-within:scale-y-50" : "scale-y-20 opacity-0 group-hover:scale-y-50 group-hover:opacity-100 group-focus-within:scale-y-50 group-focus-within:opacity-100"}`} aria-hidden="true" />
    <button ref={buttonRef} type="button" className={`relative grid h-11 w-11 place-items-center overflow-hidden text-sm font-semibold transition-[border-radius,background-color,color] duration-[70ms] ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${active ? "rounded-[30%]" : "rounded-full hover:rounded-[30%] focus-visible:rounded-[30%]"} ${tones[tone]} ${className}`} aria-label={label} aria-current={active ? "page" : undefined} data-tooltip={card ? undefined : label} data-tooltip-side={card ? undefined : "right"} onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) openCard(); }} onBlur={closeCard} {...props}>{children}</button>
    {badge && <span className="pointer-events-none absolute -bottom-0.5 right-2.5 rounded-full ring-[3px] ring-stone-200 dark:ring-stone-950">{badge}</span>}
    {card && cardAt && <div className="rail-card pointer-events-none fixed z-[2147483000] w-max min-w-[min(220px,calc(100vw-4rem))] max-w-[min(18rem,calc(100vw-5rem))] -translate-y-1/2 rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-left shadow-xl shadow-stone-900/15 dark:border-stone-700 dark:bg-stone-900 dark:shadow-black/50" style={{ left: cardAt.x, top: cardAt.y }} role="tooltip">
      <i className="absolute -left-[5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rotate-45 border-b border-l border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900" aria-hidden="true" />
      {card}
    </div>}
  </div>;
}

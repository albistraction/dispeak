"use client";

export function Badge({ children, tone = "brand", className = "" }: { children: React.ReactNode; tone?: "brand" | "danger" | "warning" | "neutral"; className?: string }) {
  const tones = {
    brand: "bg-brand-500 text-white",
    danger: "bg-danger-600 text-white",
    // aviso (amber, a semântica de "instável/recuperando" do design system): mesmo contraste nos dois temas
    warning: "bg-warn-400 text-stone-950",
    neutral: "bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200",
  } as const;
  return <b className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs/none font-bold tabular-nums ${tones[tone]} ${className}`}>{children}</b>;
}

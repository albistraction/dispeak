"use client";

export function Badge({ children, tone = "brand", className = "" }: { children: React.ReactNode; tone?: "brand" | "danger" | "neutral"; className?: string }) {
  const tones = {
    brand: "bg-brand-500 text-white",
    danger: "bg-red-600 text-white",
    neutral: "bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200",
  } as const;
  return <b className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${tones[tone]} ${className}`}>{children}</b>;
}

"use client";

import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

/* Botões com volume sem gradiente (2026-12-18): preenchimento sólido, brilho de 1px no topo e sombra curta tingida com
   o próprio matiz; ao pressionar, encolhe para 0,97 em 100 ms (ease-out). Só cor, sombra e transform transicionam.
   Medidas da régua continuam: md 40 de altura, raio 8, texto 16/20 peso 500; sm 32 para barras e popovers. */
const base = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium select-none transition-[background-color,box-shadow,transform,color] duration-100 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";
const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-base/5",
};
/* Texto branco só sobre brand-600 (5,9:1); o brand-500 da marca não passa AA com branco em texto de 16. */
const variants: Record<ButtonVariant, string> = {
  primary: "bg-brand-600 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_color-mix(in_oklab,var(--color-brand-900)_30%,transparent),0_4px_12px_-6px_color-mix(in_oklab,var(--color-brand-700)_45%,transparent)] hover:bg-brand-700 active:bg-brand-800",
  secondary: "bg-white text-stone-800 shadow-[0_0_0_1px_var(--color-stone-200),0_1px_2px_color-mix(in_oklab,var(--color-stone-900)_6%,transparent)] hover:bg-stone-50 hover:shadow-[0_0_0_1px_var(--color-stone-300),0_1px_3px_color-mix(in_oklab,var(--color-stone-900)_8%,transparent)] dark:bg-white/[0.06] dark:text-stone-100 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_0_0_1px_rgb(255_255_255/0.08)] dark:hover:bg-white/10",
  ghost: "bg-transparent text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-white/10",
  danger: "bg-danger-600 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_color-mix(in_oklab,var(--color-danger-900)_30%,transparent),0_4px_12px_-6px_color-mix(in_oklab,var(--color-danger-700)_45%,transparent)] hover:bg-danger-700 active:bg-danger-800",
};

export function Button({ variant = "secondary", size = "md", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  const { title, ...buttonProps } = props;
  return <button type="button" className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} data-tooltip={buttonProps.disabled ? title : undefined} {...buttonProps} />;
}

/* Ícone-botão: 32 (sm) ou 36 (md) visíveis, mas a área de toque vai a 44 com um ::before invisível (lei de Fitts),
   sem mudar a régua. Usado o dia todo: só cor no hover, nada de animação além do press. */
export function IconButton({ active = false, className = "", size = "md", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; size?: ButtonSize }) {
  const { title, ...buttonProps } = props;
  const dimension = size === "sm" ? "h-8 w-8 rounded-lg before:-inset-1.5" : "h-9 w-9 rounded-lg before:-inset-1";
  return <button
    type="button"
    className={`relative inline-flex ${dimension} shrink-0 items-center justify-center text-stone-600 transition-[background-color,color,transform] duration-100 ease-out before:absolute before:content-[''] active:scale-[0.97] hover:bg-stone-200/70 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-stone-300 dark:hover:bg-white/10 dark:hover:text-stone-50 ${active ? "bg-brand-100 text-brand-800 hover:bg-brand-200 dark:bg-brand-800/60 dark:text-brand-100" : ""} ${className}`}
    data-tooltip={title}
    {...buttonProps}
  />;
}

"use client";

import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

/* Botões com volume: gradiente sutil, brilho de 1px no topo e sombra curta, e um afundar de 1px ao clicar — nada de
   placa chapada (a interface "de papel" que o dono rejeitou em 2026-12-02). Medidas da régua continuam abaixo. */
const base = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[background-color,box-shadow,transform,color] duration-150 active:translate-y-px disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";
/* md segue a régua do modal (40 de altura, raio 8, texto 16/20 peso 500); sm é a variante compacta de barras e popovers. */
const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-base/5",
};
const variants: Record<ButtonVariant, string> = {
  primary: "bg-gradient-to-b from-brand-500 to-brand-600 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_2px_rgb(5_23_42/0.25),0_6px_16px_-8px_var(--color-brand-500)] hover:from-brand-400 hover:to-brand-600 active:from-brand-600 active:to-brand-700",
  secondary: "bg-white text-stone-800 shadow-[0_0_0_1px_var(--color-stone-200),0_1px_2px_rgb(11_13_19/0.06)] hover:bg-stone-50 hover:shadow-[0_0_0_1px_var(--color-stone-300),0_2px_6px_-2px_rgb(11_13_19/0.1)] dark:bg-white/[0.06] dark:text-stone-100 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_0_0_1px_rgb(255_255_255/0.08)] dark:hover:bg-white/10",
  ghost: "bg-transparent text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-white/10",
  danger: "bg-gradient-to-b from-red-500 to-red-600 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(69_10_10/0.3)] hover:from-red-500 hover:to-red-700",
};

export function Button({ variant = "secondary", size = "md", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  const { title, ...buttonProps } = props;
  return <button type="button" className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} data-tooltip={buttonProps.disabled ? title : undefined} {...buttonProps} />;
}

export function IconButton({ active = false, className = "", size = "md", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; size?: ButtonSize }) {
  const { title, ...buttonProps } = props;
  /* sm é a régua dos cabeçalhos de 49, do composer e da dock (32, raio 8); md mantém 36 com raio 6 */
  const dimension = size === "sm" ? "h-8 w-8 rounded-lg" : "h-9 w-9 rounded-md";
  return <button
    type="button"
    className={`inline-flex ${dimension} shrink-0 items-center justify-center text-stone-600 transition-[background-color,color,transform] duration-150 active:scale-95 hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-stone-300 dark:hover:bg-white/10 ${active ? "bg-brand-100 text-brand-700 hover:bg-brand-200 dark:bg-brand-800/60 dark:text-brand-200" : ""} ${className}`}
    data-tooltip={title}
    {...buttonProps}
  />;
}

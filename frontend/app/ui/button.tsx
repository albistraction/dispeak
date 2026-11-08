"use client";

import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

const base = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";
/* md segue a régua do modal (40 de altura, raio 8, texto 16/20 peso 500); sm é a variante compacta de barras e popovers. */
const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-base/5",
};
const variants: Record<ButtonVariant, string> = {
  primary: "bg-brand-500 text-white hover:bg-brand-600 active:bg-brand-700 shadow-sm",
  secondary: "bg-stone-100 text-stone-800 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-100 dark:hover:bg-stone-700",
  ghost: "bg-transparent text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-white/10",
  danger: "bg-red-600 text-white hover:bg-red-700",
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
    className={`inline-flex ${dimension} shrink-0 items-center justify-center text-stone-600 transition-colors hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-stone-300 dark:hover:bg-white/10 ${active ? "bg-brand-100 text-brand-700 hover:bg-brand-200 dark:bg-brand-800/60 dark:text-brand-200" : ""} ${className}`}
    data-tooltip={title}
    {...buttonProps}
  />;
}

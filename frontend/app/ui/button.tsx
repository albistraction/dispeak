"use client";

import { Button as HeroButton } from "@heroui/react";
import type { ReactNode } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

/** O que um clique entrega a quem chama: só o elemento (a HeroUI dispara `onPress`, não um MouseEvent). */
export type ButtonPress = { currentTarget: HTMLButtonElement; pointerType: "mouse" | "pen" | "touch" | "keyboard" | "virtual" };

/** API pública dos botões do Dispeak (ADR 0008): as telas continuam passando `onClick`/`disabled`/`title`;
 * aqui isso vira o `onPress`/`isDisabled` do Button da HeroUI. */
type BaseProps = {
  children?: ReactNode;
  className?: string;
  onClick?: (event: ButtonPress) => void;
  disabled?: boolean;
  title?: string;
  type?: "button" | "submit" | "reset";
  form?: string;
  id?: string;
  autoFocus?: boolean;
  "aria-label"?: string;
  "aria-pressed"?: boolean | "true" | "false";
  "aria-expanded"?: boolean | "true" | "false";
  "aria-haspopup"?: boolean | "true" | "false" | "menu" | "listbox" | "dialog";
  "aria-controls"?: string;
  "aria-describedby"?: string;
  onFocus?: (event: { currentTarget: Element }) => void;
  onKeyDown?: (event: { key: string; preventDefault(): void }) => void;
};

function pressHandler(onClick: BaseProps["onClick"]) {
  return onClick ? (event: { target: Element; pointerType: ButtonPress["pointerType"] }) => onClick({ currentTarget: event.target as HTMLButtonElement, pointerType: event.pointerType }) : undefined;
}

/* md segue a régua do modal (40 de altura, raio 8, texto 16/20 peso 500); sm é a variante compacta de barras e popovers. */
const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-base/5",
};

export function Button({ variant = "secondary", size = "md", className = "", onClick, disabled, title, children, ...props }: BaseProps & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <HeroButton
    {...props}
    variant={variant}
    size={size}
    isDisabled={disabled}
    onPress={pressHandler(onClick)}
    className={`gap-2 whitespace-nowrap rounded-lg font-medium ${sizes[size]} ${className}`}
    data-tooltip={disabled ? title : undefined}
  >{children}</HeroButton>;
}

export function IconButton({ active = false, className = "", size = "md", onClick, disabled, title, children, ...props }: BaseProps & { active?: boolean; size?: ButtonSize }) {
  /* sm é a régua dos cabeçalhos de 49, do composer e da dock (32, raio 8); md mantém 36 com raio 6 */
  const dimension = size === "sm" ? "h-8 w-8 min-w-8 rounded-lg" : "h-9 w-9 min-w-9 rounded-md";
  return <HeroButton
    {...props}
    aria-label={props["aria-label"] ?? title}
    isIconOnly
    variant="ghost"
    size="sm"
    isDisabled={disabled}
    onPress={pressHandler(onClick)}
    className={`${dimension} shrink-0 text-stone-600 dark:text-stone-300 ${active ? "bg-accent-soft text-brand-700 dark:text-brand-200" : ""} ${className}`}
    data-tooltip={title}
  >{children}</HeroButton>;
}

"use client";

import { Button as HeroButton } from "@heroui/react";
import type { ReactNode } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

/** O que um clique entrega a quem chama: só o elemento (a HeroUI dispara `onPress`, não um MouseEvent). */
export type ButtonPress = { currentTarget: HTMLButtonElement; pointerType: "mouse" | "pen" | "touch" | "keyboard" | "virtual" };

/** API pública dos botões do Dispeak (ADR 0008): as telas continuam passando `onClick`/`disabled`/`title`;
 * aqui isso vira o `onPress`/`isDisabled` do Button da HeroUI. Aparência (cor, tamanho, raio) é a da HeroUI. */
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

export function Button({ variant = "secondary", size = "md", className = "", onClick, disabled, title, children, ...props }: BaseProps & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <HeroButton
    {...props}
    variant={variant}
    size={size}
    isDisabled={disabled}
    onPress={pressHandler(onClick)}
    className={className}
    data-tooltip={disabled ? title : undefined}
  >{children}</HeroButton>;
}

export function IconButton({ active = false, className = "", size = "md", onClick, disabled, title, children, ...props }: BaseProps & { active?: boolean; size?: ButtonSize }) {
  return <HeroButton
    {...props}
    aria-label={props["aria-label"] ?? title}
    isIconOnly
    variant={active ? "secondary" : "ghost"}
    size={size}
    isDisabled={disabled}
    onPress={pressHandler(onClick)}
    className={`shrink-0 ${className}`}
    data-tooltip={title}
  >{children}</HeroButton>;
}

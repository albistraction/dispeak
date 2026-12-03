"use client";

import { Alert, Input, ListBox, Select as HeroSelect, TextArea as HeroTextArea } from "@heroui/react";
import { Children, forwardRef, isValidElement } from "react";
import type { InputHTMLAttributes, LabelHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

/* Campos sobre o Input/TextArea/Select da HeroUI (ADR 0008). Input e TextArea aceitam os atributos nativos —
 * `onChange` continua recebendo o evento. */
const controlClass = "w-full text-sm";

export function Field({ label, hint, children, className = "" }: { label?: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`grid gap-1.5 text-xs font-semibold text-muted ${className}`}>
      {label && <span className="text-foreground/80">{label}{hint && <small className="ml-1 font-normal text-muted">{hint}</small>}</span>}
      {children}
    </label>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput(props, ref) {
  return <Input {...props} ref={ref} fullWidth className={`${controlClass} ${props.className ?? ""}`} />;
});

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <HeroTextArea {...props} fullWidth className={`${controlClass} resize-none ${props.className ?? ""}`} />;
}

type OptionProps = { value?: string | number; children?: ReactNode; disabled?: boolean };

function optionText(label: ReactNode): string {
  return Children.toArray(label).map((part) => typeof part === "string" || typeof part === "number" ? String(part) : "").join("");
}

/** Lista de escolha sobre o Select da HeroUI (lista com teclado e busca por digitação). Quem chama continua escrevendo
 * `<option value>` como filhos e lendo `event.target.value` no `onChange`. */
export function Select({ value, onChange, children, className = "", disabled, "aria-label": ariaLabel }: { value?: string | number; onChange?(event: { target: { value: string } }): void; children?: ReactNode; className?: string; disabled?: boolean; "aria-label"?: string }) {
  const options = Children.toArray(children).flatMap((child) => isValidElement<OptionProps>(child) && child.type === "option"
    ? [{ id: String(child.props.value ?? ""), label: child.props.children, disabled: Boolean(child.props.disabled) }]
    : []);
  return <HeroSelect
    aria-label={ariaLabel}
    value={value === undefined ? null : String(value)}
    onChange={(key) => onChange?.({ target: { value: key === null ? "" : String(key) } })}
    isDisabled={disabled}
    disabledKeys={options.filter((option) => option.disabled).map((option) => option.id)}
    className={`w-full text-sm ${className}`}
  >
    <HeroSelect.Trigger><HeroSelect.Value /><HeroSelect.Indicator /></HeroSelect.Trigger>
    <HeroSelect.Popover>
      <ListBox>
        {options.map((option) => <ListBox.Item key={option.id} id={option.id} textValue={optionText(option.label)}>{option.label}<ListBox.ItemIndicator /></ListBox.Item>)}
      </ListBox>
    </HeroSelect.Popover>
  </HeroSelect>;
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <Alert status="danger" className="px-3 py-2 text-xs font-medium">
    <Alert.Content><Alert.Description>{children}</Alert.Description></Alert.Content>
  </Alert>;
}

/** Envelope genérico de `<label>` — sempre usado com um `<input>` como filho
 * direto no chamador; o jsx-a11y não enxerga isso estaticamente aqui. */
export function InlineLabel(props: LabelHTMLAttributes<HTMLLabelElement>) {
  // eslint-disable-next-line jsx-a11y/label-has-associated-control
  return <label {...props} className={`flex items-center gap-2 text-xs font-medium text-muted ${props.className ?? ""}`} />;
}

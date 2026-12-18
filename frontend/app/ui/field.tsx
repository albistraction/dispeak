"use client";

import { forwardRef } from "react";
import type { InputHTMLAttributes, LabelHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

/* Campo com profundidade: sombra interna leve e, no foco, a borda vira acento com um halo de 4px (sem contorno duro). */
const controlClass = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base text-stone-900 sm:text-sm shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--color-stone-900)_5%,transparent)] transition-[border-color,box-shadow] duration-150 ease-out placeholder:text-stone-400 hover:border-stone-400 focus-visible:border-brand-500 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/15 dark:border-white/10 dark:bg-stone-950 dark:text-stone-100 dark:shadow-[inset_0_1px_2px_rgb(0_0_0/0.4)] dark:placeholder:text-stone-500 dark:hover:border-white/20 dark:focus-visible:border-brand-400 dark:focus-visible:ring-brand-400/20";

export function Field({ label, hint, children, className = "" }: { label?: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`grid gap-1.5 text-sm font-medium text-stone-700 dark:text-stone-300 ${className}`}>
      {label && <span>{label}{hint && <small className="ml-1 font-normal text-stone-500 dark:text-stone-400">{hint}</small>}</span>}
      {children}
    </label>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput(props, ref) {
  return <input {...props} ref={ref} className={`${controlClass} ${props.className ?? ""}`} />;
});

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${controlClass} resize-none ${props.className ?? ""}`} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${controlClass} ${props.className ?? ""}`} />;
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="rounded-lg bg-danger-50 px-3 py-2 text-sm font-medium text-danger-700 dark:bg-danger-950/40 dark:text-danger-300">{children}</p>;
}

/** Envelope genérico de `<label>` — sempre usado com um `<input>` como filho
 * direto no chamador; o jsx-a11y não enxerga isso estaticamente aqui. */
export function InlineLabel(props: LabelHTMLAttributes<HTMLLabelElement>) {
  // eslint-disable-next-line jsx-a11y/label-has-associated-control
  return <label {...props} className={`flex items-center gap-2 text-sm font-medium text-stone-700 dark:text-stone-300 ${props.className ?? ""}`} />;
}

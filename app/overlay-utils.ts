import { useEffect } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

export function dismissOnBackdrop(
  event: ReactPointerEvent<HTMLElement>,
  dismiss: () => void,
) {
  if (event.target === event.currentTarget) dismiss();
}

/** Fecha um modal não-destrutivo com Esc — não usar em confirmações destrutivas (exclusão) nem em modais cujo fechamento equivale a uma ação com consequência (ex.: recusar uma ligação recebida). */
export function useEscapeClose(active: boolean, onClose: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, onClose]);
}

import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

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

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type='hidden']), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/** Prende o Tab dentro de uma camada modal enquanto ela estiver aberta: foca a camada ao abrir e devolve o foco a quem abriu ao fechar. `paused` solta o teclado sem desmontar (ex.: recorte de imagem aberto por cima); `onEscape` trata o Esc só desta camada, antes dos ouvintes do documento. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, paused = false, onEscape?: () => void) {
  const pausedRef = useRef(paused);
  const escapeRef = useRef(onEscape);
  useEffect(() => { pausedRef.current = paused; escapeRef.current = onEscape; });
  useEffect(() => {
    const container = ref.current;
    if (!active || !container) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!container.contains(document.activeElement)) container.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (pausedRef.current) return;
      if (event.key === "Escape" && escapeRef.current) { event.stopPropagation(); escapeRef.current(); return; }
      if (event.key !== "Tab") return;
      const items = [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.offsetParent !== null || item === document.activeElement);
      if (!items.length) { event.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === container)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    container.addEventListener("keydown", onKeyDown);
    return () => { container.removeEventListener("keydown", onKeyDown); if (previous?.isConnected) previous.focus(); };
  }, [ref, active]);
}

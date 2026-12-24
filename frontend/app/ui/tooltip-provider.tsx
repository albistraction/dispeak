"use client";

import { useEffect, useRef, useState } from "react";

type TooltipState = {
  text: string;
  x: number;
  y: number;
  side: "top" | "bottom" | "right";
};

const TOOLTIP_SELECTOR = "[data-tooltip]";
const TOOLTIP_DELAY_MS = 180;
const RAIL_TOOLTIP_DELAY_MS = 60;

function tooltipText(element: HTMLElement) {
  return element.dataset.tooltip?.trim() || "";
}

function suppressNativeTitle(element: HTMLElement) {
  const title = element.getAttribute("title")?.trim();
  if (!title) return;
  if (!element.getAttribute("aria-label") && !element.textContent?.trim()) element.setAttribute("aria-label", title);
  element.removeAttribute("title");
}

function tooltipPosition(element: HTMLElement, text: string): Omit<TooltipState, "text"> {
  const rect = element.getBoundingClientRect();
  /* barra vertical de servidores: o rótulo sai pela direita, nunca por cima do ícone vizinho */
  if (element.dataset.tooltipSide === "right") return { x: rect.right + 12, y: rect.top + rect.height / 2, side: "right" };
  const estimatedWidth = Math.min(288, Math.max(72, text.length * 7 + 24));
  const safeHalfWidth = Math.min(estimatedWidth / 2, Math.max(36, window.innerWidth / 2 - 8));
  const x = Math.min(window.innerWidth - safeHalfWidth, Math.max(safeHalfWidth, rect.left + rect.width / 2));
  const side = rect.top >= 72 ? "top" : "bottom";
  return { x, y: side === "top" ? rect.top - 10 : rect.bottom + 10, side };
}

export function TooltipProvider() {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const timerRef = useRef<number | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    function clearTimer() {
      if (timerRef.current === null) return;
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    function hide() {
      clearTimer();
      triggerRef.current = null;
      setTooltip(null);
    }

    function findTrigger(target: EventTarget | null) {
      return target instanceof Element ? target.closest<HTMLElement>(TOOLTIP_SELECTOR) : null;
    }

    function show(element: HTMLElement, immediate = false) {
      const text = tooltipText(element);
      // Painel do próprio botão já aberto: a dica cairia por cima dele.
      if (!text || element.getAttribute("aria-disabled") === "true" || element.getAttribute("aria-expanded") === "true") return;
      clearTimer();
      triggerRef.current = element;
      const reveal = () => {
        if (triggerRef.current !== element || !element.isConnected || element.getAttribute("aria-expanded") === "true") return;
        setTooltip({ text, ...tooltipPosition(element, text) });
      };
      if (immediate) reveal();
      else timerRef.current = window.setTimeout(reveal, element.dataset.tooltipSide === "right" ? RAIL_TOOLTIP_DELAY_MS : TOOLTIP_DELAY_MS);
    }

    function handlePointerOver(event: PointerEvent) {
      if (event.pointerType === "touch") return;
      const element = findTrigger(event.target);
      if (!element || element === triggerRef.current) return;
      show(element);
    }

    function handlePointerOut(event: PointerEvent) {
      const element = findTrigger(event.target);
      if (!element || element !== triggerRef.current) return;
      if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;
      hide();
    }

    function handleFocusIn(event: FocusEvent) {
      const element = findTrigger(event.target);
      // Só foco de teclado: o clique também foca, e a dica reaparecia logo depois de sumir.
      if (element?.matches(":focus-visible")) show(element, true);
    }

    function handleFocusOut(event: FocusEvent) {
      const element = findTrigger(event.target);
      if (element && element === triggerRef.current) hide();
    }

    function suppressTitles(root: ParentNode) {
      if (root instanceof HTMLElement && root.hasAttribute("title")) suppressNativeTitle(root);
      root.querySelectorAll<HTMLElement>("[title]").forEach(suppressNativeTitle);
    }

    suppressTitles(document.body);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "attributes" && mutation.target instanceof HTMLElement) suppressNativeTitle(mutation.target);
        mutation.addedNodes.forEach((node) => { if (node instanceof HTMLElement) suppressTitles(node); });
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });

    document.addEventListener("pointerover", handlePointerOver, true);
    document.addEventListener("pointerout", handlePointerOut, true);
    document.addEventListener("focusin", handleFocusIn, true);
    document.addEventListener("focusout", handleFocusOut, true);
    document.addEventListener("pointerdown", hide, true);
    window.addEventListener("resize", hide);
    document.addEventListener("scroll", hide, true);
    return () => {
      clearTimer();
      observer.disconnect();
      document.removeEventListener("pointerover", handlePointerOver, true);
      document.removeEventListener("pointerout", handlePointerOut, true);
      document.removeEventListener("focusin", handleFocusIn, true);
      document.removeEventListener("focusout", handleFocusOut, true);
      document.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("resize", hide);
      document.removeEventListener("scroll", hide, true);
    };
  }, []);

  if (!tooltip) return null;
  const above = tooltip.side === "top";
  const right = tooltip.side === "right";
  return <div
    className="concord-tooltip pointer-events-none fixed z-[2147483000] max-w-[min(18rem,calc(100vw-1rem))] rounded-lg border border-stone-700/80 bg-stone-950 px-3 py-2 text-center text-xs font-semibold leading-snug text-stone-50 shadow-xl shadow-black/20 dark:border-stone-300/70 dark:bg-stone-100 dark:text-stone-950"
    role="tooltip"
    style={{ left: tooltip.x, top: tooltip.y, transform: right ? "translate(0, -50%)" : above ? "translate(-50%, -100%)" : "translate(-50%, 0)" }}
  >
    {tooltip.text}
    <i className={`absolute h-2 w-2 rotate-45 border-stone-700/80 bg-stone-950 dark:border-stone-300/70 dark:bg-stone-100 ${right ? "-left-1 top-1/2 -translate-y-1/2 border-b border-l" : above ? "-bottom-1 left-1/2 -translate-x-1/2 border-b border-r" : "-top-1 left-1/2 -translate-x-1/2 border-l border-t"}`} aria-hidden="true" />
  </div>;
}

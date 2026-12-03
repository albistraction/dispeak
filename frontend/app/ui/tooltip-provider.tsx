"use client";

import { Tooltip as HeroTooltip } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

type TooltipState = {
  text: string;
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

/** Lado do balão (a posição exata é calculada pela HeroUI, ancorada no elemento). */
function tooltipSide(element: HTMLElement): TooltipState["side"] {
  /* barra vertical de servidores: o rótulo sai pela direita, nunca por cima do ícone vizinho */
  if (element.dataset.tooltipSide === "right") return "right";
  return element.getBoundingClientRect().top >= 72 ? "top" : "bottom";
}

export function TooltipProvider() {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const timerRef = useRef<number | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  /* âncora do balão visível: o elemento que estava sob o ponteiro/foco quando o balão apareceu */
  const anchorRef = useRef<HTMLElement | null>(null);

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
      if (!text || element.getAttribute("aria-disabled") === "true") return;
      clearTimer();
      triggerRef.current = element;
      const reveal = () => {
        if (triggerRef.current !== element || !element.isConnected) return;
        anchorRef.current = element;
        setTooltip({ text, side: tooltipSide(element) });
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
      if (element) show(element, true);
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
  /* Balão da HeroUI (ADR 0008), aberto por este provedor e ancorado no elemento com data-tooltip. A raiz
   * (TooltipTrigger) é obrigatória mesmo sem gatilho próprio: o conteúdo lê o estado de abertura dela e, sem
   * a raiz, quebra no primeiro hover ("can't access property isOpen"). */
  return <HeroTooltip isOpen delay={0} closeDelay={0}>
    <HeroTooltip.Content
      triggerRef={anchorRef}
      isOpen
      showArrow
      placement={tooltip.side}
      className="concord-tooltip pointer-events-none z-[2147483000] max-w-[min(18rem,calc(100vw-1rem))] text-center text-xs font-semibold leading-snug"
    >
      <HeroTooltip.Arrow />
      {tooltip.text}
    </HeroTooltip.Content>
  </HeroTooltip>;
}

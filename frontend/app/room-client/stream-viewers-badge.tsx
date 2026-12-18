"use client";

import { useEffect, useId, useRef, useState } from "react";
import { RiEyeFill } from "@remixicon/react";
import { Avatar } from "../ui";
import { displayedMediaUrl } from "./media-cdn";
import { viewerCountLabel, type StreamViewer } from "./stream-viewers";

const HOVER_CLOSE_MS = 160;

/** Olho + número de quem está assistindo uma tela (quadradinho da grade e cabeçalho do palco). Passar o mouse ou clicar
 *  abre a lista com avatar e nome; sem hover (toque, WebView2 sem mouse) o clique alterna. Fica sobre o palco, que é
 *  escuro nos dois temas; a lista é uma superfície clara/escura de verdade. Posição fixa calculada do botão: o
 *  quadradinho tem overflow escondido e cortaria um absoluto (e sem portal, para continuar dentro da tela cheia). */
export function StreamViewersBadge({ viewers, className = "" }: { viewers: readonly StreamViewer[]; className?: string }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number; above: boolean } | null>(null);
  const [pinned, setPinned] = useState(false);
  const listId = useId();
  const open = anchor !== null;

  useEffect(() => () => { if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current); }, []);
  useEffect(() => {
    if (!open) return;
    const close = () => { setAnchor(null); setPinned(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    const onPointer = (event: PointerEvent) => { const target = event.target as Node; if (!buttonRef.current?.parentElement?.contains(target)) close(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onPointer, true); window.removeEventListener("resize", close); };
  }, [open]);

  if (!viewers.length) return null;
  const label = viewerCountLabel(viewers.length);
  function place() {
    if (closeTimerRef.current !== null) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const above = rect.bottom + 240 > window.innerHeight && rect.top > 240;
    setAnchor({ x: Math.min(rect.left, window.innerWidth - 248), y: above ? window.innerHeight - rect.top + 6 : rect.bottom + 6, above });
  }
  function scheduleClose() {
    if (pinned) return;
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => { closeTimerRef.current = null; setAnchor(null); }, HOVER_CLOSE_MS);
  }

  return <span className={`stream-viewers pointer-events-auto relative z-[2] inline-flex ${className}`} onPointerEnter={(event) => { if (event.pointerType !== "touch") place(); }} onPointerLeave={scheduleClose}>
    <button ref={buttonRef} type="button" className="flex h-5 items-center gap-1 rounded-md bg-black/60 px-1.5 text-xs font-semibold leading-4 tabular-nums text-white hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-brand-400" aria-label={label} aria-expanded={open} aria-controls={open ? listId : undefined}
      onClick={(event) => { event.stopPropagation(); if (open && pinned) { setAnchor(null); setPinned(false); } else { place(); setPinned(true); } }}>
      <RiEyeFill className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{viewers.length}
    </button>
    {anchor && <div id={listId} role="dialog" aria-label={label} className="stream-viewers-list fixed z-[600] w-60 rounded-lg border border-stone-200 bg-white p-1.5 text-left shadow-lg shadow-stone-900/20 dark:border-stone-700 dark:bg-stone-900 dark:shadow-black/50" style={anchor.above ? { left: anchor.x, bottom: anchor.y } : { left: anchor.x, top: anchor.y }} onPointerEnter={place} onPointerLeave={scheduleClose}>
      <b className="block px-2 pb-1 pt-0.5 text-xs font-semibold text-stone-500 dark:text-stone-400">Assistindo<span className="ml-1.5 font-normal tabular-nums text-stone-400 dark:text-stone-500">{viewers.length}</span></b>
      <ul className="thin-scroll grid max-h-52 gap-0.5 overflow-y-auto">
        {viewers.map((viewer) => <li key={viewer.userId} className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5">
          <Avatar name={viewer.displayName} url={viewer.avatarUrl ? displayedMediaUrl(viewer.avatarUrl) : null} accent={viewer.accentColor} size="xs" />
          <span className="min-w-0 truncate text-sm font-medium text-stone-800 dark:text-stone-100">{viewer.displayName}</span>
        </li>)}
      </ul>
    </div>}
  </span>;
}

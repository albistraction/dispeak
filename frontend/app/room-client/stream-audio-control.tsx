"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { RiCheckFill, RiVolumeDownFill, RiVolumeMuteFill, RiVolumeUpFill } from "@remixicon/react";
import type { MediaVolume } from "./media-controller";
import { MEDIA_CONTROLLER_IDLE_MS } from "./media-controller-state";
import { contextMenuPosition, volumePercent } from "./stream-volume";

const MENU_SIZE = { width: 232, height: 132 };

/* trilha preenchida até o volume atual, na cor do texto do slider (o .range-slider só pinta a trilha vazia) */
const filledTrack = (percent: number) => ({ background: `linear-gradient(to right, currentColor ${percent}%, color-mix(in oklab, currentColor 22%, transparent) ${percent}%)` });

/** Áudio de UMA transmissão sobre o vídeo (tela de outra pessoa, ou o YouTube de quem não conduz): pílula com o
 *  alto-falante e um slider horizontal que se abre no hover/foco, mais um menu de contexto (botão direito na superfície,
 *  tecla Menu ou Shift+F10 no alto-falante) com "Mutar transmissão" e o volume. Substitui a barra do controlador nas telas.
 *  Mudo ou áudio bloqueado ficam sempre à vista — antes o único aviso era uma barra que sumia sozinha, e o slider era um
 *  popover `fixed` que se perdia dentro do destaque do Foco (`container-type:size` vira bloco de contenção).
 *  Nada aqui sai do navegador: o valor vai para o `<audio>`/player local de quem assiste. Superfície de vídeo: a pílula é
 *  escura nos dois temas; o menu flutua sobre a página e acompanha o tema. */
/* inline: dentro da barra da chamada (sem posição absoluta, sempre à vista), ao lado dos botões da tela compartilhada. */
export function StreamAudioControl({ volume, className = "", contextMenu = false, alwaysVisible = false, inline = false }: { volume: MediaVolume | null; className?: string; contextMenu?: boolean; alwaysVisible?: boolean; inline?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [active, setActive] = useState(false);
  const [hover, setHover] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  // toque não tem hover: tocar na pílula abre o slider até a superfície ficar parada
  const [touchOpen, setTouchOpen] = useState(false);
  const [menu, setMenu] = useState<{ left: number; top: number; host: HTMLElement } | null>(null);
  const menuId = useId();
  const value = volume?.value ?? 1;
  const percent = volumePercent(value);
  const muted = value === 0;
  const blocked = Boolean(volume?.onUnblock);
  const hasVolume = Boolean(volume);
  const visible = alwaysVisible || active || hover || focusInside || muted || blocked || Boolean(menu);
  const expanded = hover || focusInside || touchOpen;
  const Icon = muted ? RiVolumeMuteFill : value < 0.5 ? RiVolumeDownFill : RiVolumeUpFill;

  function openMenu(x: number, y: number) {
    const win = rootRef.current?.ownerDocument.defaultView;
    if (!win) return;
    // portal no <body> do documento da superfície (a janela separada é outro documento)
    setMenu({ ...contextMenuPosition({ x, y }, MENU_SIZE, { width: win.innerWidth, height: win.innerHeight }), host: win.document.body });
  }
  function closeMenu(returnFocus: boolean) { setMenu(null); if (returnFocus) buttonRef.current?.focus(); }
  const onSurfaceActivity = useEffectEvent(() => {
    setActive(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => { timerRef.current = null; setActive(false); setTouchOpen(false); }, MEDIA_CONTROLLER_IDLE_MS);
  });
  const onSurfaceLeave = useEffectEvent(() => { if (timerRef.current !== null) window.clearTimeout(timerRef.current); timerRef.current = null; setActive(false); });
  const onSurfaceMenu = useEffectEvent((event: MouseEvent) => { if (!contextMenu || !volume) return; event.preventDefault(); openMenu(event.clientX, event.clientY); });

  // A superfície é o pai (player do palco, quadradinho, janela separada, miniplayer): mexer o mouse mostra a pílula,
  // sair esconde; o botão direito abre o menu de áudio no lugar do menu do navegador.
  useEffect(() => {
    const surface = rootRef.current?.parentElement;
    if (!surface) return;
    let active = true;
    const onActivity = () => { if (active) onSurfaceActivity(); };
    const onLeave = (event: PointerEvent) => { if (active && event.pointerType !== "touch") onSurfaceLeave(); };
    const onContext = (event: MouseEvent) => { if (active) onSurfaceMenu(event); };
    surface.addEventListener("pointermove", onActivity);
    surface.addEventListener("pointerdown", onActivity);
    surface.addEventListener("pointerleave", onLeave);
    surface.addEventListener("contextmenu", onContext);
    return () => {
      active = false;
      surface.removeEventListener("pointermove", onActivity);
      surface.removeEventListener("pointerdown", onActivity);
      surface.removeEventListener("pointerleave", onLeave);
      surface.removeEventListener("contextmenu", onContext);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [hasVolume]);

  // Menu aberto: foco no primeiro item; fecha com clique fora, rolagem ou redimensionar (a posição é da hora em que abriu).
  useEffect(() => {
    if (!menu) return;
    const doc = rootRef.current?.ownerDocument;
    const win = doc?.defaultView;
    if (!doc || !win) return;
    let active = true;
    menuRef.current?.querySelector<HTMLElement>("[role=menuitemcheckbox]")?.focus();
    const close = () => { if (active) setMenu(null); };
    const onPointerDown = (event: PointerEvent) => { if (active && !menuRef.current?.contains(event.target as Node)) setMenu(null); };
    doc.addEventListener("pointerdown", onPointerDown, true);
    win.addEventListener("resize", close);
    win.addEventListener("scroll", close, true);
    win.addEventListener("blur", close);
    return () => {
      active = false;
      doc.removeEventListener("pointerdown", onPointerDown, true);
      win.removeEventListener("resize", close);
      win.removeEventListener("scroll", close, true);
      win.removeEventListener("blur", close);
    };
  }, [menu]);

  const onButtonKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    openMenu(box.left, box.bottom + 4);
  };
  const onMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(true); }
    else if (event.key === "Tab") {
      // Tab circula dentro do menu (item → slider → item), como num menu de verdade
      const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitemcheckbox], input") ?? [])];
      const index = items.indexOf(event.target as HTMLElement);
      if (items.length === 0 || index < 0) return;
      event.preventDefault();
      items[(index + (event.shiftKey ? items.length - 1 : 1)) % items.length]?.focus();
    }
  };
  // sem fonte com áudio (a própria tela, webcam): nada — o pai ainda existe, então os hooks acima continuam estáveis
  if (!volume) return null;
  return <div ref={rootRef} className={inline ? `stream-audio-control relative ${className}` : `stream-audio-control pointer-events-none absolute z-[5] transition-opacity duration-200 ${visible ? "opacity-100" : "opacity-0"} ${className}`}>
    <div role="group" aria-label={`Controles de áudio: ${volume.label}`} className={`flex h-8 items-center rounded-lg bg-black/70 text-stone-100 shadow-md ring-1 ring-white/10 ${visible ? "pointer-events-auto" : "pointer-events-none"}`}
      onPointerEnter={(event) => { if (event.pointerType !== "touch") setHover(true); }} onPointerLeave={() => setHover(false)} onPointerDown={(event) => { if (event.pointerType === "touch") setTouchOpen(true); }}
      onFocus={() => setFocusInside(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusInside(false); }}>
      {blocked ? <button type="button" className="stream-audio-unblock flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-2.5 text-xs font-semibold text-white hover:bg-brand-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300" onClick={() => volume.onUnblock?.()}><RiVolumeUpFill className="h-4 w-4" aria-hidden="true" />Ativar áudio</button> : <>
        <button ref={buttonRef} type="button" className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-400 ${muted ? "text-red-300" : ""}`}
          aria-label={muted ? `Ativar áudio de ${volume.label}` : `Mutar ${volume.label}`} aria-haspopup={contextMenu ? "menu" : undefined} aria-expanded={contextMenu ? Boolean(menu) : undefined} aria-controls={menu ? menuId : undefined}
          title={muted ? "Ativar áudio" : `Mutar${contextMenu ? " (botão direito: mais opções)" : ""}`} onClick={volume.onToggleMute} onKeyDown={onButtonKey}><Icon className="h-4 w-4" /></button>
        <span className={`flex items-center gap-2 overflow-hidden transition-[width,padding] duration-200 ${expanded ? "w-36 pr-2.5" : "w-0"}`}>
          <input type="range" min={0} max={100} step={5} value={percent} className="range-slider min-w-0 flex-1 text-brand-400 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400" style={filledTrack(percent)}
            onChange={(event) => volume.onChange(Number(event.target.value) / 100)} aria-label={`Volume de ${volume.label}`} aria-valuetext={`${percent}%`} />
          <small className="w-8 shrink-0 text-right text-[10px] font-semibold tabular-nums text-stone-300" aria-hidden="true">{percent}%</small>
        </span>
      </>}
    </div>
    {menu && createPortal(<div ref={menuRef} id={menuId} role="menu" aria-label={`Controles de áudio: ${volume.label}`} tabIndex={-1} onKeyDown={onMenuKey} onContextMenu={(event) => event.preventDefault()}
      className="stream-audio-menu fixed z-[600] grid gap-0.5 rounded-xl border border-stone-200 bg-white p-1.5 text-stone-800 shadow-2xl dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100" style={{ left: menu.left, top: menu.top, width: MENU_SIZE.width }}>
      <div className="truncate px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">{volume.label.charAt(0).toUpperCase() + volume.label.slice(1)}</div>
      <button type="button" role="menuitemcheckbox" aria-checked={muted} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-stone-100 focus-visible:bg-stone-100 focus-visible:outline-2 focus-visible:outline-brand-400 dark:hover:bg-white/10 dark:focus-visible:bg-white/10" onClick={volume.onToggleMute}>
        <RiVolumeMuteFill className="h-4 w-4 shrink-0 text-stone-500 dark:text-stone-400" aria-hidden="true" /><span className="flex-1">Mutar transmissão</span>
        <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${muted ? "border-brand-500 bg-brand-500 text-white" : "border-stone-300 dark:border-stone-600"}`} aria-hidden="true">{muted && <RiCheckFill className="h-3 w-3" />}</span>
      </button>
      <div className="grid gap-1.5 px-2 py-1.5">
        <span className="flex items-center justify-between text-sm"><span id={`${menuId}-volume`}>Volume da transmissão</span><span className="text-xs tabular-nums text-stone-500 dark:text-stone-400">{percent}%</span></span>
        <input type="range" min={0} max={100} step={5} value={percent} className="range-slider w-full text-brand-500 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400" style={filledTrack(percent)} onChange={(event) => volume.onChange(Number(event.target.value) / 100)} aria-labelledby={`${menuId}-volume`} aria-valuetext={`${percent}%`} />
      </div>
    </div>, menu.host)}
  </div>;
}

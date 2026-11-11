"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { RiExternalLinkFill, RiEyeOffFill, RiFullscreenExitFill, RiFullscreenFill, RiPictureInPictureFill, RiVolumeDownFill, RiVolumeMuteFill, RiVolumeUpFill } from "@remixicon/react";
import { Button, IconButton } from "../ui";
import { MEDIA_CONTROLLER_IDLE_MS, controllerPinned, controllerVisible } from "./media-controller-state";
import { volumeFromKey, volumeFromPointer, volumePercent } from "./stream-volume";

type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

/* botões sobre o vídeo: claros nos dois temas (a superfície de vídeo é sempre escura) */
export const MEDIA_BUTTON_CLASS = "!text-stone-100 hover:!bg-white/10";

/* fora do componente: o lint do React não deixa mexer em nós vindos de ref dentro dele */
function markSurfaceIdle(surface: HTMLElement, idle: boolean) { surface.style.cursor = idle ? "none" : ""; }

const fullscreenElementOf = (doc: Document) => doc.fullscreenElement ?? (doc as FullscreenDocument).webkitFullscreenElement ?? null;

/** Tela cheia de um elemento qualquer (quadradinho da grade, janela separada), no documento dele — na janela
 *  separada a Fullscreen API é a daquela janela. */
export async function toggleElementFullscreen(element: HTMLElement | null) {
  if (!element) return;
  const doc = element.ownerDocument as FullscreenDocument;
  if (fullscreenElementOf(doc)) {
    if (typeof doc.exitFullscreen === "function") await doc.exitFullscreen();
    else await doc.webkitExitFullscreen?.();
    return;
  }
  const target = element as FullscreenElement;
  if (typeof target.requestFullscreen === "function") await target.requestFullscreen();
  else if (typeof target.webkitRequestFullscreen === "function") await target.webkitRequestFullscreen();
  else throw new Error("fullscreen indisponível");
}

/** `onUnblock` existe só enquanto o navegador bloqueia o autoplay deste áudio: o controlador mostra "Ativar áudio". */
export type MediaVolume = { value: number; label: string; onChange(value: number): void; onToggleMute(): void; onUnblock?: (() => void) | null };

/** Alto-falante com o slider VERTICAL num popover acima dele: abre com o mouse em cima ou com o foco de teclado,
 *  clique alterna o mudo, Esc fecha e devolve o foco. No toque (sem hover) o toque abre o slider em vez de mutar.
 *  O popover é `fixed` (o quadradinho da grade corta o que transborda): nenhum ancestral pode ter transform/filtro. */
export function VolumeControl({ volume, onOpenChange }: { volume: MediaVolume; onOpenChange?(open: boolean): void }) {
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const touchToggleRef = useRef(false);
  const draggingRef = useRef(false);
  const sliderId = useId();
  const percent = volumePercent(volume.value);
  const muted = volume.value === 0;
  const notifyOpen = useEffectEvent((open: boolean) => onOpenChange?.(open));
  useEffect(() => { notifyOpen(Boolean(anchor)); }, [anchor]);
  useEffect(() => {
    if (!anchor) return;
    const win = wrapRef.current?.ownerDocument.defaultView;
    if (!win) return;
    // a posição é da hora em que abriu: rolar ou redimensionar fecha em vez de deixar o popover solto
    const close = () => setAnchor(null);
    win.addEventListener("resize", close);
    win.addEventListener("scroll", close, true);
    return () => { win.removeEventListener("resize", close); win.removeEventListener("scroll", close, true); };
  }, [anchor]);
  useEffect(() => () => { if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current); }, []);
  const cancelClose = () => { if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current); closeTimerRef.current = null; };
  const open = () => {
    cancelClose();
    const box = wrapRef.current?.querySelector("button")?.getBoundingClientRect();
    if (box) setAnchor({ left: box.left + box.width / 2, top: box.top - 8 });
  };
  const scheduleClose = () => { cancelClose(); closeTimerRef.current = window.setTimeout(() => { closeTimerRef.current = null; if (!draggingRef.current && !wrapRef.current?.contains(wrapRef.current.ownerDocument.activeElement)) setAnchor(null); }, 250); };
  const fromPointer = (event: ReactPointerEvent<HTMLElement>) => { const box = trackRef.current?.getBoundingClientRect(); if (box) volume.onChange(volumeFromPointer(event.clientY, box)); };
  const onSliderKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setAnchor(null); wrapRef.current?.querySelector("button")?.focus(); return; }
    const next = volumeFromKey(event.key, volume.value);
    if (next === null) return;
    event.preventDefault();
    volume.onChange(next);
  };
  const Icon = muted ? RiVolumeMuteFill : volume.value < 0.5 ? RiVolumeDownFill : RiVolumeUpFill;
  return <span ref={wrapRef} className="media-volume relative flex" onPointerEnter={(event) => { if (event.pointerType !== "touch") open(); }} onPointerLeave={(event) => { if (event.pointerType !== "touch") scheduleClose(); }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) scheduleClose(); }}>
    <IconButton size="sm" active={muted} className={MEDIA_BUTTON_CLASS} aria-controls={sliderId} aria-label={muted ? `Ativar áudio de ${volume.label}` : `Mutar ${volume.label}`} title={muted ? "Ativar áudio" : "Mutar"}
      onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) open(); }}
      onPointerDown={(event) => { if (event.pointerType === "touch") { touchToggleRef.current = true; if (anchor) setAnchor(null); else open(); } }}
      onClick={() => { if (touchToggleRef.current) { touchToggleRef.current = false; return; } volume.onToggleMute(); }}
      onKeyDown={(event) => { if (event.key === "ArrowUp" && !anchor) { event.preventDefault(); open(); } }}><Icon className="h-4 w-4" /></IconButton>
    {anchor && <span className="media-volume-popover pointer-events-auto fixed z-[600] grid w-11 justify-items-center gap-2 rounded-xl border border-white/10 bg-stone-900 px-1.5 pb-2 pt-3 text-stone-100 shadow-lg shadow-black/40" style={{ left: anchor.left, top: anchor.top, transform: "translate(-50%, -100%)" }} onPointerEnter={cancelClose}>
      {/* slider de janela do WAI-ARIA: vertical, setas/PageUp/PageDown/Home/End, arrastar na trilha */}
      <span id={sliderId} role="slider" tabIndex={0} aria-orientation="vertical" aria-label={`Volume de ${volume.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${percent}%`}
        className="group/slider relative flex h-28 w-6 cursor-pointer touch-none justify-center rounded-md focus-visible:outline-2 focus-visible:outline-brand-400"
        onKeyDown={onSliderKey}
        onPointerDown={(event) => { if (event.button !== 0) return; event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId); draggingRef.current = true; fromPointer(event); }}
        onPointerMove={(event) => { if (draggingRef.current && event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event); }}
        onPointerUp={(event) => { draggingRef.current = false; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
        onPointerCancel={() => { draggingRef.current = false; }}>
        <span ref={trackRef} className="relative h-full w-1.5 overflow-hidden rounded-full bg-white/20" aria-hidden="true"><span className="absolute inset-x-0 bottom-0 rounded-full bg-brand-400" style={{ height: `${percent}%` }} /></span>
        <span className="pointer-events-none absolute left-1/2 h-3.5 w-3.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-white shadow ring-2 ring-brand-400 transition-transform group-hover/slider:scale-110" style={{ bottom: `${percent}%` }} aria-hidden="true" />
      </span>
      <span className="text-[10px] font-semibold tabular-nums text-stone-300" aria-hidden="true">{percent}%</span>
    </span>}
  </span>;
}

export type MediaControllerProps = {
  /** player = ampliado no palco; popout = janela separada; compact = quadradinho da grade ou miniplayer (só os botões) */
  variant: "player" | "popout" | "compact";
  label: string;
  kicker?: string;
  autoHide?: boolean;
  /** muda → o controlador reaparece (troca de sessão/fonte) */
  revealKey?: string | number;
  /** menu do workspace aberto no host da tela cheia etc. */
  isExternallyPinned?(): boolean;
  volume?: MediaVolume | null;
  pictureInPicture?: { active: boolean; supported: boolean; onToggle(): void } | null;
  onPopOut?(): void;
  /** sem isto o botão de tela cheia usa a própria superfície (o pai do controlador) */
  fullscreen?: { active: boolean; onToggle(): void } | null;
  showFullscreen?: boolean;
  onFullscreenError?(): void;
  onStopWatching?(): void;
  /** linha do condutor (play/pause, posição, episódios) — ocupa o começo da barra */
  leading?: ReactNode;
  /** ações extras antes do volume (votar pausa, voltar para a chamada, fechar) */
  actions?: ReactNode;
  /** barra da chamada na tela cheia; recebe se o controlador está visível para ligar os cliques */
  footer?: (visible: boolean) => ReactNode;
  /** false = sem barra embaixo: YouTube (tem a própria) e transmissão de tela (o áudio é a pílula StreamAudioControl, como
   *  no Fluxer); os botões (PiP, outra janela, tela cheia, parar de assistir) vão para o cabeçalho */
  bar?: boolean;
  /** só com bar=false: os botões saem do cabeçalho e ficam embaixo à direita, na mesma linha da pílula de áudio
   *  (StreamAudioControl, embaixo à esquerda) — o arranjo do player de transmissão do Fluxer. Usado na tela compartilhada. */
  bottomButtons?: boolean;
  /** com bottomButtons: se houver, os botões vão por portal para este elemento (a linha da barra da chamada, à direita)
   *  e ficam sempre à vista; sem ele (tela cheia, janela separada), ficam embaixo à direita no vídeo. */
  buttonsHost?: HTMLElement | null;
  /** o navegador bloqueou o autoplay do áudio desta fonte: botão "Ativar áudio" sempre visível sobre ela (o clique é o
   *  gesto que destrava). Antes só existia no cabeçalho do palco, que some sozinho — o som ficava mudo sem pista. */
  onUnblockAudio?: (() => void) | null;
};

/** O controlador ÚNICO de uma transmissão: nome, volume (slider vertical), mudo, outra janela, tela cheia e parar de
 *  assistir, mais a linha do condutor da sessão. Aparece ao mexer o mouse, tocar ou focar a superfície (o elemento pai) e
 *  some após 2,8 s parado — nunca com foco de teclado dentro, popover de volume aberto ou ponteiro sobre a barra. */
export function MediaController({ variant, label, kicker, autoHide = true, revealKey, isExternallyPinned, volume, pictureInPicture, onPopOut, fullscreen, showFullscreen = true, onFullscreenError, onStopWatching, leading, actions, footer, bar = true, bottomButtons = false, buttonsHost = null, onUnblockAudio }: MediaControllerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const pointerOnControlsRef = useRef(false);
  const popoverOpenRef = useRef(false);
  const [active, setActive] = useState(true);
  // trocou de fonte/sessão ou passou a sumir sozinho: reaparece (ajuste durante a renderização, sem efeito em cascata)
  const revealToken = `${revealKey ?? ""}|${autoHide}`;
  const [shownToken, setShownToken] = useState(revealToken);
  if (shownToken !== revealToken) { setShownToken(revealToken); setActive(true); }
  const [surfaceFullscreen, setSurfaceFullscreen] = useState(false);
  const visible = controllerVisible({ autoHide, active, pinned: false });

  function pinned() {
    const root = rootRef.current;
    const focused = root?.ownerDocument.activeElement ?? null;
    return controllerPinned({ focusVisibleInside: Boolean(root && focused && root.contains(focused) && focused.matches(":focus-visible")), popoverOpen: popoverOpenRef.current, pointerOnControls: pointerOnControlsRef.current, externalPin: Boolean(isExternallyPinned?.()) });
  }
  function scheduleHide() {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    if (!autoHide) return;
    timerRef.current = window.setTimeout(() => { timerRef.current = null; if (pinned()) scheduleHide(); else setActive(false); }, MEDIA_CONTROLLER_IDLE_MS);
  }
  function reveal() { setActive(true); scheduleHide(); }
  function hideNow() { if (!autoHide || pinned()) return; if (timerRef.current !== null) window.clearTimeout(timerRef.current); timerRef.current = null; setActive(false); }
  const restartIdle = useEffectEvent(() => scheduleHide());
  const onSurfaceActivity = useEffectEvent(() => reveal());
  const onSurfaceLeave = useEffectEvent(() => hideNow());

  useEffect(() => {
    restartIdle();
    return () => { if (timerRef.current !== null) window.clearTimeout(timerRef.current); timerRef.current = null; };
  }, [revealToken]);
  // A superfície é o pai: player do palco, quadradinho, corpo da janela separada ou miniplayer.
  useEffect(() => {
    const surface = rootRef.current?.parentElement;
    if (!surface) return;
    let active = true;
    const onActivity = () => { if (active) onSurfaceActivity(); };
    const onLeave = (event: PointerEvent) => { if (active && event.pointerType !== "touch") onSurfaceLeave(); };
    const doc = surface.ownerDocument;
    const onFullscreen = () => { if (active) setSurfaceFullscreen(fullscreenElementOf(doc) === surface); };
    surface.addEventListener("pointermove", onActivity);
    surface.addEventListener("pointerdown", onActivity);
    surface.addEventListener("focusin", onActivity);
    surface.addEventListener("pointerleave", onLeave);
    doc.addEventListener("fullscreenchange", onFullscreen);
    doc.addEventListener("webkitfullscreenchange", onFullscreen);
    return () => {
      active = false;
      surface.removeEventListener("pointermove", onActivity);
      surface.removeEventListener("pointerdown", onActivity);
      surface.removeEventListener("focusin", onActivity);
      surface.removeEventListener("pointerleave", onLeave);
      doc.removeEventListener("fullscreenchange", onFullscreen);
      doc.removeEventListener("webkitfullscreenchange", onFullscreen);
    };
  }, []);
  // Parado e escondido, o cursor some também (como em qualquer player); volta ao mexer.
  useEffect(() => {
    const surface = rootRef.current?.parentElement;
    if (!surface || variant === "compact") return;
    markSurfaceIdle(surface, !visible);
    return () => markSurfaceIdle(surface, false);
  }, [visible, variant]);

  const fullscreenState = fullscreen ?? { active: surfaceFullscreen, onToggle: () => { void toggleElementFullscreen(rootRef.current?.parentElement ?? null).catch(() => onFullscreenError?.()); } };
  const controls = "pointer-events-auto";
  const enterControls = () => { pointerOnControlsRef.current = true; };
  const leaveControls = () => { pointerOnControlsRef.current = false; };
  const fullscreenButton = showFullscreen && <IconButton size="sm" active={fullscreenState.active} className={MEDIA_BUTTON_CLASS} onClick={fullscreenState.onToggle} aria-label={fullscreenState.active ? "Sair da tela cheia" : `Ver ${label} em tela cheia`} title={fullscreenState.active ? "Sair da tela cheia" : "Tela cheia"}>{fullscreenState.active ? <RiFullscreenExitFill className="h-4 w-4" /> : <RiFullscreenFill className="h-4 w-4" />}</IconButton>;
  const buttons = <>
    {actions}
    {volume && <VolumeControl volume={volume} onOpenChange={(open) => { popoverOpenRef.current = open; if (!open) scheduleHide(); }} />}
    {pictureInPicture && <IconButton size="sm" active={pictureInPicture.active} className={MEDIA_BUTTON_CLASS} disabled={!pictureInPicture.supported} onClick={pictureInPicture.onToggle} aria-label={pictureInPicture.active ? "Fechar Picture-in-Picture" : "Abrir Picture-in-Picture"} title={pictureInPicture.supported ? (pictureInPicture.active ? "Fechar Picture-in-Picture" : "Picture-in-Picture") : "Picture-in-Picture indisponível neste navegador"}><RiPictureInPictureFill className="h-4 w-4" /></IconButton>}
    {onPopOut && <IconButton size="sm" className={MEDIA_BUTTON_CLASS} onClick={onPopOut} aria-label={`Abrir ${label} em outra janela`} title="Abrir em outra janela"><RiExternalLinkFill className="h-4 w-4" /></IconButton>}
    {fullscreenButton}
    {onStopWatching && <IconButton size="sm" className={`media-stop-watching ${MEDIA_BUTTON_CLASS} hover:!text-red-300`} onClick={onStopWatching} aria-label={`Parar de assistir ${label}`} title="Parar de assistir"><RiEyeOffFill className="h-4 w-4" /></IconButton>}
  </>;

  if (variant === "compact") return <div ref={rootRef} className={`media-controller pointer-events-none absolute inset-0 z-[3] flex items-end justify-end p-2 transition-opacity duration-200 ${visible ? "opacity-100" : "opacity-0"}`}>
    <div role="toolbar" aria-label={`Controles de ${label}`} className={`media-controller-bar flex items-center gap-0.5 rounded-lg bg-black/70 p-0.5 text-stone-100 shadow-md ${visible ? controls : "pointer-events-none"}`} onPointerEnter={enterControls} onPointerLeave={leaveControls}>{buttons}</div>
  </div>;

  const unblockAudio = onUnblockAudio ?? volume?.onUnblock ?? null;
  return <>{unblockAudio && <Button size="sm" variant="primary" className="media-controller-unblock absolute left-1/2 top-1/2 z-[6] -translate-x-1/2 -translate-y-1/2 shadow-lg" onClick={unblockAudio}><RiVolumeUpFill className="h-4 w-4" aria-hidden="true" />Ativar áudio</Button>}<div ref={rootRef} className={`media-controller pointer-events-none absolute inset-0 z-[4] flex flex-col justify-between text-stone-100 transition-opacity duration-200 ${visible ? "opacity-100" : "opacity-0"}`}>
    <div className="media-controller-header flex items-start gap-3 bg-gradient-to-b from-black/70 to-transparent p-4">
      <span className="grid min-w-0 gap-0.5">{kicker && <small className="text-[10px] font-bold uppercase tracking-wide text-brand-300">{kicker}</small>}<strong className="truncate text-base font-semibold">{label}</strong></span>
      {!bar && !bottomButtons && <span className={`ml-auto flex shrink-0 items-center gap-1 rounded-lg bg-black/50 p-0.5 ${visible ? controls : "pointer-events-none"}`} onPointerEnter={enterControls} onPointerLeave={leaveControls}>{buttons}</span>}
    </div>
    {bar && <div className={`px-3.5 pb-3.5 ${footer ? "mb-[84px]" : ""}`}>
      <div role="toolbar" aria-label={`Controles de ${label}`} className={`media-controller-bar flex min-h-[52px] items-center gap-2 rounded-xl border border-white/10 bg-stone-950/85 px-2.5 py-1.5 ${visible ? controls : "pointer-events-none"}`} onPointerEnter={enterControls} onPointerLeave={leaveControls}>
        {leading && <div className="flex min-w-0 flex-1 items-center gap-1.5">{leading}</div>}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">{buttons}</div>
      </div>
    </div>}
    {!bar && bottomButtons && buttonsHost && createPortal(<div role="toolbar" aria-label={`Controles de ${label}`} className="media-controller-stream-buttons flex h-9 items-center gap-0.5 rounded-lg bg-black/70 px-0.5 shadow-md ring-1 ring-white/10">{buttons}</div>, buttonsHost)}
    {!bar && bottomButtons && !buttonsHost && <div role="toolbar" aria-label={`Controles de ${label}`} className={`media-controller-stream-buttons absolute right-4 flex h-8 items-center gap-0.5 rounded-lg bg-black/70 shadow-md ring-1 ring-white/10 ${footer ? "bottom-[100px]" : "bottom-4"} ${visible ? controls : "pointer-events-none"}`} onPointerEnter={enterControls} onPointerLeave={leaveControls}>{buttons}</div>}
    {footer?.(visible)}
  </div></>;
}

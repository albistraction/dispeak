"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { RiArrowLeftUpFill, RiCloseFill, RiDraggable, RiMovieFill } from "@remixicon/react";
import { IconButton } from "../ui";
import { CallStreamVideo } from "./call-grid";
import { MEDIA_BUTTON_CLASS, MediaController, type MediaVolume } from "./media-controller";
import { StreamAudioControl } from "./stream-audio-control";
import { MINIPLAYER_CORNER_KEY, clampMiniplayer, cornerFromKey, cornerPosition, isDrag, miniplayerSize, nearestCorner, parseMiniplayerCorner, type MiniplayerCorner, type Point } from "./miniplayer-position";

function readCorner() { try { return parseMiniplayerCorner(localStorage.getItem(MINIPLAYER_CORNER_KEY)); } catch { return parseMiniplayerCorner(null); } }
const viewportOf = () => ({ width: window.innerWidth, height: window.innerHeight });

/** Miniplayer flutuante: a transmissão (ou a sessão sincronizada) continua num canto enquanto a pessoa lê uma sala de
 *  texto ou Amigos. Arrasta pela superfície (ou pela alça, com as setas), solta no canto mais próximo e nunca sai da
 *  janela. Vai por portal para o <body>: o RoomClient do servidor fica escondido (display:none) fora da sala de voz.
 *  "Fechar" só esconde o miniplayer e para de assistir — a chamada continua. Superfície de vídeo: escura nos dois
 *  temas, com borda que acompanha o tema para não se perder no fundo claro. */
export function Miniplayer({ label, kicker, stream, stallName, sourceMinimized, syncTitle, volume, onReturn, onClose, onPopOut }: { label: string; kicker: string; stream: MediaStream | null; stallName?: string; sourceMinimized?: boolean; syncTitle?: string; volume?: MediaVolume | null; onReturn(): void; onClose(): void; onPopOut?(): void }) {
  const [corner, setCorner] = useState<MiniplayerCorner>(readCorner);
  const [viewport, setViewport] = useState(viewportOf);
  const [dragPosition, setDragPosition] = useState<Point | null>(null);
  const dragRef = useRef<{ pointerId: number; start: Point; origin: Point; moved: boolean } | null>(null);
  const size = miniplayerSize(viewport);
  const position = dragPosition ?? cornerPosition(corner, size, viewport);
  useEffect(() => {
    let active = true;
    const onResize = () => { if (active) setViewport(viewportOf()); };
    window.addEventListener("resize", onResize);
    return () => { active = false; window.removeEventListener("resize", onResize); };
  }, []);
  const remember = (next: MiniplayerCorner) => { setCorner(next); try { localStorage.setItem(MINIPLAYER_CORNER_KEY, next); } catch { /* armazenamento bloqueado: vale só nesta aba */ } };
  const startDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button, input, [role=slider]")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: position, moved: false };
  };
  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    const current = { x: event.clientX, y: event.clientY };
    if (!drag.moved && !isDrag(drag.start, current)) return;
    drag.moved = true;
    setDragPosition(clampMiniplayer({ x: drag.origin.x + current.x - drag.start.x, y: drag.origin.y + current.y - drag.start.y }, size, viewport));
  };
  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.moved && dragPosition) remember(nearestCorner(dragPosition, size, viewport));
    setDragPosition(null);
  };
  return createPortal(<section className={`miniplayer fixed z-[550] touch-none select-none overflow-hidden rounded-xl border border-stone-300 bg-stone-950 shadow-2xl shadow-black/40 dark:border-white/10 ${dragPosition ? "cursor-grabbing" : "cursor-grab transition-[translate] duration-300 ease-in-out"}`} style={{ left: 0, top: 0, translate: `${position.x}px ${position.y}px`, width: size.width, height: size.height }} aria-label={`Miniplayer — ${label}`}
    onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
    {stream ? <CallStreamVideo stream={stream} fit="contain" stallName={stallName} sourceMinimized={sourceMinimized} /> : <span className="absolute inset-0 grid place-content-center justify-items-center gap-2 px-4 text-center text-stone-100"><span className="grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/40"><RiMovieFill className="h-5 w-5" /></span><b className="line-clamp-2 max-w-full text-sm font-semibold">{syncTitle ?? label}</b><small className="text-xs text-stone-400">A sessão continua tocando</small></span>}
    {/* tela de outra pessoa: o áudio é a pílula (como no palco e na grade); a sessão sincronizada segue no volume do controlador */}
    {stream && volume && <StreamAudioControl volume={volume} className="bottom-2 left-2" contextMenu />}
    <MediaController variant="compact" label={label} volume={stream ? null : volume} onPopOut={onPopOut} showFullscreen={false} actions={<>
      <IconButton size="sm" className={MEDIA_BUTTON_CLASS} onClick={onReturn} aria-label="Voltar para a chamada" title="Voltar para a chamada"><RiArrowLeftUpFill className="h-4 w-4" /></IconButton>
      <IconButton size="sm" className={MEDIA_BUTTON_CLASS} onClick={onClose} aria-label={`Fechar miniplayer de ${label}`} title="Fechar miniplayer (continua na chamada)"><RiCloseFill className="h-4 w-4" /></IconButton>
    </>} />
    <span className="pointer-events-none absolute inset-x-0 top-0 z-[2] flex items-center gap-1.5 bg-gradient-to-b from-black/75 via-black/35 to-transparent px-2 pb-4 pt-1.5 text-stone-100">
      {/* alça de teclado: as setas levam o miniplayer ao canto vizinho */}
      <button type="button" className="miniplayer-handle pointer-events-auto grid h-6 w-6 shrink-0 place-items-center rounded-md text-stone-300 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-400" aria-label={`Mover miniplayer (setas mudam de canto; agora: ${corner === "top-left" ? "superior esquerdo" : corner === "top-right" ? "superior direito" : corner === "bottom-left" ? "inferior esquerdo" : "inferior direito"})`} title="Arraste ou use as setas para mudar de canto" onKeyDown={(event) => { const next = cornerFromKey(corner, event.key); if (!next) return; event.preventDefault(); remember(next); }}><RiDraggable className="h-4 w-4" /></button>
      <span className="grid min-w-0 leading-tight"><small className="text-xs font-bold text-brand-300">{kicker}</small><b className="truncate text-xs font-semibold">{label}</b></span>
    </span>
  </section>, document.body);
}

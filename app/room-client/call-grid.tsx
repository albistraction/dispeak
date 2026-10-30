"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ReactNode } from "react";
import { RiCastFill, RiEyeOffFill, RiFullscreenFill, RiHeadphoneFill, RiMicOffFill, RiMoreFill, RiMovieFill, RiPlayFill, RiVideoOnFill } from "@remixicon/react";
import { Avatar } from "../ui";
import { displayedMediaUrl } from "./media-cdn";
import { StreamStallIndicator } from "./stream-stall";
import { CALL_GRID_GAP, bestGridLayout, tileBackgroundColor, type CallGridParticipant, type CallGridTile } from "./call-grid-layout";

/** `stallName` (tela de outra pessoa sendo assistida): mostra o carregando/"travou" quando os quadros param de chegar. */
export function CallStreamVideo({ stream, fit, stallName }: { stream: MediaStream; fit: "contain" | "cover"; stallName?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    return () => { if (video.srcObject === stream) video.srcObject = null; };
  }, [stream]);
  return <>
    <video className={`absolute inset-0 h-full w-full bg-black ${fit === "cover" ? "object-cover" : "object-contain"}`} ref={videoRef} autoPlay playsInline muted><track kind="captions" label="Sem legendas disponíveis" /></video>
    {stallName !== undefined && <StreamStallIndicator videoRef={videoRef} stream={stream} displayName={stallName} compact />}
  </>;
}

/* fundo sempre escuro (fica dentro do palco da chamada, bg-stone-950 nos dois temas); no claro um degrau mais claro para não sumir no palco.
   Quem aparece só com avatar ganha fundo sólido na própria cor de destaque escurecida (tileBackgroundColor). */
const TILE_SURFACE = "bg-stone-800 dark:bg-stone-900";
const NAME_PILL = "pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium leading-4 text-white";

type Anchor = { left: number; right: number; top: number; bottom: number };
type MenuPoint = { x: number; y: number; up: boolean };

/** Menu "Opções" de uma transmissão que a pessoa está assistindo — pelo "⋯" no canto inferior direito do quadradinho ou
 *  pelo botão direito, como no Discord. Posição fixa: o quadradinho tem overflow-hidden e cortaria o menu. */
function StreamOptionsMenu({ point, label, onFocus, onStopWatching, onClose }: { point: MenuPoint; label: string; onFocus?(): void; onStopWatching(): void; onClose(): void }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useEffectEvent(() => onClose());
  useEffect(() => {
    menuRef.current?.querySelector("button")?.focus();
    const outside = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); close(); } };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", escape, true); };
  }, []);
  const item = "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm font-medium";
  return <div ref={menuRef} role="menu" aria-label={`Opções de ${label}`} className="fixed z-[900] w-48 rounded-lg border border-white/10 bg-stone-900 p-1.5 text-stone-100 shadow-2xl" style={{ left: Math.max(8, Math.min(point.x, window.innerWidth - 200)), top: point.y, transform: point.up ? "translateY(-100%)" : undefined }}>
    {onFocus && <button type="button" role="menuitem" className={`${item} hover:bg-brand-600 focus-visible:bg-brand-600 focus-visible:outline-none`} onClick={() => { onClose(); onFocus(); }}><RiFullscreenFill className="h-4 w-4 shrink-0" />Ampliar</button>}
    <button type="button" role="menuitem" className={`${item} text-red-400 hover:bg-red-600 hover:text-white focus-visible:bg-red-600 focus-visible:text-white focus-visible:outline-none`} onClick={() => { onClose(); onStopWatching(); }}><RiEyeOffFill className="h-4 w-4 shrink-0" />Parar de assistir</button>
  </div>;
}

/** Um quadradinho 16:9 da chamada: participante (avatar ou webcam), transmissão de tela/webcam ou a sessão sincronizada. `avatarSize` acompanha o tamanho do quadradinho.
 *  Com `onParticipantMenu`, o hover mostra o "⋯" no canto superior direito (volume por pessoa), irmão do botão de ampliar — nunca um botão dentro de outro. */
export function CallTile({ tile, onSelect, selected = false, avatarSize = "xl", className = "", onParticipantMenu, onStopWatching }: { tile: CallGridTile; onSelect?(focusId: string): void; selected?: boolean; avatarSize?: "md" | "lg" | "xl"; className?: string; onParticipantMenu?(participant: CallGridParticipant, anchor: Anchor): void; onStopWatching?(focusId: string): void }) {
  const speaking = tile.kind === "participant" && tile.participant.speaking;
  const playingSound = tile.kind === "participant" && Boolean(tile.participant.playingSound);
  const label = tile.kind === "participant" ? tile.participant.displayName : tile.kind === "stream" ? `${tile.source.displayName} — ${tile.source.kind === "screen" ? "tela" : "webcam"}` : `Sessão — ${tile.title}`;
  const avatarOnly = tile.kind === "participant" && !tile.camera?.stream;
  // tela de outra pessoa que ainda não está sendo assistida: só a capa, nada baixado
  const unwatched = tile.kind === "stream" && !tile.source.stream;
  const stoppable = tile.kind === "stream" && Boolean(tile.source.stream) && !tile.source.local && tile.source.kind === "screen" && onStopWatching;
  const [optionsMenu, setOptionsMenu] = useState<MenuPoint | null>(null);
  const body = <>
    {tile.kind === "participant" && (tile.camera?.stream ? <CallStreamVideo stream={tile.camera.stream} fit="cover" /> : <span className="absolute inset-0 grid place-items-center"><Avatar name={tile.participant.displayName} url={tile.participant.avatarUrl ? displayedMediaUrl(tile.participant.avatarUrl) : null} accent={tile.participant.accentColor} size={avatarSize} className={`shadow-lg transition-shadow duration-200 ${speaking ? "ring-[3px] ring-brand-400" : ""}`} /></span>)}
    {tile.kind === "stream" && (tile.source.stream ? <CallStreamVideo stream={tile.source.stream} fit={tile.source.kind === "screen" ? "contain" : "cover"} stallName={tile.source.kind === "screen" && !tile.source.local ? tile.source.displayName : undefined} /> : <span className="absolute inset-0 grid place-content-center justify-items-center gap-2 px-4 text-center text-stone-300"><RiCastFill className="h-7 w-7" /><span className="rounded-full bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-lg group-hover:bg-brand-500">Assistir transmissão</span></span>)}
    {tile.kind === "sync" && <span className="absolute inset-0 grid place-content-center justify-items-center gap-2 px-4 text-center text-stone-100"><span className="grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/40"><RiPlayFill className="h-5 w-5" /></span><b className="line-clamp-2 max-w-full text-sm font-semibold">{tile.title}</b></span>}
    {tile.kind === "stream" && tile.source.kind === "screen" && <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase leading-4 tracking-wide text-white">Ao vivo</span>}
    <span className={NAME_PILL}>
      {tile.kind === "stream" && (tile.source.kind === "screen" ? <RiCastFill className="h-3.5 w-3.5 shrink-0" /> : <RiVideoOnFill className="h-3.5 w-3.5 shrink-0" />)}
      {tile.kind === "sync" && <RiMovieFill className="h-3.5 w-3.5 shrink-0" />}
      {tile.kind === "participant" && tile.camera && <RiVideoOnFill className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{tile.kind === "participant" ? tile.participant.displayName : tile.kind === "stream" ? tile.source.displayName : "Sessão sincronizada"}</span>
      {tile.kind === "participant" && tile.participant.muted && <RiMicOffFill className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />}
      {tile.kind === "participant" && tile.participant.deafened && <RiHeadphoneFill className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />}
    </span>
    {tile.focusId && onSelect && !unwatched && <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 group-has-[.call-tile-focus:focus-visible]:opacity-100" aria-hidden="true"><span className="rounded-md bg-black/60 px-3 py-1.5 text-sm font-medium text-white">Assistir</span></span>}
    {/* anel do quadradinho: som do soundboard (azul, vence) > fala (verde de "disponível", 3 px, 0,2 s) > selecionado > neutro */}
    <span className={`pointer-events-none absolute inset-0 rounded-lg ring-inset transition-shadow duration-200 ${playingSound ? "ring-[3px] ring-sky-400" : speaking ? "ring-[3px] ring-brand-400" : selected ? "ring-2 ring-brand-500" : "ring-1 ring-white/5 group-hover:ring-white/20"}`} aria-hidden="true" />
  </>;
  const shell = `group relative block aspect-video overflow-hidden rounded-lg ${avatarOnly ? "" : TILE_SURFACE} ${className}`;
  const focusId = tile.focusId;
  const presence = tile.kind !== "participant" ? "" : `${tile.participant.deafened ? ", áudio totalmente mutado" : tile.participant.muted ? ", microfone mutado" : speaking ? ", falando" : ""}${playingSound ? ", tocando som" : ""}`;
  const menuParticipant = tile.kind === "participant" && onParticipantMenu ? tile.participant : null;
  return <div className={shell} data-speaking={speaking || undefined} style={avatarOnly && tile.kind === "participant" ? { backgroundColor: tileBackgroundColor(tile.participant.accentColor) } : undefined} role={focusId && onSelect ? undefined : menuParticipant ? "group" : "img"} aria-label={focusId && onSelect ? undefined : `${label}${presence}`} onContextMenu={stoppable ? (event) => { event.preventDefault(); setOptionsMenu({ x: event.clientX, y: event.clientY, up: false }); } : undefined}>
    {body}
    {focusId && onSelect && <button type="button" className="call-tile-focus absolute inset-0 z-[1] rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400" aria-label={`Assistir ${label}${presence}`} aria-pressed={selected} onClick={() => onSelect(focusId)} />}
    {stoppable && <button type="button" className="call-tile-options absolute bottom-2 right-2 z-[2] grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white opacity-0 transition-opacity hover:bg-black/80 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-brand-400 group-hover:opacity-100 aria-expanded:opacity-100" aria-haspopup="menu" aria-expanded={Boolean(optionsMenu)} aria-label={`Opções de ${label}`} title="Opções" onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setOptionsMenu((open) => open ? null : { x: box.right - 192, y: box.top - 6, up: true }); }}><RiMoreFill className="h-5 w-5" /></button>}
    {stoppable && optionsMenu && <StreamOptionsMenu point={optionsMenu} label={label} onClose={() => setOptionsMenu(null)} onFocus={onSelect && !selected ? () => onSelect(tile.focusId) : undefined} onStopWatching={() => onStopWatching?.(tile.focusId)} />}
    {menuParticipant && <button type="button" className="call-tile-menu absolute right-2 top-2 z-[2] grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white opacity-0 transition-opacity hover:bg-black/80 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-brand-400 group-hover:opacity-100" aria-label={`Mais opções de ${menuParticipant.displayName}`} title="Mais opções" onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); onParticipantMenu?.(menuParticipant, { left: box.left, right: box.right, top: box.top, bottom: box.bottom }); }}><RiMoreFill className="h-5 w-5" /></button>}
  </div>;
}

/** Grade de quadradinhos iguais, centralizada nos dois eixos; a última linha fica centralizada pelo próprio flex-wrap porque a largura da faixa é travada em `colunas × quadradinho`.
 *  `trailing` ocupa uma vaga a mais do mesmo tamanho (ex.: o convite de quem está sozinho na chamada). */
export function CallGrid({ tiles, onSelect, onParticipantMenu, onStopWatching, localUserId, trailing }: { tiles: CallGridTile[]; onSelect(focusId: string): void; onParticipantMenu?(participant: CallGridParticipant, anchor: Anchor): void; onStopWatching?(focusId: string): void; localUserId?: string; trailing?: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let active = true;
    const observer = new ResizeObserver(([entry]) => {
      if (!active || !entry) return;
      const width = Math.floor(entry.contentRect.width), height = Math.floor(entry.contentRect.height);
      setSize((current) => current.width === width && current.height === height ? current : { width, height });
    });
    observer.observe(container);
    return () => { active = false; observer.disconnect(); };
  }, []);
  const layout = bestGridLayout(tiles.length + (trailing ? 1 : 0), size.width, size.height, CALL_GRID_GAP);
  const avatarSize = layout.tileWidth >= 240 ? "xl" : layout.tileWidth >= 160 ? "lg" : "md";
  return <div ref={containerRef} className="call-grid grid min-h-[340px] flex-1 place-items-center overflow-hidden">
    {layout.tileWidth > 0 && <ul className="flex flex-wrap content-center justify-center gap-2" style={{ width: layout.columns * layout.tileWidth + (layout.columns - 1) * CALL_GRID_GAP }} aria-label="Participantes e transmissões da chamada">
      {tiles.map((tile) => <li key={tile.id} style={{ width: layout.tileWidth, height: layout.tileHeight }}><CallTile tile={tile} onSelect={onSelect} onStopWatching={onStopWatching} avatarSize={avatarSize} className="h-full w-full" onParticipantMenu={tile.kind === "participant" && tile.participant.userId !== localUserId ? onParticipantMenu : undefined} /></li>)}
      {trailing && <li key="trailing" style={{ width: layout.tileWidth, height: layout.tileHeight }}>{trailing}</li>}
    </ul>}
  </div>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { RiCastFill, RiHeadphoneFill, RiMicOffFill, RiMovieFill, RiPlayFill, RiVideoOnFill } from "@remixicon/react";
import { Avatar } from "../ui";
import { displayedMediaUrl } from "./media-cdn";
import { CALL_GRID_GAP, bestGridLayout, type CallGridTile } from "./call-grid-layout";

export function CallStreamVideo({ stream, fit }: { stream: MediaStream; fit: "contain" | "cover" }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    return () => { if (video.srcObject === stream) video.srcObject = null; };
  }, [stream]);
  return <video className={`absolute inset-0 h-full w-full bg-black ${fit === "cover" ? "object-cover" : "object-contain"}`} ref={videoRef} autoPlay playsInline muted><track kind="captions" label="Sem legendas disponíveis" /></video>;
}

/* fundo sempre escuro (fica dentro do painel de mídia, bg-stone-950 nos dois temas); no claro um degrau mais claro para não sumir no painel */
const TILE_SURFACE = "bg-stone-800 dark:bg-stone-900";
const NAME_PILL = "absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium leading-4 text-white";

/** Um quadradinho 16:9 da chamada: participante (avatar ou webcam), transmissão de tela/webcam ou a sessão sincronizada. `avatarSize` acompanha o tamanho do quadradinho. */
export function CallTile({ tile, onSelect, selected = false, avatarSize = "xl", className = "" }: { tile: CallGridTile; onSelect?(focusId: string): void; selected?: boolean; avatarSize?: "md" | "lg" | "xl"; className?: string }) {
  const speaking = tile.kind === "participant" && tile.participant.speaking;
  const playingSound = tile.kind === "participant" && Boolean(tile.participant.playingSound);
  const label = tile.kind === "participant" ? tile.participant.displayName : tile.kind === "stream" ? `${tile.source.displayName} — ${tile.source.kind === "screen" ? "tela" : "webcam"}` : `Sessão — ${tile.title}`;
  const body = <>
    {tile.kind === "participant" && (tile.camera ? <CallStreamVideo stream={tile.camera.stream} fit="cover" /> : <>
      <span className="absolute inset-0 opacity-25" style={{ background: tile.participant.accentColor || "#68806e" }} aria-hidden="true" />
      <span className="absolute inset-0 grid place-items-center"><Avatar name={tile.participant.displayName} url={tile.participant.avatarUrl ? displayedMediaUrl(tile.participant.avatarUrl) : null} accent={tile.participant.accentColor} size={avatarSize} /></span>
    </>)}
    {tile.kind === "stream" && <CallStreamVideo stream={tile.source.stream} fit={tile.source.kind === "screen" ? "contain" : "cover"} />}
    {tile.kind === "sync" && <span className="absolute inset-0 grid place-content-center justify-items-center gap-2 px-4 text-center text-stone-100"><span className="grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/40"><RiPlayFill className="h-5 w-5" /></span><b className="line-clamp-2 max-w-full text-sm font-semibold">{tile.title}</b></span>}
    {tile.kind === "stream" && tile.source.kind === "screen" && <span className="absolute left-2 top-2 rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase leading-4 tracking-wide text-white">Ao vivo</span>}
    <span className={NAME_PILL}>
      {tile.kind === "stream" && (tile.source.kind === "screen" ? <RiCastFill className="h-3.5 w-3.5 shrink-0" /> : <RiVideoOnFill className="h-3.5 w-3.5 shrink-0" />)}
      {tile.kind === "sync" && <RiMovieFill className="h-3.5 w-3.5 shrink-0" />}
      {tile.kind === "participant" && tile.camera && <RiVideoOnFill className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{tile.kind === "participant" ? tile.participant.displayName : tile.kind === "stream" ? tile.source.displayName : "Sessão sincronizada"}</span>
      {tile.kind === "participant" && tile.participant.deafened ? <RiHeadphoneFill className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" /> : tile.kind === "participant" && tile.participant.muted && <RiMicOffFill className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />}
    </span>
    {tile.focusId && onSelect && <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true"><span className="rounded-md bg-black/60 px-3 py-1.5 text-sm font-medium text-white">Assistir</span></span>}
    {/* anel do quadradinho: som do soundboard (azul, vence) > fala (marca) > selecionado > neutro */}
    <span className={`pointer-events-none absolute inset-0 rounded-lg ring-inset transition-shadow ${playingSound ? "ring-[3px] ring-sky-400" : speaking ? "ring-2 ring-brand-400" : selected ? "ring-2 ring-brand-500" : "ring-1 ring-white/5 group-hover:ring-white/20"}`} aria-hidden="true" />
  </>;
  const shell = `group relative block aspect-video overflow-hidden rounded-lg ${TILE_SURFACE} ${className}`;
  const focusId = tile.focusId;
  const presence = tile.kind !== "participant" ? "" : `${tile.participant.deafened ? ", áudio totalmente mutado" : tile.participant.muted ? ", microfone mutado" : speaking ? ", falando" : ""}${playingSound ? ", tocando som" : ""}`;
  if (focusId && onSelect) return <button type="button" className={`${shell} text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400`} aria-label={`Assistir ${label}${presence}`} aria-pressed={selected} onClick={() => onSelect(focusId)}>{body}</button>;
  return <div className={shell} role="img" aria-label={`${label}${presence}`}>{body}</div>;
}

/** Grade de quadradinhos iguais, centralizada nos dois eixos; a última linha fica centralizada pelo próprio flex-wrap porque a largura da faixa é travada em `colunas × quadradinho`. */
export function CallGrid({ tiles, onSelect }: { tiles: CallGridTile[]; onSelect(focusId: string): void }) {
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
  const layout = bestGridLayout(tiles.length, size.width, size.height, CALL_GRID_GAP);
  const avatarSize = layout.tileWidth >= 240 ? "xl" : layout.tileWidth >= 160 ? "lg" : "md";
  return <div ref={containerRef} className="call-grid grid min-h-[340px] flex-1 place-items-center overflow-hidden">
    {layout.tileWidth > 0 && <ul className="flex flex-wrap content-center justify-center gap-2" style={{ width: layout.columns * layout.tileWidth + (layout.columns - 1) * CALL_GRID_GAP }} aria-label="Participantes e transmissões da chamada">
      {tiles.map((tile) => <li key={tile.id} style={{ width: layout.tileWidth, height: layout.tileHeight }}><CallTile tile={tile} onSelect={onSelect} avatarSize={avatarSize} className="h-full w-full" /></li>)}
    </ul>}
  </div>;
}

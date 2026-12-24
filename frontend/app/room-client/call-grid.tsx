"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { RiArrowDownSFill, RiArrowUpSFill, RiCastFill, RiExternalLinkFill, RiHeadphoneFill, RiMicOffFill, RiMoreFill, RiMovieFill, RiPictureInPictureExitFill, RiPlayFill, RiPushpinFill, RiUnpinFill, RiVideoOnFill } from "@remixicon/react";
import { Avatar, Button } from "../ui";
import { MediaController, type MediaVolume } from "./media-controller";
import { displayedMediaUrl } from "./media-cdn";
import { StreamStallIndicator } from "./stream-stall";
import { StreamAudioControl } from "./stream-audio-control";
import { StreamViewersBadge } from "./stream-viewers-badge";
import { CALL_GRID_ASPECT, clampMembersRowHeight, defaultMembersRowHeight, fitCallGrid, membersRowBounds, membersRowKeyHeight, participantTileColor, type CallGridParticipant, type CallGridTile } from "./call-grid-layout";

/** `stallName` (tela de outra pessoa sendo assistida): mostra o carregando/"travou" quando os quadros param de chegar,
 *  ou o aviso de janela minimizada com `sourceMinimized`. */
export function CallStreamVideo({ stream, fit, stallName, sourceMinimized = false }: { stream: MediaStream; fit: "contain" | "cover"; stallName?: string; sourceMinimized?: boolean }) {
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
    {stallName !== undefined && <StreamStallIndicator videoRef={videoRef} stream={stream} displayName={stallName} sourceMinimized={sourceMinimized} compact />}
  </>;
}

/* fundo sempre escuro (fica dentro do palco da chamada, preto de verdade nos dois temas); raio 10.
   Quem aparece só com avatar ganha fundo sólido: a cor de destaque escurecida ou, sem ela, um tom estável do id (participantTileColor). */
const TILE_SURFACE = "bg-stone-900";
const NAME_PILL = "pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-md bg-black/60 px-2.5 py-1.5 text-sm font-medium leading-5 text-white";
/* quadradinho pequeno (fileira de membros): a etiqueta volta ao tamanho compacto */
const NAME_PILL_COMPACT = "pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium leading-4 text-white";

type Anchor = { left: number; right: number; top: number; bottom: number };

/** Controlador de uma transmissão no quadradinho (grade e destaque): volume, outra janela, tela cheia do próprio
 *  quadradinho e parar de assistir — o mesmo MediaController do player ampliado, na versão compacta. Fonte aberta em
 *  outra janela vira uma capa com "Trazer de volta" (sem segundo player na grade). */
export type TileStreamController = { volume?: MediaVolume | null; onPopOut?(): void; poppedOut?: boolean; onReturnPopout?(): void; onFullscreenError?(): void };

/** Um quadradinho 16:9 da chamada: participante (avatar ou webcam), transmissão de tela/webcam ou a sessão sincronizada. `avatarSize` acompanha o tamanho do quadradinho.
 *  Com `onSelect`, o quadradinho inteiro é um botão (Enter/Espaço também): fixa no Foco — ou solta, quando `selected` (é o destaque).
 *  Com `onParticipantMenu`, o hover mostra o "⋯" no canto superior direito (volume por pessoa), irmão do botão de ampliar — nunca um botão dentro de outro.
 *  Com `controller` (transmissão tocando), o MediaController compacto aparece no hover/foco (outra janela, tela cheia, parar) e o áudio
 *  da tela fica na pílula StreamAudioControl (alto-falante + slider, botão direito abre o menu de áudio); em tela cheia o quadradinho é só o player. */
export function CallTile({ tile, onSelect, selected = false, avatarSize = "xl", className = "", onParticipantMenu, onStopWatching, controller, connecting = false }: { connecting?: boolean; tile: CallGridTile; onSelect?(tile: CallGridTile): void; selected?: boolean; avatarSize?: "md" | "lg" | "xl"; className?: string; onParticipantMenu?(participant: CallGridParticipant, anchor: Anchor): void; onStopWatching?(focusId: string): void; controller?: TileStreamController | null }) {
  const speaking = tile.kind === "participant" && tile.participant.speaking;
  const playingSound = tile.kind === "participant" && Boolean(tile.participant.playingSound);
  const label = tile.kind === "participant" ? tile.participant.displayName : tile.kind === "stream" ? `${tile.source.displayName} — ${tile.source.kind === "screen" ? "tela" : "webcam"}` : `Sessão — ${tile.title}`;
  const avatarOnly = tile.kind === "participant" && !tile.camera?.stream;
  // tela de outra pessoa que ainda não está sendo assistida: só a capa, nada baixado
  const unwatched = tile.kind === "stream" && !tile.source.stream;
  const stoppable = tile.kind === "stream" && Boolean(tile.source.stream) && !tile.source.local && tile.source.kind === "screen" && onStopWatching;
  const live = tile.kind === "stream" && Boolean(tile.source.stream);
  const poppedOut = live && Boolean(controller?.poppedOut);
  const streamLabel = tile.kind === "stream" ? tile.source.displayName : label;
  const body = <>
    {tile.kind === "participant" && (tile.camera?.stream ? <CallStreamVideo stream={tile.camera.stream} fit="cover" /> : <span className="absolute inset-0 grid place-items-center"><span className={`relative aspect-square ${avatarSize === "md" ? "w-10" : "w-[clamp(56px,17cqw,120px)]"}`}>{speaking && <span className="call-speaking-pulse pointer-events-none absolute inset-0 rounded-full border-2 border-white/60" aria-hidden="true" />}<Avatar name={tile.participant.displayName} url={tile.participant.avatarUrl ? displayedMediaUrl(tile.participant.avatarUrl) : null} accent={tile.participant.accentColor || "rgba(255,255,255,0.2)"} size={avatarSize} className={`!h-full !w-full ${avatarSize === "md" ? "" : "!text-[clamp(1.125rem,6cqw,2.75rem)]"} shadow-lg transition-shadow duration-150 ${speaking ? "ring-[3px] ring-white/90" : ""}`} /></span></span>)}
    {tile.kind === "stream" && (poppedOut ? <span className="pointer-events-none absolute inset-0 z-[2] grid place-content-center justify-items-center gap-1.5 px-3 pb-6 text-center text-stone-300">{avatarSize !== "md" && <span className="flex items-center gap-1.5 text-xs font-medium text-stone-100"><RiExternalLinkFill className="h-4 w-4 shrink-0" />Em outra janela</span>}{controller?.onReturnPopout && <Button size="sm" className="pointer-events-auto bg-white/10 text-white hover:bg-white/20" onClick={controller.onReturnPopout}><RiPictureInPictureExitFill className="h-4 w-4" />Trazer de volta</Button>}</span> : tile.source.stream ? <CallStreamVideo stream={tile.source.stream} fit={tile.source.kind === "screen" ? "contain" : "cover"} stallName={tile.source.kind === "screen" && !tile.source.local ? tile.source.displayName : undefined} sourceMinimized={tile.source.sourceMinimized} /> : <span className="absolute inset-0 grid place-content-center justify-items-center gap-2 px-4 text-center text-stone-300"><RiCastFill className="h-7 w-7" /><span className="rounded-lg bg-white/15 px-4 py-2 text-sm font-semibold text-white shadow-lg transition-colors duration-150 group-hover:bg-white/25">{connecting ? "Conectando…" : "Assistir transmissão"}</span></span>)}
    {tile.kind === "sync" && <span className="absolute inset-0 grid place-content-center justify-items-center gap-2 px-4 text-center text-stone-100"><span className="grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-black/40"><RiPlayFill className="h-5 w-5" /></span><b className="line-clamp-2 max-w-full text-sm font-semibold">{tile.title}</b></span>}
    {/* "Ao vivo" + quem está assistindo (olho e número, abre a lista): a plateia aparece para quem transmite e para quem assiste */}
    {tile.kind === "stream" && tile.source.kind === "screen" && <span className="pointer-events-none absolute left-2 top-2 z-[2] flex items-center gap-1.5"><span className="rounded-md bg-danger-600 px-1.5 py-0.5 text-xs font-bold leading-4 text-white">Ao vivo</span>{tile.source.viewers && <StreamViewersBadge viewers={tile.source.viewers} />}</span>}
    {/* miniatura: os botões do controlador ocupam o lugar do nome enquanto o mouse está nela */}
    <span className={avatarSize === "md" ? `${NAME_PILL_COMPACT} ${live && controller && !poppedOut ? "transition-opacity group-hover:opacity-0 group-focus-within:opacity-0" : ""}` : NAME_PILL}>
      {tile.kind === "stream" && (tile.source.kind === "screen" ? <RiCastFill className="h-3.5 w-3.5 shrink-0" /> : <RiVideoOnFill className="h-3.5 w-3.5 shrink-0" />)}
      {tile.kind === "sync" && <RiMovieFill className="h-3.5 w-3.5 shrink-0" />}
      {tile.kind === "participant" && tile.camera && <RiVideoOnFill className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{tile.kind === "participant" ? tile.participant.displayName : tile.kind === "stream" ? tile.source.displayName : "Sessão sincronizada"}</span>
      {tile.kind === "participant" && tile.participant.muted && <RiMicOffFill className="h-4 w-4 shrink-0 text-danger-400" aria-hidden="true" />}
      {tile.kind === "participant" && tile.participant.deafened && <RiHeadphoneFill className="h-4 w-4 shrink-0 text-danger-400" aria-hidden="true" />}
    </span>
    {onSelect && !unwatched && !poppedOut && <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 group-has-[.call-tile-focus:focus-visible]:opacity-100 group-[:fullscreen]:hidden" aria-hidden="true"><span className="flex items-center gap-1.5 rounded-md bg-black/60 px-3 py-1.5 text-sm font-medium text-white">{selected ? <><RiUnpinFill className="h-4 w-4" />Soltar</> : avatarOnly ? <><RiPushpinFill className="h-4 w-4" />Destacar</> : "Assistir"}</span></span>}
    {/* anel do quadradinho: som do soundboard (azul, vence) > fala com webcam (branco, 3 px; com só avatar o anel fica no avatar) > selecionado (branco) > neutro */}
    <span className={`pointer-events-none absolute inset-0 rounded-[10px] ring-inset transition-shadow duration-150 ${playingSound ? "ring-[3px] ring-sound-400" : speaking && !avatarOnly ? "ring-[3px] ring-white/90" : selected ? "ring-2 ring-white/70" : "ring-1 ring-white/5 group-hover:ring-white/20"}`} aria-hidden="true" />
  </>;
  const shell = `group @container relative block aspect-video overflow-hidden rounded-[10px] ${avatarOnly ? "" : TILE_SURFACE} ${className}`;
  const selectVerb = selected ? "Soltar" : unwatched || !avatarOnly ? "Assistir" : "Destacar";
  const presence = tile.kind !== "participant" ? "" : `${tile.participant.deafened ? ", áudio totalmente mutado" : tile.participant.muted ? ", microfone mutado" : speaking ? ", falando" : ""}${playingSound ? ", tocando som" : ""}`;
  const menuParticipant = tile.kind === "participant" && onParticipantMenu ? tile.participant : null;
  return <div className={shell} data-speaking={speaking || undefined} style={avatarOnly && tile.kind === "participant" ? { backgroundColor: participantTileColor(tile.participant.userId, tile.participant.accentColor) } : undefined} role={onSelect ? undefined : menuParticipant ? "group" : "img"} aria-label={onSelect ? undefined : `${label}${presence}`}>
    {body}
    {onSelect && <button type="button" className="call-tile-focus absolute inset-0 z-[1] rounded-[10px] group-[:fullscreen]:pointer-events-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white" aria-label={`${selectVerb} ${label}${presence}`} aria-pressed={selected} onClick={() => onSelect(tile)} />}
    {live && !poppedOut && controller && <MediaController variant="compact" label={streamLabel} onPopOut={controller.onPopOut} onFullscreenError={controller.onFullscreenError} onStopWatching={stoppable ? () => onStopWatching?.(tile.focusId) : undefined} />}
    {/* áudio da tela: pílula no canto superior direito + menu no botão direito (no lugar do volume da barra) */}
    {live && !poppedOut && controller?.volume && <StreamAudioControl volume={controller.volume} className="right-2 top-2" contextMenu />}
    {menuParticipant && <button type="button" className="call-tile-menu absolute right-2 top-2 z-[2] grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white opacity-0 transition-opacity hover:bg-black/80 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white group-hover:opacity-100" aria-label={`Mais opções de ${menuParticipant.displayName}`} data-tooltip="Mais opções" onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); onParticipantMenu?.(menuParticipant, { left: box.left, right: box.right, top: box.top, bottom: box.bottom }); }}><RiMoreFill className="h-5 w-5" /></button>}
  </div>;
}

/** Mede o elemento (ou o pai dele, com `parent`) pelo ResizeObserver; só muda o estado quando o tamanho inteiro muda. */
function useElementSize<T extends HTMLElement>(parent = false) {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = parent ? ref.current?.parentElement : ref.current;
    if (!element) return;
    let active = true;
    const observer = new ResizeObserver(([entry]) => {
      if (!active || !entry) return;
      const width = Math.floor(entry.contentRect.width), height = Math.floor(entry.contentRect.height);
      setSize((current) => current.width === width && current.height === height ? current : { width, height });
    });
    observer.observe(element);
    return () => { active = false; observer.disconnect(); };
  }, [parent]);
  return [ref, size] as const;
}

/** Grade (modo padrão da chamada): quadradinhos iguais centralizados nos dois eixos; a última linha centraliza pelo flex-wrap porque a largura
 *  da faixa é travada em `colunas × quadradinho`. Tamanho, espaço e margem saem de `fitCallGrid` (recalculado no resize); o que não cabe com 220
 *  de largura vira o "+K" na última vaga, que abre o Foco com a fileira mostrando todos. `trailing` ocupa uma vaga a mais (o convite de quem está sozinho). */
export function CallGrid({ tiles, onSelect, onParticipantMenu, onStopWatching, onShowOverflow, localUserId, trailing, controllerFor, streamsOnly = false, connectingUserId = null }: { /** "Só transmissões": uma tela sozinha ocupa a área toda, sem o teto de quem está só na chamada. */ streamsOnly?: boolean; /** Tela desta pessoa sendo aberta sem sair da grade. */ connectingUserId?: string | null; tiles: CallGridTile[]; onSelect(tile: CallGridTile): void; onParticipantMenu?(participant: CallGridParticipant, anchor: Anchor): void; onStopWatching?(focusId: string): void; onShowOverflow(): void; localUserId?: string; trailing?: ReactNode; controllerFor?(tile: CallGridTile): TileStreamController | null }) {
  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const fit = fitCallGrid(tiles.length + (trailing ? 1 : 0), size.width, size.height, undefined, streamsOnly ? Infinity : undefined);
  const avatarSize = fit.tileWidth >= 240 ? "xl" : fit.tileWidth >= 160 ? "lg" : "md";
  const slot = { width: fit.tileWidth, height: fit.tileHeight };
  const overflow = fit.hiddenCount > 0;
  return <div ref={containerRef} className="call-grid grid min-h-[340px] flex-1 place-items-center overflow-hidden">
    {fit.tileWidth > 0 && <div className="grid h-full w-full place-items-center" style={{ padding: `${fit.paddingY}px ${fit.paddingX}px` }}>
      <ul className="flex flex-wrap content-center justify-center" style={{ gap: fit.gap, width: fit.columns * fit.tileWidth + (fit.columns - 1) * fit.gap }} aria-label="Participantes e transmissões da chamada">
        {tiles.slice(0, fit.visibleCount).map((tile) => <li key={tile.id} style={slot}><CallTile tile={tile} onSelect={onSelect} onStopWatching={onStopWatching} controller={controllerFor?.(tile)} connecting={tile.kind === "stream" && tile.source.userId === connectingUserId} avatarSize={avatarSize} className="h-full w-full" onParticipantMenu={tile.kind === "participant" && tile.participant.userId !== localUserId ? onParticipantMenu : undefined} /></li>)}
        {overflow && <li key="overflow" style={slot}><button type="button" className="call-grid-overflow grid h-full w-full place-content-center justify-items-center gap-1 rounded-[10px] bg-stone-800 text-stone-100 ring-1 ring-inset ring-white/10 transition-colors hover:bg-stone-700 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white dark:bg-stone-900 dark:hover:bg-stone-800" aria-label={`Mais ${fit.hiddenCount} na chamada — ver todos no modo foco`} title="Ver todos no modo foco" onClick={onShowOverflow}><span className="text-2xl font-semibold tabular-nums">+{fit.hiddenCount}</span><span className="text-xs font-medium text-stone-400">Ver todos</span></button></li>}
        {trailing && !overflow && <li key="trailing" style={slot}>{trailing}</li>}
      </ul>
    </div>}
    {tiles.length === 0 && !trailing && <p className="call-grid-empty max-w-xs p-4 text-center text-sm text-stone-400">Ninguém está com a webcam ligada. Para ver todo mundo, ligue <b className="font-semibold text-stone-200">Mostrar participantes sem vídeo</b> em Configurações → Voz e vídeo.</p>}
  </div>;
}

const MEMBERS_ROW_HEIGHT_KEY = "dispeak-call-members-row-height";
const MEMBERS_ROW_HIDDEN_KEY = "dispeak-call-members-row-hidden";
function readStoredRowHeight() { try { const value = Number(localStorage.getItem(MEMBERS_ROW_HEIGHT_KEY)); return Number.isFinite(value) && value > 0 ? value : null; } catch { return null; } }
function readStoredRowHidden() { try { return localStorage.getItem(MEMBERS_ROW_HIDDEN_KEY) === "1"; } catch { return false; } }

/** Fileira de membros do Foco, embaixo do destaque: todos os outros quadradinhos (telas primeiro), rolando na horizontal.
 *  Divisor arrastável em cima (`role="separator"`, setas 16 / Shift 64, Home/End) entre 64 e 40% da área da chamada; a altura e o
 *  "Esconder membros" ficam lembrados no localStorage. A área é o pai (o palco), medida pelo ResizeObserver. */
export function CallMembersRow({ tiles, onSelect, onParticipantMenu, onStopWatching, controllerFor, localUserId }: { /** Mesmo controlador da grade: a outra transmissão também abre em outra janela sem trocar a ampliada. */ controllerFor?(tile: CallGridTile): TileStreamController | null; tiles: CallGridTile[]; onSelect(tile: CallGridTile): void; onParticipantMenu?(participant: CallGridParticipant, anchor: Anchor): void; onStopWatching?(focusId: string): void; localUserId?: string }) {
  const [rootRef, area] = useElementSize<HTMLDivElement>(true);
  const [storedHeight, setStoredHeight] = useState(readStoredRowHeight);
  const [hidden, setHidden] = useState(readStoredRowHidden);
  const drag = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
  const rowId = useId();
  const bounds = membersRowBounds(area.height);
  const height = area.height > 0 ? clampMembersRowHeight(storedHeight ?? defaultMembersRowHeight(area.height), area.height) : storedHeight ?? 96;
  const remember = (next: number) => { setStoredHeight(next); try { localStorage.setItem(MEMBERS_ROW_HEIGHT_KEY, String(next)); } catch { /* armazenamento bloqueado: vale só nesta aba */ } };
  const toggleHidden = () => { const next = !hidden; setHidden(next); try { localStorage.setItem(MEMBERS_ROW_HIDDEN_KEY, next ? "1" : "0"); } catch { /* armazenamento bloqueado: vale só nesta aba */ } };
  const tileWidth = Math.round(height * CALL_GRID_ASPECT);
  return <div ref={rootRef} className="call-members-row flex shrink-0 flex-col">
    <div className="relative flex h-4 shrink-0 items-center">
      {/* divisor de janela do WAI-ARIA: separator focável é widget (o jsx-a11y o trata como estático) */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
      {!hidden && <div role="separator" aria-orientation="horizontal" aria-label="Altura da fileira de membros" aria-controls={rowId} aria-valuenow={height} aria-valuemin={bounds.min} aria-valuemax={bounds.max} tabIndex={0} className="call-members-divider group absolute inset-0 flex cursor-row-resize touch-none items-center justify-center rounded focus-visible:outline-2 focus-visible:outline-white"
        onPointerDown={(event) => { if (event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); drag.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: height }; }}
        onPointerMove={(event) => { const current = drag.current; if (current?.pointerId === event.pointerId) setStoredHeight(clampMembersRowHeight(current.startHeight + current.startY - event.clientY, area.height)); }}
        onPointerUp={(event) => { const current = drag.current; if (current?.pointerId !== event.pointerId) return; drag.current = null; remember(clampMembersRowHeight(current.startHeight + current.startY - event.clientY, area.height)); }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={(event) => { const next = membersRowKeyHeight(event.key, event.shiftKey, height, area.height); if (next === null) return; event.preventDefault(); remember(next); }}>
        <span className="h-1 w-12 rounded-full bg-white/15 transition-colors group-hover:bg-white/40 group-focus-visible:bg-white" aria-hidden="true" />
      </div>}
      <button type="button" className="call-members-toggle relative z-[1] ml-auto flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium text-stone-400 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white" aria-expanded={!hidden} aria-controls={rowId} onClick={toggleHidden}>{hidden ? <RiArrowUpSFill className="h-4 w-4" /> : <RiArrowDownSFill className="h-4 w-4" />}{hidden ? "Mostrar membros" : "Esconder membros"}</button>
    </div>
    <ul id={rowId} className="thin-scroll flex shrink-0 gap-2 overflow-x-auto" hidden={hidden} aria-label="Outras fontes disponíveis">
      {tiles.map((tile) => <li key={tile.id} className="shrink-0" style={{ width: tileWidth, height }}><CallTile tile={tile} onSelect={onSelect} onStopWatching={onStopWatching} controller={controllerFor?.(tile)} avatarSize="md" className="h-full w-full" onParticipantMenu={tile.kind === "participant" && tile.participant.userId !== localUserId ? onParticipantMenu : undefined} /></li>)}
    </ul>
  </div>;
}

"use client";

import { RiCloseFill, RiSearchFill, RiSoundModuleFill, RiVolumeMuteFill, RiVolumeUpFill } from "@remixicon/react";
import { IconButton, TextInput, TileGridSkeleton } from "../ui";
import { soundboardTone } from "./soundboard-tones";

export type SoundboardSound = { id: string; title: string; mp3Url: string };
export type SoundboardTab = "search" | "trending";

const TAB_CLASS = "rounded-full px-2.5 py-1 text-xs font-medium transition-colors";
const TAB_IDLE = "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-300 dark:hover:bg-white/10";
const EMPTY_CLASS = "px-4 py-8 text-center text-xs text-stone-400 dark:text-stone-500";

/* Botão "instantâneo": esfera com volume (gradiente radial na cor do som + brilho
   no topo + sombra colorida), afunda ao clicar e ganha anel azul pulsante enquanto
   o som toca — o mesmo azul do anel "tocando som" da grade da chamada. */
function SoundButton({ sound, playing, disabled, onPlay }: { sound: SoundboardSound; playing: boolean; disabled: boolean; onPlay(sound: SoundboardSound): void }) {
  return <li className="min-w-0">
    <button type="button" disabled={disabled} onClick={() => onPlay(sound)} aria-label={`Tocar ${sound.title}`} title={sound.title} className="group flex w-full flex-col items-center gap-1.5 rounded-lg px-1 pb-1 pt-1.5 text-center focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50">
      <span className="relative grid h-14 w-14 place-items-center" aria-hidden="true">
        {playing && <span className="absolute inset-0 animate-ping rounded-full ring-2 ring-sound-400/70" />}
        <span className={`relative h-14 w-14 overflow-hidden rounded-full bg-radial-[at_35%_28%] ${soundboardTone(sound.id || sound.title)} shadow-md inset-shadow-sm inset-shadow-white/40 transition-[translate,box-shadow,filter] duration-100 group-hover:brightness-110 group-active:translate-y-0.5 group-active:shadow-sm ${playing ? "ring-2 ring-sound-400 ring-offset-2 ring-offset-white dark:ring-offset-stone-900" : "ring-1 ring-black/15 dark:ring-white/10"}`}>
          <span className="absolute left-1/4 top-[10%] h-[30%] w-1/2 rounded-full bg-linear-to-b from-white/60 to-white/0" />
        </span>
      </span>
      <span className={`line-clamp-2 w-full break-words text-xs font-medium leading-tight ${playing ? "text-sound-700 dark:text-sound-300" : "text-stone-700 dark:text-stone-200"}`}>{sound.title}</span>
    </button>
  </li>;
}

/** Popover "Soundboard": busca/em alta do MyInstants numa grade de botões redondos, mais o volume e o mudo LOCAIS dos efeitos (o que eu ouço; os outros continuam ouvindo o que eu tocar). Mesma superfície do popover de estatísticas da conexão. */
export function SoundboardPopover({ className, query, onQueryChange, tab, onTabChange, trending, results, loading, error, playingId, canPlay, volume, muted, onVolumeChange, onToggleMuted, onPlay, onClose }: {
  className: string;
  query: string;
  onQueryChange(value: string): void;
  tab: SoundboardTab;
  onTabChange(tab: SoundboardTab): void;
  trending: SoundboardSound[];
  results: SoundboardSound[];
  loading: boolean;
  error: string;
  playingId: string;
  canPlay: boolean;
  volume: number;
  muted: boolean;
  onVolumeChange(value: number): void;
  onToggleMuted(): void;
  onPlay(sound: SoundboardSound): void;
  onClose(): void;
}) {
  const searching = query.trim().length >= 2;
  const sounds = searching ? results : tab === "trending" ? trending : [];
  const percent = Math.round(volume * 100);
  return (
    <div className={`soundboard-popover absolute bottom-full z-[600] animate-menu-in origin-bottom mb-2 flex h-[26rem] max-h-[calc(100dvh-7rem)] w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-2xl dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 ${className}`} role="dialog" aria-label="Soundboard">
      <header className="flex items-center gap-2 px-4 pb-1 pt-3">
        <RiSoundModuleFill className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />
        <b className="flex-1 text-sm font-semibold">Soundboard</b>
        <button type="button" onClick={onClose} aria-label="Fechar soundboard" className="grid h-6 w-6 place-items-center rounded text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-white/5 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button>
      </header>
      <label className="relative mx-3 mt-2 block shrink-0"><RiSearchFill className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><span className="visually-hidden">Buscar som</span><TextInput className="pl-8" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Buscar som no MyInstants…" /></label>
      {!searching && <nav className="flex shrink-0 gap-1.5 px-3 pt-2" aria-label="Modo de exibição de sons">
        <button type="button" aria-pressed={tab === "trending"} className={`${TAB_CLASS} ${tab === "trending" ? "bg-brand-500 text-white" : TAB_IDLE}`} onClick={() => onTabChange("trending")}>Em alta</button>
        <button type="button" aria-pressed={tab === "search"} className={`${TAB_CLASS} ${tab === "search" ? "bg-brand-500 text-white" : TAB_IDLE}`} onClick={() => onTabChange("search")}>Buscar</button>
      </nav>}
      <div className="thin-scroll mt-2 min-h-0 flex-1 overflow-y-auto border-t border-stone-200 px-2 dark:border-stone-800">
        {error && <div className="mx-1 mt-2 rounded-lg bg-danger-50 p-2 text-xs text-danger-700 dark:bg-danger-950/30 dark:text-danger-300">{error}</div>}
        {!canPlay && sounds.length > 0 && <p className="mx-1 mt-2 rounded-lg bg-stone-100 p-2 text-center text-xs text-stone-500 dark:bg-white/5 dark:text-stone-400">Entre numa sala de voz para tocar sons.</p>}
        {sounds.length > 0 && <ul className="grid grid-cols-4 gap-x-1 gap-y-2 py-3" aria-label={searching ? "Resultados da busca" : "Sons em alta"}>{sounds.map((sound) => <SoundButton key={sound.id} sound={sound} playing={playingId === sound.id} disabled={!canPlay} onPlay={onPlay} />)}</ul>}
        {!searching && tab === "trending" && trending.length === 0 && (loading ? <TileGridSkeleton label="Carregando sons em alta" columns="grid-cols-4" tiles={12} tileClassName="h-[60px] !rounded-lg" className="gap-x-1 gap-y-2 py-3" /> : <p className={EMPTY_CLASS}>Nenhum som em alta encontrado.</p>)}
        {!searching && tab === "search" && <p className={EMPTY_CLASS}>Digite ao menos 2 letras para buscar.</p>}
        {searching && loading && results.length === 0 && <TileGridSkeleton label="Buscando sons" columns="grid-cols-4" tiles={8} tileClassName="h-[60px] !rounded-lg" className="py-3" />}
        {searching && !loading && results.length === 0 && !error && <p className={EMPTY_CLASS}>Nenhum som com esse nome. Tente outra palavra.</p>}
      </div>
      <footer className="grid shrink-0 gap-1 border-t border-stone-200 px-3 pb-2 pt-1.5 dark:border-stone-800">
        <div className="flex items-center gap-2">
          <IconButton size="sm" aria-pressed={muted} className={muted ? "!text-danger-600 dark:!text-danger-400" : ""} aria-label={muted ? "Ativar efeitos sonoros" : "Silenciar efeitos sonoros"} title={muted ? "Ativar efeitos sonoros" : "Silenciar efeitos sonoros (só para você)"} onClick={onToggleMuted}>{muted ? <RiVolumeMuteFill className="h-4 w-4" /> : <RiVolumeUpFill className="h-4 w-4" />}</IconButton>
          <input className="range-slider min-w-0 flex-1 text-brand-500 disabled:cursor-not-allowed disabled:opacity-50" type="range" min={0} max={100} step={1} value={percent} disabled={muted} onChange={(event) => onVolumeChange(Number(event.target.value) / 100)} aria-label="Volume dos efeitos sonoros" aria-valuetext={`${percent}%`} />
          <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums text-stone-500 dark:text-stone-400">{muted ? "Mudo" : `${percent}%`}</span>
        </div>
        {muted && <small className="text-xs text-stone-500 dark:text-stone-400">Você não ouve os sons; os outros continuam ouvindo os que você tocar.</small>}
        <small className="text-xs text-stone-400 dark:text-stone-500">Sons via MyInstants (não oficial)</small>
      </footer>
    </div>
  );
}

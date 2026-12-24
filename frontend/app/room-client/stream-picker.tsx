"use client";

import { RiCastFill, RiCheckFill, RiLoader4Fill } from "@remixicon/react";
import { Button } from "../ui";
import type { CallStreamTile } from "./call-grid-layout";

/** Seletor do modo "Só transmissões": um botão por tela ativa, marcado quando ela está na grade. Marcar outra coloca as duas lado a
 *  lado; desmarcar tira. `failure` é o erro do último "Assistir" pedido aqui (o player ampliado não abre neste modo). */
export function StreamPicker({ screens, shownIds, connectingUserId, failure, onToggle, onShowEveryone }: { screens: readonly CallStreamTile[]; shownIds: ReadonlySet<string>; connectingUserId: string | null; failure: { title: string; description: string; onRetry?(): void } | null; onToggle(tile: CallStreamTile): void; onShowEveryone(): void }) {
  if (screens.length === 0 && !failure) return <div className="stream-picker-empty grid min-h-[340px] flex-1 place-content-center justify-items-center gap-3 p-5 text-center">
    <RiCastFill className="h-8 w-8 text-stone-500" aria-hidden="true" />
    <p className="text-sm text-stone-300">Ninguém está transmitindo a tela agora. Quando alguém começar, aparece aqui.</p>
    <Button size="sm" className="bg-white/10 text-white hover:bg-white/20" onClick={onShowEveryone}>Mostrar participantes</Button>
  </div>;
  return <div className="stream-picker grid shrink-0 gap-2">
    {failure && <div role="alert" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-xs text-stone-300"><span><b className="font-semibold text-danger-400">{failure.title}.</b> {failure.description}</span>{failure.onRetry && <Button size="sm" className="bg-white/10 text-white hover:bg-white/20" onClick={failure.onRetry}>Tentar de novo</Button>}</div>}
    <div role="group" aria-label="Transmissões na grade" className="thin-scroll flex gap-2 overflow-x-auto p-1">
      {screens.map((tile, index) => {
        const connecting = !tile.source.stream && tile.source.userId === connectingUserId;
        const shown = Boolean(tile.source.stream) && shownIds.has(tile.id);
        const name = tile.source.local ? "Sua tela" : tile.source.displayName;
        const Icon = connecting ? RiLoader4Fill : shown ? RiCheckFill : RiCastFill;
        return <button key={tile.id} type="button" aria-pressed={shown} aria-busy={connecting} aria-label={`${name}: ${connecting ? "conectando" : shown ? "tirar da grade" : "colocar na grade"}`} className={`flex h-11 max-w-56 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-white ${index === 0 ? "ml-auto" : ""} ${index === screens.length - 1 ? "mr-auto" : ""} ${shown ? "bg-white text-stone-900 hover:bg-stone-200" : "bg-stone-800 text-stone-200 hover:bg-stone-700"}`} onClick={() => onToggle(tile)}>
          <Icon className={`h-4 w-4 shrink-0 ${connecting ? "animate-spin" : ""}`} aria-hidden="true" /><span className="truncate">{name}</span>
        </button>;
      })}
    </div>
  </div>;
}

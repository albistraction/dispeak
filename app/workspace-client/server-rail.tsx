"use client";

import type { ReactNode } from "react";
import { RiAddFill } from "@remixicon/react";
import { Badge, RailButton } from "../ui";
import { profileMediaUrl } from "./media-cdn";
import type { Server } from "./types";

export type ServerRailItem = { server: Server; pending: number; preview: string };

function serverInitials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map((word) => word[0] ?? "").join("").toUpperCase() || "?"; }
function countBadge(count: number) { return count > 0 ? <Badge tone="danger">{count > 99 ? "99+" : count}</Badge> : undefined; }

/* Barra vertical de servidores (decisão de 2026-10-26 em design-system.md): substitui o antigo
   trocador suspenso. Só apresenta — a troca, a criação e os contadores continuam em workspace-client.tsx.
   bottomInset reserva a faixa coberta pelo painel do usuário flutuante: a rolagem dos ícones termina onde ela começa.
   O rodapé só existe com conteúdo (controles de voz da sidebar recolhida, só no desktop) — sem ele, nenhuma linha solta. */
export function ServerRail({ items, activeServerId, homeActive, homeBadge, onHome, onSelect, onCreate, footer, bottomInset = 0 }: { items: ServerRailItem[]; activeServerId: string; homeActive: boolean; homeBadge: number; onHome: () => void; onSelect: (server: Server) => void; onCreate: () => void; footer?: ReactNode; bottomInset?: number }) {
  return <nav className="server-rail flex h-full w-[72px] shrink-0 flex-col bg-stone-200 dark:bg-stone-950" aria-label="Servidores" style={{ paddingBottom: bottomInset }}>
    <div className="thin-scroll flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto overflow-x-hidden py-3">
      <RailButton label="Amigos e conversas" tone="image" active={homeActive} badge={countBadge(homeBadge)} onClick={onHome}><img src="/concord-mark.png" alt="" className="h-8 w-8 object-contain" /></RailButton>
      <span className="h-0.5 w-8 shrink-0 rounded-full bg-stone-300 dark:bg-stone-800" aria-hidden="true" />
      {items.map((item) => {
        const active = item.server.id === activeServerId;
        const label = item.preview && item.preview !== "Tudo lido" ? `${item.server.name} · ${item.preview}` : item.server.name;
        return <RailButton key={item.server.id} label={label} tone={item.server.iconUrl ? "image" : "neutral"} active={active} unread={item.pending > 0} badge={countBadge(item.pending)} onClick={() => onSelect(item.server)}>{item.server.iconUrl ? <img src={profileMediaUrl(item.server.iconUrl)} alt="" className="h-full w-full object-cover" /> : <span aria-hidden="true">{serverInitials(item.server.name)}</span>}</RailButton>;
      })}
      <RailButton label="Criar servidor" tone="brand" onClick={onCreate}><RiAddFill className="h-5 w-5" /></RailButton>
    </div>
    {footer && <div className="server-rail-footer hidden shrink-0 flex-col items-center gap-1.5 border-t border-stone-300/70 py-2.5 md:flex dark:border-stone-800">{footer}</div>}
  </nav>;
}

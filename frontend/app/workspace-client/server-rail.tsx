"use client";

import type { ReactNode } from "react";
import { RiAddFill, RiDownloadFill, RiTvFill, RiVolumeUpFill } from "@remixicon/react";
import { Badge, BrandMark, RailButton, Skeleton } from "../ui";
import { profileMediaUrl } from "./media-cdn";
import { PRESENCE_DOT_CLASS, ProfileAvatar } from "./profile-avatar";
import type { Server } from "./types";
import type { DesktopDownload } from "./desktop-version";

export type ServerRailPerson = { userId: string; displayName: string; avatarUrl?: string | null; accentColor?: string };
export type ServerRailCounts = { memberCount: number; onlineCount: number };
export type ServerRailItem = { server: Server; pending: number; preview: string; inVoice: ServerRailPerson[]; sharingScreen: ServerRailPerson[] };

function serverInitials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map((word) => word[0] ?? "").join("").toUpperCase() || "?"; }
function countBadge(count: number) { return count > 0 ? <Badge tone="danger">{count > 99 ? "99+" : count}</Badge> : undefined; }
const numberFormat = new Intl.NumberFormat("pt-BR");

/* Até 3 rostos sobrepostos e "+N" — quem está na voz/tela daquele servidor, no cartão de hover. */
function PeopleStack({ people }: { people: ServerRailPerson[] }) {
  const visible = people.slice(0, 3);
  const rest = people.length - visible.length;
  return <span className="flex items-center">
    {visible.map((person, index) => <span key={person.userId} className={`rounded-full ring-2 ring-white dark:ring-stone-900 ${index ? "-ml-2" : ""}`}><ProfileAvatar name={person.displayName} url={person.avatarUrl} accent={person.accentColor} size="xs" className="!h-7 !w-7" /></span>)}
    {rest > 0 && <span className="-ml-2 grid h-7 min-w-7 place-items-center rounded-full bg-stone-100 px-1.5 text-[11px] font-semibold tabular-nums text-stone-600 ring-2 ring-white dark:bg-stone-800 dark:text-stone-300 dark:ring-stone-900">+{rest}</span>}
  </span>;
}

function Stat({ dotClass, value, label }: { dotClass: string; value: number | undefined; label: string }) {
  return <span className="inline-flex min-h-4 items-center text-[13px]/[1.2] whitespace-nowrap text-stone-500 dark:text-stone-400">
    <i className={`mr-1.5 h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
    {value === undefined ? <Skeleton className="mr-1 h-[11px] w-9 !rounded-sm" /> : <b className="mr-1 font-normal tabular-nums">{numberFormat.format(value)}</b>}
    {label}
  </span>;
}

/* Cartão de hover do servidor: nome, online/membros (buscado no hover, ver onPreview) e quem está em voz ou
   mostrando a tela agora — o mesmo papel do cartão do Fluxer, com implementação e visual do Dispeak. */
function ServerCard({ item, counts }: { item: ServerRailItem; counts?: ServerRailCounts }) {
  const hasUnread = item.pending > 0 && item.preview && item.preview !== "Tudo lido";
  return <div className="flex flex-col items-start gap-1.5 py-0.5">
    <b className="text-base/[1.4] font-semibold break-words text-stone-900 dark:text-stone-50">{item.server.name}</b>
    {hasUnread && <span className="line-clamp-2 text-sm text-stone-600 dark:text-stone-300">{item.preview}</span>}
    <span className="mt-0.5 flex w-full flex-wrap items-center gap-x-2.5 gap-y-1" aria-busy={!counts}>
      <Stat dotClass={PRESENCE_DOT_CLASS.online} value={counts?.onlineCount} label="online" />
      <Stat dotClass="bg-stone-400 dark:bg-stone-500" value={counts?.memberCount} label={counts?.memberCount === 1 ? "membro" : "membros"} />
    </span>
    {item.inVoice.length > 0 && <span className="flex min-h-[30px] items-center gap-1.5" aria-label={`${item.inVoice.length} em voz`}><RiVolumeUpFill className="h-5 w-5 shrink-0 text-stone-500 dark:text-stone-400" /><PeopleStack people={item.inVoice} /></span>}
    {item.sharingScreen.length > 0 && <span className="flex min-h-[30px] items-center gap-1.5" aria-label={`${item.sharingScreen.length} mostrando a tela`}><RiTvFill className="h-5 w-5 shrink-0 text-stone-500 dark:text-stone-400" /><PeopleStack people={item.sharingScreen} /></span>}
  </div>;
}

/* Barra vertical de servidores (decisão de 2026-10-26 em design-system.md): substitui o antigo
   trocador suspenso. Só apresenta — a troca, a criação e os contadores continuam em workspace-client.tsx.
   bottomInset reserva a faixa coberta pelo painel do usuário flutuante: a rolagem dos ícones termina onde ela começa.
   O rodapé só existe com conteúdo (controles de voz da sidebar recolhida, só no desktop) — sem ele, nenhuma linha solta.
   `download` (instalador do Windows ou pacote do Linux, conforme o sistema, do manifesto do backend): último botão,
   depois de "Criar servidor"; ausente no próprio app desktop, no Mac e no celular. */
export function ServerRail({ items, counts = {}, onPreview, activeServerId, homeActive, homeBadge, onHome, onSelect, onCreate, footer, bottomInset = 0, download = null }: { items: ServerRailItem[]; counts?: Record<string, ServerRailCounts>; onPreview?: (serverId: string) => void; activeServerId: string; homeActive: boolean; homeBadge: number; onHome: () => void; onSelect: (server: Server) => void; onCreate: () => void; footer?: ReactNode; bottomInset?: number; download?: DesktopDownload | null }) {
  return <nav className="server-rail flex h-full w-[72px] shrink-0 flex-col bg-stone-200 dark:bg-stone-950" aria-label="Servidores" style={{ paddingBottom: bottomInset }}>
    <div className="thin-scroll flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto overflow-x-hidden py-3">
      <RailButton label="Amigos e conversas" tone="image" active={homeActive} badge={countBadge(homeBadge)} onClick={onHome}><BrandMark className="h-8 w-8" /></RailButton>
      <span className="h-px w-8 shrink-0 rounded-[1px] bg-stone-300 dark:bg-stone-800" aria-hidden="true" />
      {items.map((item) => {
        const active = item.server.id === activeServerId;
        const label = item.preview && item.preview !== "Tudo lido" ? `${item.server.name} · ${item.preview}` : item.server.name;
        return <RailButton key={item.server.id} label={label} tone={item.server.iconUrl ? "image" : "neutral"} active={active} unread={item.pending > 0} badge={countBadge(item.pending)} card={<ServerCard item={item} counts={counts[item.server.id]} />} onPreview={() => onPreview?.(item.server.id)} onClick={() => onSelect(item.server)}>{item.server.iconUrl ? <img src={profileMediaUrl(item.server.iconUrl)} alt="" className="h-full w-full object-cover" /> : <span aria-hidden="true">{serverInitials(item.server.name)}</span>}</RailButton>;
      })}
      <RailButton label="Criar servidor" tone="brand" onClick={onCreate}><RiAddFill className="h-5 w-5" /></RailButton>
      {download && <RailButton label={download.label} tone="brand" className="server-rail-download" onClick={() => window.open(download.url, "_blank", "noopener")}><RiDownloadFill className="h-5 w-5" /></RailButton>}
    </div>
    {footer && <div className="server-rail-footer hidden shrink-0 flex-col items-center gap-1.5 border-t border-stone-300/70 py-2.5 md:flex dark:border-stone-800">{footer}</div>}
  </nav>;
}

"use client";

import { useRef, useState } from "react";
import type { ComponentType, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { RiArrowLeftSFill, RiCloseFill, RiMicFill, RiPaletteFill, RiPencilFill, RiSearchFill, RiShieldUserFill } from "@remixicon/react";
import { dismissOnBackdrop, useFocusTrap } from "../overlay-utils";
import { IconButton } from "../ui";
import { PresenceRing, ProfileAvatar } from "./profile-avatar";
import type { User } from "./types";

export type SettingsSection = "account" | "voice" | "appearance";
/** Item do menu lateral: `action` transforma o item num gatilho (ex.: excluir servidor) em vez de uma seção; `danger` pinta de vermelho. */
export type SettingsShellItem<T extends string> = { id: T; label: string; icon: ComponentType<{ className?: string }>; keywords: string; danger?: boolean; action?(): void };
export type SettingsShellGroup<T extends string> = { label?: string; items: SettingsShellItem<T>[] };

export const SETTINGS_GROUPS: SettingsShellGroup<SettingsSection>[] = [
  { label: "Configurações de usuário", items: [
    { id: "account", label: "Conta e segurança", icon: RiShieldUserFill, keywords: "conta email usuário sessão sair dispositivos segurança" },
  ] },
  { label: "Experiência", items: [
    { id: "voice", label: "Voz e vídeo", icon: RiMicFill, keywords: "microfone volume ruído supressão eco ganho chamada mudo áudio" },
    { id: "appearance", label: "Aparência", icon: RiPaletteFill, keywords: "tema claro escuro cores" },
  ] },
];
export const SETTINGS_LABELS = Object.fromEntries(SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => [item.id, item.label]))) as Record<SettingsSection, string>;

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
/* item do menu: ~36 de altura, raio 8, ícone 20, texto 16/20 */
const settingsItemClass = (active: boolean, danger = false) => `flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-base/5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500 ${danger ? "text-red-600 hover:bg-red-600/10 dark:text-red-400 dark:hover:bg-red-500/15" : active ? "bg-stone-300/60 font-medium text-stone-900 dark:bg-white/10 dark:text-white" : "text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-white/5 dark:hover:text-stone-100"}`;

/** Rótulo de campo das seções de configuração: 16/20 peso 500. */
export const SETTINGS_FIELD_LABEL = "text-base/5 font-medium text-stone-800 dark:text-stone-100";
export const SETTINGS_HINT = "text-sm/[18px] text-stone-500 dark:text-stone-400";

/* Casca das camadas de configuração (2026-10-26, medida na referência a 1440x900): cartão de 1360x820 a 40 de cada borda,
   raio 12, borda 1; barra lateral de 253 (padding 16 0 0 12) com cabeçalho próprio, busca de 38 e grupos;
   conteúdo com título 16/20 a 24 do topo e corpo de até 700 centralizado. Tela cheia no mobile: a barra
   lateral vira uma lista à parte, alcançada pelo voltar ao lado do título. Serve às configurações pessoais e
   às do servidor; `footer` flutua no fim da coluna de conteúdo (barra de alterações não salvas). */
export function SettingsShell<T extends string>({ open, suspended = false, ariaLabel, sidebarHeader, groups: allGroups, section, onSectionChange, title, footer, onClose, children }: { open: boolean; suspended?: boolean; ariaLabel: string; sidebarHeader: ReactNode; groups: SettingsShellGroup<T>[]; section: T; onSectionChange(section: T): void; title: string; footer?: ReactNode; onClose(): void; children: ReactNode }) {
  const layerRef = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const [mobilePane, setMobilePane] = useState<"menu" | "content">("content");
  useFocusTrap(layerRef, open, suspended, onClose);
  if (!open) return null;
  const needle = fold(query);
  const groups = allGroups.map((group) => ({ ...group, items: group.items.filter((item) => !needle || fold(`${item.label} ${item.keywords}`).includes(needle)) })).filter((group) => group.items.length);
  function select(item: SettingsShellItem<T>) { if (item.action) { item.action(); return; } onSectionChange(item.id); setMobilePane("content"); }
  return (
    <div className="fixed inset-0 z-[1000] bg-stone-950/55 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label={ariaLabel} onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => dismissOnBackdrop(event, onClose)}>
      <section ref={layerRef} tabIndex={-1} className="settings-layer absolute inset-0 flex overflow-hidden bg-white text-stone-900 outline-none sm:inset-10 sm:m-auto sm:max-h-[820px] sm:max-w-[1360px] sm:rounded-[12px] sm:border sm:border-stone-200 sm:shadow-2xl dark:bg-stone-800 dark:text-stone-100 sm:dark:border-stone-700">
        <aside className={`settings-sidebar w-full shrink-0 flex-col bg-stone-100 pl-3 pt-4 sm:flex sm:w-[253px] dark:bg-stone-900 ${mobilePane === "menu" ? "flex" : "hidden"}`} aria-label="Menu das configurações">
          {sidebarHeader}
          <div className="relative mr-3 mt-4 h-[38px] shrink-0">
            <RiSearchFill className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden="true" />
            <input type="search" className="h-full w-full rounded-lg border border-stone-200 bg-white pl-9 pr-3 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:border-brand-500 focus-visible:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-500" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar" aria-label="Buscar nas configurações" />
          </div>
          <nav className="thin-scroll mt-2 min-h-0 flex-1 overflow-y-auto pb-4 pr-3" aria-label="Seções das configurações">
            {groups.length === 0 && <p className="px-2.5 pt-4 text-sm text-stone-500 dark:text-stone-400">Nada encontrado para “{query.trim()}”.</p>}
            {groups.map((group, index) => <section key={group.label ?? `grupo-${index}`} className={index ? "mt-2 border-t border-stone-200 pt-2 dark:border-stone-800" : ""}>
              {group.label && <h2 className="truncate px-2.5 pb-1.5 pt-2 text-sm/[18px] font-medium text-stone-500 dark:text-stone-400">{group.label}</h2>}
              <ul className="grid gap-0.5">{group.items.map((item) => { const Icon = item.icon; const active = !item.action && section === item.id; return <li key={item.id}><button type="button" className={settingsItemClass(active, item.danger)} aria-current={active ? "page" : undefined} onClick={() => select(item)}><Icon className="h-5 w-5 shrink-0" /><span className="truncate">{item.label}</span></button></li>; })}</ul>
            </section>)}
          </nav>
        </aside>
        <div className={`settings-content relative min-w-0 flex-1 flex-col sm:flex ${mobilePane === "content" ? "flex" : "hidden"}`}>
          <header className="flex shrink-0 items-center gap-2 pl-4 pr-16 pt-6">
            <IconButton size="sm" className="-ml-2 sm:hidden" onClick={() => setMobilePane("menu")} aria-label="Voltar ao menu das configurações"><RiArrowLeftSFill className="h-5 w-5" /></IconButton>
            <h1 className="truncate text-base/5 font-medium">{title}</h1>
          </header>
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-6">
            <div className="mx-auto grid w-full max-w-[700px] gap-8">{children}</div>
          </div>
          {footer}
        </div>
        <IconButton size="sm" className="absolute right-4 top-4 z-10" onClick={onClose} aria-label="Fechar configurações" title="Fechar"><RiCloseFill className="h-5 w-5" /></IconButton>
      </section>
    </div>
  );
}

/* Configurações pessoais: a casca com o cabeçalho do usuário ("Editar perfil" abre o editor de perfil). */
export function SettingsLayer({ open, user, section, onSectionChange, onEditProfile, onClose, children }: { open: boolean; user: User; section: SettingsSection; onSectionChange(section: SettingsSection): void; onEditProfile(): void; onClose(): void; children: ReactNode }) {
  const header = <header className="flex items-center gap-3 pr-3">
    <PresenceRing status={user.presenceStatus} dotClassName="dark:!ring-stone-900"><ProfileAvatar name={user.displayName} url={user.avatarUrl} accent={user.accentColor} size="lg" /></PresenceRing>
    <span className="grid min-w-0 gap-0.5">
      <b className="truncate text-base/5 font-semibold">{user.displayName}</b>
      <button type="button" className="flex w-fit items-center gap-1 text-sm text-stone-500 hover:text-stone-900 hover:underline dark:text-stone-400 dark:hover:text-stone-100" onClick={onEditProfile}>Editar perfil <RiPencilFill className="h-3.5 w-3.5" aria-hidden="true" /></button>
    </span>
  </header>;
  return <SettingsShell open={open} ariaLabel="Configurações pessoais" sidebarHeader={header} groups={SETTINGS_GROUPS} section={section} onSectionChange={onSectionChange} title={SETTINGS_LABELS[section]} onClose={onClose}>{children}</SettingsShell>;
}

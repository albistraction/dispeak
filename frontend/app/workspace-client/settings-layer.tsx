"use client";

import { useId, useRef, useState } from "react";
import type { ComponentType, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { RiArrowLeftSFill, RiChat3Fill, RiCloseFill, RiCodeSSlashFill, RiEyeOffFill, RiKeyboardBoxFill, RiLogoutBoxRFill, RiMicFill, RiNotification3Fill, RiOpenArmFill, RiPaletteFill, RiPencilFill, RiSearchFill, RiShieldUserFill } from "@remixicon/react";
import { dismissOnBackdrop, useFocusTrap } from "../overlay-utils";
import { IconButton } from "../ui";
import { PresenceRing, ProfileAvatar } from "./profile-avatar";
import type { User } from "./types";

export type SettingsSection = "account" | "privacy" | "appearance" | "accessibility" | "chat" | "notifications" | "voice" | "keybinds" | "advanced";
/** Item do menu lateral: `action` transforma o item num gatilho (ex.: excluir servidor, sair) em vez de uma seção; `danger` pinta de vermelho. */
export type SettingsShellItem<T extends string> = { id: T; label: string; icon: ComponentType<{ className?: string }>; keywords: string; danger?: boolean; action?(): void };
export type SettingsShellGroup<T extends string> = { label?: string; items: SettingsShellItem<T>[] };

/* As palavras-chave são os nomes das opções de cada seção: a busca da barra lateral acha a seção pela opção. */
export const SETTINGS_GROUPS: SettingsShellGroup<SettingsSection>[] = [
  { label: "Configurações de usuário", items: [
    { id: "account", label: "Conta e segurança", icon: RiShieldUserFill, keywords: "conta email e-mail usuário nome membro desde sessão sair dispositivos segurança perfil" },
    { id: "privacy", label: "Privacidade", icon: RiEyeOffFill, keywords: "privacidade digitação digitando indicador notificação conteúdo prévia dados locais" },
  ] },
  { label: "Configurações do aplicativo", items: [
    { id: "appearance", label: "Aparência", icon: RiPaletteFill, keywords: "tema claro escuro sistema cores fonte tamanho texto compacto confortável espaçamento mensagens hora relógio 24 12" },
    { id: "accessibility", label: "Acessibilidade", icon: RiOpenArmFill, keywords: "acessibilidade movimento animação reduzir gif figurinha sticker sublinhar links" },
    { id: "chat", label: "Mensagens e mídia", icon: RiChat3Fill, keywords: "chat texto imagens mídia anexos convite prévia embed reações emoticons emoji digitação" },
    { id: "notifications", label: "Notificações", icon: RiNotification3Fill, keywords: "notificações sistema navegador área de trabalho sons volume menção chamada toque efeitos" },
    { id: "voice", label: "Voz e vídeo", icon: RiMicFill, keywords: "microfone saída volume ruído supressão eco ganho chamada mudo áudio sensibilidade grade webcam" },
    { id: "keybinds", label: "Atalhos de teclado", icon: RiKeyboardBoxFill, keywords: "atalhos teclado tecla ctrl alt esc mutar ensurdecer" },
    { id: "advanced", label: "Avançado", icon: RiCodeSSlashFill, keywords: "avançado desenvolvedor copiar id identificador redefinir depuração" },
  ] },
];
export const SETTINGS_LABELS = Object.fromEntries(SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => [item.id, item.label]))) as Record<SettingsSection, string>;

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
/* item do menu: mínimo de 34, raio 8, ícone 20 atenuado, texto 13/18 peso 500; o escolhido ganha fundo e texto forte */
const settingsItemClass = (active: boolean, danger = false) => `group/item flex min-h-[34px] w-full items-center gap-2 rounded-lg border border-transparent px-2.5 py-[5px] text-left text-[13px]/[18px] font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500 ${danger ? "text-danger-600 hover:bg-danger-600/10 dark:text-danger-400 dark:hover:bg-danger-500/15" : active ? "bg-stone-200/80 text-stone-900 dark:bg-white/10 dark:text-white" : "text-stone-600 hover:bg-stone-200/50 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-white/5 dark:hover:text-stone-100"}`;
const settingsIconClass = (active: boolean, danger = false) => `h-5 w-5 shrink-0 ${danger ? "" : active ? "text-stone-700 dark:text-stone-100" : "text-stone-400 group-hover/item:text-stone-600 dark:text-stone-500 dark:group-hover/item:text-stone-300"}`;

/** Rótulo de campo das seções de configuração: 15/20 peso 500. */
export const SETTINGS_FIELD_LABEL = "text-[15px]/5 font-medium text-stone-800 dark:text-stone-100";
export const SETTINGS_HINT = "text-sm/[18px] text-stone-500 dark:text-stone-400";

/* Casca das camadas de configuração (refeita em 2026-11-10 na estrutura da referência): quase tela cheia — cartão de até
   1400 de largura e 960 de altura com respiro que cresce com a tela (16/24 no sm, 24/64 no lg), raio 12, borda 1;
   barra lateral de 252–300 (24% da largura) com cabeçalho próprio, busca de 36 e grupos com título 11/16 em caixa alta;
   conteúdo com cabeçalho fixo de 60 (título 18/24 peso 600, divisor embaixo, fechar 34 com a dica "Esc") e corpo
   centralizado de até 800 (880 a partir de lg) com respiro lateral de 16/32/48. Entra crescendo de 98% em 140 ms
   (nada com movimento reduzido). Tela cheia abaixo de sm: a barra lateral vira a lista inicial (`mobileStartsOnMenu`)
   e o voltar ao lado do título leva de volta a ela. Serve às configurações pessoais e às do servidor; `footer`
   flutua no fim da coluna de conteúdo (barra de alterações não salvas). */
export function SettingsShell<T extends string>({ open, suspended = false, ariaLabel, sidebarHeader, groups: allGroups, section, onSectionChange, title, footer, mobileStartsOnMenu = false, onClose, children }: { open: boolean; suspended?: boolean; ariaLabel: string; sidebarHeader: ReactNode; groups: SettingsShellGroup<T>[]; section: T; onSectionChange(section: T): void; title: string; footer?: ReactNode; mobileStartsOnMenu?: boolean; onClose(): void; children: ReactNode }) {
  const layerRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [mobilePane, setMobilePane] = useState<"menu" | "content">(mobileStartsOnMenu ? "menu" : "content");
  const [wasOpen, setWasOpen] = useState(open);
  /* cada abertura recomeça: busca limpa e, no celular, a lista ou a seção pedida */
  if (open !== wasOpen) { setWasOpen(open); if (open) { setQuery(""); setMobilePane(mobileStartsOnMenu ? "menu" : "content"); } }
  useFocusTrap(layerRef, open, suspended, onClose);
  if (!open) return null;
  const needle = fold(query);
  const groups = allGroups.map((group) => ({ ...group, items: group.items.filter((item) => !needle || fold(`${item.label} ${item.keywords}`).includes(needle)) })).filter((group) => group.items.length);
  function select(item: SettingsShellItem<T>) { if (item.action) { item.action(); return; } onSectionChange(item.id); setMobilePane("content"); }
  return (
    <div className="settings-overlay fixed inset-0 z-[1000] flex items-center justify-center sm:px-6 sm:py-4 lg:px-16 lg:py-6" role="dialog" aria-modal="true" aria-label={ariaLabel} onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => dismissOnBackdrop(event, onClose)}>
      <div className="animate-settings-backdrop-in pointer-events-none absolute inset-0 bg-stone-950/70 backdrop-blur-[2px]" aria-hidden="true" />
      <section ref={layerRef} tabIndex={-1} className="settings-layer animate-settings-layer-in relative flex h-full w-full overflow-hidden bg-white text-stone-900 outline-none sm:h-[min(960px,100%)] sm:max-w-[1400px] sm:rounded-2xl sm:border sm:border-stone-200 sm:shadow-2xl dark:bg-stone-800 dark:text-stone-100 sm:dark:border-stone-700">
        <aside className={`settings-sidebar w-full shrink-0 flex-col border-stone-200 bg-stone-100 px-3 pt-4 sm:flex sm:w-[clamp(252px,24vw,300px)] sm:border-r dark:border-stone-700 dark:bg-stone-900 ${mobilePane === "menu" ? "flex" : "hidden"}`} aria-label="Menu das configurações">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">{sidebarHeader}</div>
            <IconButton size="sm" className="sm:hidden" onClick={onClose} aria-label="Fechar configurações"><RiCloseFill className="h-5 w-5" /></IconButton>
          </div>
          <div className="relative mt-3 mb-2.5 h-9 shrink-0">
            <RiSearchFill className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400 dark:text-stone-500" aria-hidden="true" />
            <input type="search" className="h-full w-full rounded-lg border border-stone-200 bg-white pl-8 pr-3 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:border-brand-500 focus-visible:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-500" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar configurações" aria-label="Buscar nas configurações" />
          </div>
          <nav className="thin-scroll -mr-2 min-h-0 flex-1 overflow-y-auto pb-4 pr-2" aria-label="Seções das configurações">
            {groups.length === 0 && <p className="px-2 py-4 text-center text-sm text-stone-500 dark:text-stone-400">Nada encontrado para “{query.trim()}”.</p>}
            {groups.map((group, index) => <section key={group.label ?? `grupo-${index}`} className={`mb-2 grid gap-[3px] ${group.label ? "" : "border-t border-stone-200 pt-2 dark:border-stone-700/70"}`}>
              {group.label && <h2 className="truncate px-2.5 pb-[3px] pt-1 text-xs/4 font-semibold text-stone-500 dark:text-stone-400">{group.label}</h2>}
              <ul className="grid gap-[3px]">{group.items.map((item) => { const Icon = item.icon; const active = !item.action && section === item.id; return <li key={item.id}><button type="button" className={settingsItemClass(active, item.danger)} aria-current={active ? "page" : undefined} onClick={() => select(item)}><Icon className={settingsIconClass(active, item.danger)} /><span className="min-w-0 flex-1 truncate">{item.label}</span></button></li>; })}</ul>
            </section>)}
          </nav>
        </aside>
        <div className={`settings-content relative min-w-0 flex-1 flex-col sm:flex ${mobilePane === "content" ? "flex" : "hidden"}`}>
          <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-stone-200 px-4 dark:border-stone-700">
            <IconButton size="sm" className="-ml-1 sm:hidden" onClick={() => setMobilePane("menu")} aria-label="Voltar ao menu das configurações"><RiArrowLeftSFill className="h-5 w-5" /></IconButton>
            <h1 id={titleId} className="min-w-0 flex-1 truncate text-lg/6 font-semibold">{title}</h1>
            <span className="flex shrink-0 items-center gap-2">
              <kbd className="hidden rounded border border-stone-200 px-1.5 font-sans text-xs/4 font-semibold text-stone-500 md:inline-block dark:border-stone-700 dark:text-stone-400" aria-hidden="true">Esc</kbd>
              <button type="button" className="grid h-[34px] w-[34px] place-items-center rounded-lg border border-transparent text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-100" onClick={onClose} aria-label="Fechar configurações" data-tooltip="Fechar (Esc)"><RiCloseFill className="h-5 w-5" /></button>
            </span>
          </header>
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto" aria-labelledby={titleId} role="region">
            <div className="mx-auto grid w-full max-w-[800px] gap-0 px-4 pb-8 pt-5 md:px-8 lg:max-w-[880px] lg:px-12">{children}</div>
          </div>
          {footer}
        </div>
      </section>
    </div>
  );
}

/* Seções e linhas do conteúdo: blocos separados por divisor (24 acima e abaixo; o primeiro sem divisor), título 18
   peso 600 com descrição 14 atenuada, e as linhas de opção (rótulo 15 peso 500 + ajuda 14) com o controle à direita. */
export function SettingsBlock({ title, description, actions, children }: { title?: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <section className="settings-section grid gap-4 border-t border-stone-200 py-6 first:border-t-0 first:pt-0 dark:border-stone-700">
    {(title || description) && <header className="flex flex-wrap items-start gap-x-6 gap-y-2">
      <div className="grid min-w-0 flex-[1_1_20rem] gap-1">
        {title && <h2 className="text-lg/[1.3] font-semibold text-stone-900 dark:text-stone-50">{title}</h2>}
        {description && <p className="text-sm/[1.35] text-stone-500 dark:text-stone-400">{description}</p>}
      </div>
      {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
    </header>}
    <div className="grid gap-5">{children}</div>
  </section>;
}

/** Interruptor de 40x24 (o mesmo dos cargos e da sensibilidade automática). */
export function SettingsSwitch({ checked, disabled, labelledBy, onChange }: { checked: boolean; disabled?: boolean; labelledBy: string; onChange(next: boolean): void }) {
  return <button type="button" role="switch" aria-checked={checked} aria-labelledby={labelledBy} disabled={disabled} className={`relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-600"}`} onClick={() => onChange(!checked)}><i className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm left-0.5 transition-transform duration-160 ease-in-out ${checked ? "translate-x-4" : ""}`} aria-hidden="true" /></button>;
}

export function SettingsSwitchRow({ id, label, hint, checked, disabled, onChange }: { id: string; label: string; hint?: ReactNode; checked: boolean; disabled?: boolean; onChange(next: boolean): void }) {
  return <div className="flex items-center justify-between gap-4">
    <span className="grid min-w-0 gap-1"><span id={`${id}-label`} className={SETTINGS_FIELD_LABEL}>{label}</span>{hint && <small className={SETTINGS_HINT}>{hint}</small>}</span>
    <SettingsSwitch checked={checked} disabled={disabled} labelledBy={`${id}-label`} onChange={onChange} />
  </div>;
}

/** Escolha entre poucas opções em chips (32, raio 8; escolhido em brand-500 com texto branco), como o modo de processamento. */
export function SettingsChoice<T extends string | number>({ label, hint, value, options, onChange }: { label: string; hint?: ReactNode; value: T; options: { value: T; label: string }[]; onChange(next: T): void }) {
  return <div className="grid gap-2">
    <span className={SETTINGS_FIELD_LABEL}>{label}</span>
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label={label}>
      {options.map((option) => <button type="button" role="radio" aria-checked={value === option.value} key={String(option.value)} className={`h-8 truncate rounded-lg px-2.5 text-sm font-medium ${value === option.value ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-300 dark:hover:bg-white/10"}`} onClick={() => onChange(option.value)}>{option.label}</button>)}
    </div>
    {hint && <p className={SETTINGS_HINT}>{hint}</p>}
  </div>;
}

/** Controle deslizante sobre uma escala fixa de valores, com as marcas embaixo e o valor escolhido em destaque. */
export function SettingsStepSlider<T extends number>({ label, hint, value, steps, format, onChange }: { label: string; hint?: ReactNode; value: T; steps: readonly T[]; format(value: T): string; onChange(next: T): void }) {
  const index = Math.max(0, steps.indexOf(value));
  return <div className="grid gap-2">
    <span className="flex items-baseline justify-between gap-3"><span className={SETTINGS_FIELD_LABEL}>{label}</span><b className="text-sm font-semibold tabular-nums text-stone-700 dark:text-stone-200">{format(value)}</b></span>
    <input className="range-slider text-brand-500" type="range" min={0} max={steps.length - 1} step={1} value={index} onChange={(event) => onChange(steps[Number(event.target.value)])} aria-label={label} aria-valuetext={format(value)} />
    <span className="flex justify-between text-xs tabular-nums text-stone-400 dark:text-stone-500" aria-hidden="true">{steps.map((step) => <span key={step} className={step === value ? "font-semibold text-stone-700 dark:text-stone-200" : ""}>{format(step)}</span>)}</span>
    {hint && <p className={SETTINGS_HINT}>{hint}</p>}
  </div>;
}

/** Tecla desenhada (atalhos): 22 de altura, raio 4, borda e fundo neutros nos dois temas. */
export function Keycap({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded border border-b-2 border-stone-300 bg-stone-50 px-1.5 font-sans text-xs font-semibold text-stone-700 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-200">{children}</kbd>;
}

/* Configurações pessoais: a casca com o cabeçalho do usuário ("Editar perfil" abre o editor de perfil) e, no fim do
   menu, "Sair" em vermelho depois de um divisor. */
export function SettingsLayer({ open, user, section, mobileStartsOnMenu = false, onSectionChange, onEditProfile, onLogout, onClose, children }: { open: boolean; user: User; section: SettingsSection; mobileStartsOnMenu?: boolean; onSectionChange(section: SettingsSection): void; onEditProfile(): void; onLogout(): void; onClose(): void; children: ReactNode }) {
  const header = <header className="flex min-h-11 items-center gap-2.5 rounded-lg px-1 py-1.5">
    <PresenceRing status={user.presenceStatus} dotClassName="dark:!ring-stone-900"><ProfileAvatar name={user.displayName} url={user.avatarUrl} accent={user.accentColor} size="md" /></PresenceRing>
    <span className="grid min-w-0 gap-0.5">
      <b className="truncate text-[15px]/5 font-semibold">{user.displayName}</b>
      <button type="button" className="flex w-fit items-center gap-1 text-xs/4 font-medium text-stone-500 hover:text-stone-900 hover:underline dark:text-stone-400 dark:hover:text-stone-100" onClick={onEditProfile}>Editar perfil <RiPencilFill className="h-3 w-3" aria-hidden="true" /></button>
    </span>
  </header>;
  const groups: SettingsShellGroup<SettingsSection>[] = [...SETTINGS_GROUPS, { items: [{ id: "account", label: "Sair", icon: RiLogoutBoxRFill, keywords: "sair desconectar logout encerrar sessão", danger: true, action: onLogout }] }];
  return <SettingsShell open={open} ariaLabel="Configurações pessoais" sidebarHeader={header} groups={groups} section={section} onSectionChange={onSectionChange} title={SETTINGS_LABELS[section]} mobileStartsOnMenu={mobileStartsOnMenu} onClose={onClose}>{children}</SettingsShell>;
}

"use client";

import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { RiAddLine, RiChat1Fill, RiCloseFill, RiDeleteBinFill, RiMoreFill, RiSidebarFoldFill, RiSidebarUnfoldFill } from "@remixicon/react";
import { dismissOnBackdrop, useFocusTrap } from "../overlay-utils";
import { Button, FormError, IconButton, TextArea, TextInput } from "../ui";
import { profileMediaUrl } from "./media-cdn";
import { PresenceRing, ProfileAvatar } from "./profile-avatar";
import { PRESENCE_LABELS, ProfileCard } from "./profile-card";
import type { User } from "./types";

export type ProfileDraft = { displayName: string; bio: string; avatarUrl: string; bannerUrl: string; accentColor: string };
export type ProfileAssetKind = "avatar" | "banner";

export const profileDraftFrom = (user: User): ProfileDraft => ({ displayName: user.displayName, bio: user.bio ?? "", avatarUrl: user.avatarUrl ?? "", bannerUrl: user.bannerUrl ?? "", accentColor: user.accentColor ?? "#68806e" });
export const profileDraftDirty = (draft: ProfileDraft, user: User) => { const saved = profileDraftFrom(user); return (Object.keys(saved) as (keyof ProfileDraft)[]).some((key) => draft[key] !== saved[key]); };

const ASSET_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/avif";
const SECTION_TITLE = "text-sm/[18px] font-medium text-stone-700 dark:text-stone-200";
/* blocos de avatar/banner: 100x100, raio 8, lado a lado com gap 8 (208 cabem nos 210 úteis da coluna de 242 com padding 16) */
const ASSET_BLOCK = "relative grid h-[100px] w-[100px] cursor-pointer place-items-center overflow-hidden rounded-lg border border-dashed border-stone-300 bg-stone-50 text-stone-500 transition-colors hover:border-brand-500 hover:text-brand-600 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-400 dark:hover:border-brand-400 dark:hover:text-brand-300";

/** Barra flutuante de alterações não salvas (raio 8, sombra, padding 10 16). Quem usa passa `key={shakeKey}`: cada tentativa de fechar remonta a barra com o tremor e o tom de alerta. `contained` prende a barra ao contêiner relativo em qualquer largura (coluna de conteúdo da casca de configurações). */
export function UnsavedChangesBar({ shakeKey, saving, disabled, contained = false, onReset, onSave }: { shakeKey: number; saving: boolean; disabled?: boolean; contained?: boolean; onReset(): void; onSave(): void }) {
  const [alerting, setAlerting] = useState(true);
  const alert = shakeKey > 0 && alerting;
  return <div className={`unsaved-changes-bar ${contained ? "absolute" : "fixed lg:absolute"} inset-x-4 bottom-4 z-20 mx-auto flex max-w-[700px] flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 shadow-2xl ${shakeKey > 0 ? "animate-unsaved-shake" : ""} ${alert ? "border-danger-600 bg-danger-600 text-white" : "border-stone-200 bg-white text-stone-800 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"}`} role="status" aria-live="polite" onAnimationEnd={() => setAlerting(false)}>
    <p className="min-w-0 flex-1 text-sm/5 font-medium">Cuidado — você tem alterações não salvas!</p>
    <button type="button" className={`h-8 rounded-lg px-3 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-45 ${alert ? "text-white" : "text-stone-600 dark:text-stone-300"}`} onClick={onReset} disabled={saving}>Redefinir</button>
    <Button size="sm" variant="primary" onClick={onSave} disabled={saving || disabled}>{saving ? "Salvando…" : "Salvar alterações"}</Button>
  </div>;
}

/* Editor de perfil (camada própria de 1202x800, raio 16): controles à esquerda (242), prévia ao vivo no centro
   (padding 48 32 0 48, cartão de 400 — o mesmo ProfileCard do popover) e, se couber, como o perfil aparece nas listas.
   Fundo da área central/direita no tom do painel da janela (stone-50 / stone-800, um acima da coluna de controles no escuro);
   o cartão se destaca por anel e sombra, não por um fundo quase preto ao redor. */
export function ProfileEditor({ open, suspended = false, user, draft, dirty, saving, uploading, error, onDraftChange, onPickAsset, onRemoveAsset, onSave, onReset, onClose }: { open: boolean; suspended?: boolean; user: User; draft: ProfileDraft; dirty: boolean; saving: boolean; uploading: ProfileAssetKind | null; error: string; onDraftChange(patch: Partial<ProfileDraft>): void; onPickAsset(file: File, kind: ProfileAssetKind): void; onRemoveAsset(kind: ProfileAssetKind): void; onSave(): void; onReset(): void; onClose(): void }) {
  const layerRef = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  /* fechar com rascunho pendente não descarta nada: chama a atenção para a barra */
  function requestClose() { if (dirty || saving) setShakeKey((current) => current + 1); else onClose(); }
  useFocusTrap(layerRef, open, suspended, requestClose);
  if (!dirty && shakeKey !== 0) setShakeKey(0); /* salvou ou redefiniu: a próxima barra nasce calma */
  if (!open) return null;
  const preview = { ...user, displayName: draft.displayName, bio: draft.bio, avatarUrl: draft.avatarUrl, bannerUrl: draft.bannerUrl, accentColor: draft.accentColor };
  const assetBlock = (kind: ProfileAssetKind, label: string) => {
    const url = kind === "avatar" ? draft.avatarUrl : draft.bannerUrl;
    return <section className="grid gap-2">
      <h3 className={SECTION_TITLE}>{label}</h3>
      <div className="relative">
        <label className={ASSET_BLOCK} data-tooltip={uploading === kind ? "Enviando…" : url ? `Trocar ${label.toLowerCase()}` : `Enviar ${label.toLowerCase()}`}>
          {url ? <span className={`bg-cover bg-center ${kind === "avatar" ? "h-[84px] w-[84px] rounded-full" : "h-full w-full"}`} style={{ backgroundImage: `url(${profileMediaUrl(url)})` }} aria-hidden="true" /> : <RiAddLine className="h-8 w-8" aria-hidden="true" />}
          {uploading === kind && <span className="absolute inset-0 grid place-items-center bg-stone-950/55 text-xs font-medium text-white">Enviando…</span>}
          <input className="visually-hidden" type="file" accept={ASSET_ACCEPT} aria-label={url ? `Trocar ${label.toLowerCase()}` : `Enviar ${label.toLowerCase()}`} disabled={Boolean(uploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) onPickAsset(file, kind); event.currentTarget.value = ""; }} />
        </label>
        {url && <button type="button" className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-md bg-stone-950/60 text-white hover:bg-danger-600" onClick={() => onRemoveAsset(kind)} aria-label={`Remover ${label.toLowerCase()}`} data-tooltip={`Remover ${label.toLowerCase()}`}><RiDeleteBinFill className="h-3.5 w-3.5" /></button>}
      </div>
    </section>;
  };
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-stone-950/55 backdrop-blur-[2px] sm:p-6" role="dialog" aria-modal="true" aria-labelledby="profile-editor-title" onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => dismissOnBackdrop(event, requestClose)}>
      <section ref={layerRef} tabIndex={-1} className="profile-editor relative flex h-full w-full flex-col overflow-y-auto bg-stone-50 text-stone-900 outline-none sm:h-[min(800px,100%)] sm:max-w-[1202px] sm:rounded-2xl sm:border sm:border-stone-200 sm:shadow-2xl lg:flex-row lg:overflow-hidden dark:bg-stone-800 dark:text-stone-100 sm:dark:border-stone-700">
        <aside className={`profile-editor-controls thin-scroll flex shrink-0 flex-col border-b border-stone-200 bg-white lg:overflow-y-auto lg:border-b-0 lg:border-r dark:border-stone-700 dark:bg-stone-900 ${collapsed ? "lg:w-14" : "lg:w-[242px]"}`} aria-label="Controles do perfil">
          <header className={`flex h-14 shrink-0 items-center gap-2 pt-4 ${collapsed ? "lg:justify-center lg:px-0" : ""} px-4`}>
            <h2 id="profile-editor-title" className={`min-w-0 flex-1 truncate text-base/5 font-semibold ${collapsed ? "lg:sr-only" : ""}`}>Perfil</h2>
            <IconButton size="sm" className="hidden lg:inline-flex" onClick={() => setCollapsed((current) => !current)} aria-expanded={!collapsed} aria-label={collapsed ? "Mostrar controles do perfil" : "Recolher controles do perfil"} title={collapsed ? "Mostrar controles" : "Recolher controles"}>{collapsed ? <RiSidebarUnfoldFill className="h-5 w-5" /> : <RiSidebarFoldFill className="h-5 w-5" />}</IconButton>
          </header>
          <div className={`grid content-start gap-6 px-4 pb-6 pt-6 lg:pb-24 ${collapsed ? "lg:hidden" : ""}`}>
            <div className="flex gap-2">{assetBlock("avatar", "Avatar")}{assetBlock("banner", "Banner")}</div>
            <section className="grid gap-2">
              <h3 className={SECTION_TITLE}><label htmlFor="profile-accent-color">Cor do perfil</label></h3>
              <div className="relative flex h-10 w-[208px] items-center gap-2.5 rounded-lg border border-stone-300 bg-white px-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500 dark:border-stone-700 dark:bg-stone-950">
                <span className="h-6 w-6 shrink-0 rounded-md border border-black/10 dark:border-white/15" style={{ backgroundColor: draft.accentColor }} aria-hidden="true" />
                <span className="flex-1 font-mono text-sm uppercase text-stone-700 dark:text-stone-200">{draft.accentColor}</span>
                <input id="profile-accent-color" type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={draft.accentColor} onChange={(event) => onDraftChange({ accentColor: event.target.value })} />
              </div>
            </section>
            <section className="grid gap-2">
              <h3 className={SECTION_TITLE}><label htmlFor="profile-display-name">Nome de exibição</label></h3>
              <TextInput id="profile-display-name" value={draft.displayName} minLength={2} maxLength={80} onChange={(event) => onDraftChange({ displayName: event.target.value })} required />
            </section>
            <section className="grid gap-2">
              <h3 className={SECTION_TITLE}><label htmlFor="profile-bio">Sobre você</label></h3>
              <TextArea id="profile-bio" value={draft.bio} maxLength={280} rows={4} onChange={(event) => onDraftChange({ bio: event.target.value })} placeholder="Jogos, filmes e o que seus amigos devem saber…" />
              <small className="text-right text-xs text-stone-400">{draft.bio.length}/280</small>
            </section>
            <FormError>{error}</FormError>
          </div>
        </aside>
        <div className="profile-editor-preview thin-scroll flex min-w-0 flex-1 flex-col items-center px-4 pt-8 lg:overflow-y-auto lg:pb-0 lg:pl-12 lg:pr-8 lg:pt-12 xl:w-[480px] xl:flex-none" aria-label="Prévia ao vivo do perfil">
          <div className="w-full max-w-[400px] flex-1 shrink-0 overflow-hidden rounded-t-2xl bg-white pb-24 shadow-xl ring-1 ring-stone-200 lg:w-[400px] dark:bg-stone-900 dark:shadow-black/40 dark:ring-stone-700">
            <ProfileCard profile={preview} size="preview" editing={{ onDisplayNameChange: (displayName) => onDraftChange({ displayName }), onBioChange: (bio) => onDraftChange({ bio }) }} actions={<><Button size="sm" variant="primary" className="flex-1" disabled title="Prévia — é assim que os outros veem"><RiChat1Fill className="h-4 w-4" /> Mensagem</Button><IconButton size="sm" disabled aria-label="Mais opções (prévia)" title="Prévia — é assim que os outros veem"><RiMoreFill className="h-5 w-5" /></IconButton></>} />
          </div>
        </div>
        <aside className="profile-editor-elsewhere thin-scroll hidden min-w-0 flex-1 flex-col gap-6 border-l border-stone-200 px-8 pb-24 pt-12 xl:flex xl:overflow-y-auto dark:border-stone-700" aria-label="Como o perfil aparece em outros lugares">
          <section className="grid gap-2">
            <h3 className={SECTION_TITLE}>Na lista de membros</h3>
            <div className="rounded-lg bg-stone-100 p-2 dark:bg-stone-900">
              <div className="flex min-h-[42px] items-center gap-2.5 rounded-lg px-2"><PresenceRing status={user.presenceStatus}><ProfileAvatar name={draft.displayName || "Você"} url={draft.avatarUrl} accent={draft.accentColor} size="sm" /></PresenceRing><span className="min-w-0 flex-1"><b className="block truncate text-sm font-medium text-stone-700 dark:text-stone-200">{draft.displayName || "Seu nome"}</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">{PRESENCE_LABELS[user.presenceStatus]}</small></span></div>
            </div>
          </section>
          <section className="grid gap-2">
            <h3 className={SECTION_TITLE}>No card de perfil</h3>
            <div className="w-full max-w-[300px] overflow-hidden rounded-lg bg-white shadow-lg ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700"><ProfileCard profile={preview} /></div>
          </section>
        </aside>
        <IconButton size="sm" className="fixed right-4 top-4 z-30 bg-white/80 sm:right-8 sm:top-8 lg:absolute lg:right-4 lg:top-4 backdrop-blur dark:bg-stone-900/80" onClick={requestClose} aria-label="Fechar editor de perfil" title="Fechar"><RiCloseFill className="h-5 w-5" /></IconButton>
        {dirty && <UnsavedChangesBar key={shakeKey} shakeKey={shakeKey} saving={saving} disabled={draft.displayName.trim().length < 2} onReset={onReset} onSave={onSave} />}
      </section>
    </div>
  );
}

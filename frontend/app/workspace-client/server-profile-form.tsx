"use client";

import { useRef } from "react";
import { Button, TextArea, TextInput } from "../ui";
import { profileMediaUrl } from "./media-cdn";
import { ProfileAvatar } from "./profile-avatar";
import { SETTINGS_FIELD_LABEL, SETTINGS_HINT } from "./settings-layer";

export type ServerDraft = { name: string; description: string; iconUrl: string; bannerUrl: string; accentColor: string };
export type ServerAssetKind = "server-icon" | "server-banner";

export const SERVER_DEFAULT_ACCENT = "#68806e";
export const emptyServerDraft = (): ServerDraft => ({ name: "", description: "", iconUrl: "", bannerUrl: "", accentColor: SERVER_DEFAULT_ACCENT });

const ASSET_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/avif";
const REMOVE_ASSET_CLASS = "h-10 rounded-lg px-2 text-sm font-medium text-stone-600 underline-offset-2 hover:underline disabled:opacity-45 dark:text-stone-300";

/* Campos do perfil do servidor (nome, ícone, banner, cor, descrição): os MESMOS na criação (create-server-dialog.tsx)
   e nas configurações (server-settings-layer.tsx). `idPrefix` separa os ids dos rótulos quando os dois existem na página. */
export function ServerProfileFields({ idPrefix, draft, uploading, autoFocusName = false, onDraftChange, onPickAsset }: { idPrefix: string; draft: ServerDraft; uploading: ServerAssetKind | null; autoFocusName?: boolean; onDraftChange(patch: Partial<ServerDraft>): void; onPickAsset(file: File, kind: ServerAssetKind): void }) {
  const iconInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const pickFile = (kind: ServerAssetKind) => <input ref={kind === "server-icon" ? iconInputRef : bannerInputRef} className="visually-hidden" type="file" accept={ASSET_ACCEPT} tabIndex={-1} aria-label={kind === "server-icon" ? "Arquivo do ícone do servidor" : "Arquivo do banner do servidor"} disabled={Boolean(uploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) onPickAsset(file, kind); event.currentTarget.value = ""; }} />;
  return <>
    <section className="grid gap-2">
      <label htmlFor={`${idPrefix}-name`} className={SETTINGS_FIELD_LABEL}>Nome</label>
      {/* eslint-disable-next-line jsx-a11y/no-autofocus -- o modal de criação abre direto no único campo obrigatório */}
      <TextInput id={`${idPrefix}-name`} name="name" value={draft.name} minLength={2} maxLength={60} autoFocus={autoFocusName} onChange={(event) => onDraftChange({ name: event.target.value })} required />
    </section>
    <section className="grid gap-2">
      <h2 className={SETTINGS_FIELD_LABEL}>Ícone</h2>
      <p className={SETTINGS_HINT}>Recomendado: imagem quadrada de pelo menos 512x512.</p>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button onClick={() => iconInputRef.current?.click()} disabled={Boolean(uploading)}>{uploading === "server-icon" ? "Enviando…" : draft.iconUrl ? "Alterar ícone" : "Escolher ícone"}</Button>
        {draft.iconUrl && <button type="button" className={REMOVE_ASSET_CLASS} onClick={() => onDraftChange({ iconUrl: "" })} disabled={Boolean(uploading)}>Remover ícone</button>}
        {pickFile("server-icon")}
      </div>
    </section>
    <section className="grid gap-2">
      <h2 className={SETTINGS_FIELD_LABEL}>Banner</h2>
      <p className={SETTINGS_HINT}>Aparece no topo da lista de salas e nos convites. Recomendado: 960x540 ou maior.</p>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button onClick={() => bannerInputRef.current?.click()} disabled={Boolean(uploading)}>{uploading === "server-banner" ? "Enviando…" : draft.bannerUrl ? "Alterar banner" : "Escolher banner"}</Button>
        {draft.bannerUrl && <button type="button" className={REMOVE_ASSET_CLASS} onClick={() => onDraftChange({ bannerUrl: "" })} disabled={Boolean(uploading)}>Remover banner</button>}
        {pickFile("server-banner")}
      </div>
    </section>
    <section className="grid gap-2">
      <label htmlFor={`${idPrefix}-color`} className={SETTINGS_FIELD_LABEL}>Cor do servidor</label>
      <p className={SETTINGS_HINT}>Usada no lugar do banner quando não há imagem.</p>
      <div className="relative flex h-10 w-[208px] items-center gap-2.5 rounded-lg border border-stone-300 bg-white px-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500 dark:border-stone-700 dark:bg-stone-950">
        <span className="h-6 w-6 shrink-0 rounded-md border border-black/10 dark:border-white/15" style={{ backgroundColor: draft.accentColor }} aria-hidden="true" />
        <span className="flex-1 font-mono text-sm uppercase text-stone-700 dark:text-stone-200">{draft.accentColor}</span>
        <input id={`${idPrefix}-color`} type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={draft.accentColor} onChange={(event) => onDraftChange({ accentColor: event.target.value })} />
      </div>
    </section>
    <section className="grid gap-2">
      <label htmlFor={`${idPrefix}-description`} className={SETTINGS_FIELD_LABEL}>Descrição</label>
      <TextArea id={`${idPrefix}-description`} value={draft.description} maxLength={280} rows={3} onChange={(event) => onDraftChange({ description: event.target.value })} placeholder="Do que se trata o servidor?" />
      <small className="text-right text-xs text-stone-400">{draft.description.length}/280</small>
    </section>
  </>;
}

/* Prévia ao vivo do cartão do servidor (banner 120 com a cor como fundo, ícone 2xl com anel na cor do cartão). */
export function ServerProfilePreview({ draft, memberCount, className = "" }: { draft: ServerDraft; memberCount?: number; className?: string }) {
  return (
    <aside className={`server-profile-preview grid content-start gap-2 ${className}`} aria-label="Prévia do servidor">
      <h2 className={SETTINGS_FIELD_LABEL}>Prévia</h2>
      <div className="w-full max-w-[300px] overflow-hidden rounded-lg bg-white shadow-lg ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700">
        <div className="h-[120px] bg-cover bg-center" style={{ backgroundColor: draft.accentColor, backgroundImage: draft.bannerUrl ? `url(${profileMediaUrl(draft.bannerUrl)})` : undefined }} aria-hidden="true" />
        <div className="relative grid gap-1 px-4 pb-4 pt-10">
          <span className="absolute -top-8 left-4 rounded-full ring-[6px] ring-white dark:ring-stone-900"><ProfileAvatar name={draft.name || "Servidor"} url={draft.iconUrl} accent={draft.accentColor} size="2xl" /></span>
          <b className="truncate text-base/5 font-semibold text-stone-900 dark:text-stone-100">{draft.name || "Servidor"}</b>
          <p className="line-clamp-3 break-words text-sm/[18px] text-stone-500 dark:text-stone-400">{draft.description || "Servidor privado do Dispeak"}</p>
          {memberCount !== undefined && <small className="pt-1 text-xs text-stone-500 dark:text-stone-400">{memberCount} membro{memberCount === 1 ? "" : "s"}</small>}
        </div>
      </div>
    </aside>
  );
}

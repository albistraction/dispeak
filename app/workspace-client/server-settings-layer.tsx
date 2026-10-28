"use client";

import { useRef, useState } from "react";
import { RiDeleteBinFill, RiServerFill } from "@remixicon/react";
import { useEscapeClose } from "../overlay-utils";
import { Button, FormError, TextArea, TextInput } from "../ui";
import { profileMediaUrl } from "./media-cdn";
import { ProfileAvatar } from "./profile-avatar";
import { UnsavedChangesBar } from "./profile-editor";
import { SETTINGS_FIELD_LABEL, SETTINGS_HINT, SettingsShell, type SettingsShellGroup } from "./settings-layer";
import type { Server } from "./types";

export type ServerDraft = { name: string; description: string; iconUrl: string; bannerUrl: string; accentColor: string };
export type ServerAssetKind = "server-icon" | "server-banner";
type ServerSettingsSection = "profile" | "delete";

export const serverDraftFrom = (server: Server): ServerDraft => ({ name: server.name, description: server.description ?? "", iconUrl: server.iconUrl ?? "", bannerUrl: server.bannerUrl ?? "", accentColor: server.accentColor ?? "#68806e" });
export const serverDraftDirty = (draft: ServerDraft, server: Server) => { const saved = serverDraftFrom(server); return (Object.keys(saved) as (keyof ServerDraft)[]).some((key) => draft[key] !== saved[key]); };

const ASSET_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/avif";
const REMOVE_ASSET_CLASS = "h-10 rounded-lg px-2 text-sm font-medium text-stone-600 underline-offset-2 hover:underline disabled:opacity-45 dark:text-stone-300";

/* Configurações do servidor: a mesma casca das configurações pessoais (1360x820, barra lateral de 253, corpo de até 700).
   "Perfil do servidor" em duas colunas a partir de lg — campos à esquerda, prévia fixa de 300 à direita — e sem botões de
   rodapé: com rascunho pendente aparece a barra de alterações não salvas, e fechar (X, Esc, fundo) só faz a barra tremer. */
export function ServerSettingsLayer({ open, suspended = false, server, draft, dirty, saving, uploading, error, memberCount, onDraftChange, onPickAsset, onSave, onReset, onDelete, onClose }: { open: boolean; suspended?: boolean; server: Server; draft: ServerDraft; dirty: boolean; saving: boolean; uploading: ServerAssetKind | null; error: string; memberCount?: number; onDraftChange(patch: Partial<ServerDraft>): void; onPickAsset(file: File, kind: ServerAssetKind): void; onSave(): void; onReset(): void; onDelete?(): void; onClose(): void }) {
  const iconInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const [shakeKey, setShakeKey] = useState(0);
  /* fechar com rascunho pendente não descarta nada: chama a atenção para a barra */
  function requestClose() { if (dirty || saving) setShakeKey((current) => current + 1); else onClose(); }
  /* Esc com o foco fora da camada; dentro dela quem trata é o useFocusTrap da casca. Pausado enquanto o recorte de imagem está aberto por cima. */
  useEscapeClose(open && !suspended, requestClose);
  if (!dirty && shakeKey !== 0) setShakeKey(0); /* salvou ou redefiniu: a próxima barra nasce calma */
  const groups: SettingsShellGroup<ServerSettingsSection>[] = [{ label: server.name, items: [{ id: "profile", label: "Perfil do servidor", icon: RiServerFill, keywords: "nome ícone banner cor descrição identidade" }] }];
  if (onDelete) groups.push({ items: [{ id: "delete", label: "Excluir servidor", icon: RiDeleteBinFill, keywords: "excluir apagar remover servidor", danger: true, action: onDelete }] });
  const header = <header className="flex items-center gap-3 pr-3">
    <ProfileAvatar name={draft.name || server.name} url={draft.iconUrl} accent={draft.accentColor} size="lg" />
    <span className="grid min-w-0 gap-0.5">
      <b className="truncate text-base/5 font-semibold">{server.name}</b>
      <small className="truncate text-sm text-stone-500 dark:text-stone-400">Configurações do servidor</small>
    </span>
  </header>;
  const pickFile = (kind: ServerAssetKind) => <input ref={kind === "server-icon" ? iconInputRef : bannerInputRef} className="visually-hidden" type="file" accept={ASSET_ACCEPT} tabIndex={-1} aria-label={kind === "server-icon" ? "Arquivo do ícone do servidor" : "Arquivo do banner do servidor"} disabled={Boolean(uploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) onPickAsset(file, kind); event.currentTarget.value = ""; }} />;
  const footer = dirty ? <UnsavedChangesBar key={shakeKey} shakeKey={shakeKey} saving={saving} disabled={draft.name.trim().length < 2 || Boolean(uploading)} contained onReset={onReset} onSave={onSave} /> : null;
  return (
    <SettingsShell open={open} suspended={suspended} ariaLabel="Configurações do servidor" sidebarHeader={header} groups={groups} section="profile" onSectionChange={() => undefined} title="Perfil do servidor" footer={footer} onClose={requestClose}>
      <form className="server-settings-profile grid gap-8 pb-16 lg:grid-cols-[minmax(0,1fr)_300px]" onSubmit={(event) => { event.preventDefault(); if (dirty && !saving) onSave(); }}>
        <div className="grid min-w-0 content-start gap-8">
          <section className="grid gap-2">
            <label htmlFor="server-settings-name" className={SETTINGS_FIELD_LABEL}>Nome</label>
            <TextInput id="server-settings-name" value={draft.name} minLength={2} maxLength={60} onChange={(event) => onDraftChange({ name: event.target.value })} required />
          </section>
          <section className="grid gap-2">
            <h2 className={SETTINGS_FIELD_LABEL}>Ícone</h2>
            <p className={SETTINGS_HINT}>Recomendado: imagem quadrada de pelo menos 512x512.</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button onClick={() => iconInputRef.current?.click()} disabled={Boolean(uploading)}>{uploading === "server-icon" ? "Enviando…" : "Alterar ícone"}</Button>
              {draft.iconUrl && <button type="button" className={REMOVE_ASSET_CLASS} onClick={() => onDraftChange({ iconUrl: "" })} disabled={Boolean(uploading)}>Remover ícone</button>}
              {pickFile("server-icon")}
            </div>
          </section>
          <section className="grid gap-2">
            <h2 className={SETTINGS_FIELD_LABEL}>Banner</h2>
            <p className={SETTINGS_HINT}>Aparece no topo da lista de salas e nos convites. Recomendado: 960x540 ou maior.</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button onClick={() => bannerInputRef.current?.click()} disabled={Boolean(uploading)}>{uploading === "server-banner" ? "Enviando…" : "Alterar banner"}</Button>
              {draft.bannerUrl && <button type="button" className={REMOVE_ASSET_CLASS} onClick={() => onDraftChange({ bannerUrl: "" })} disabled={Boolean(uploading)}>Remover banner</button>}
              {pickFile("server-banner")}
            </div>
          </section>
          <section className="grid gap-2">
            <label htmlFor="server-settings-color" className={SETTINGS_FIELD_LABEL}>Cor do servidor</label>
            <p className={SETTINGS_HINT}>Usada no lugar do banner quando não há imagem.</p>
            <div className="relative flex h-10 w-[208px] items-center gap-2.5 rounded-lg border border-stone-300 bg-white px-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500 dark:border-stone-700 dark:bg-stone-950">
              <span className="h-6 w-6 shrink-0 rounded-md border border-black/10 dark:border-white/15" style={{ backgroundColor: draft.accentColor }} aria-hidden="true" />
              <span className="flex-1 font-mono text-sm uppercase text-stone-700 dark:text-stone-200">{draft.accentColor}</span>
              <input id="server-settings-color" type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={draft.accentColor} onChange={(event) => onDraftChange({ accentColor: event.target.value })} />
            </div>
          </section>
          <section className="grid gap-2">
            <label htmlFor="server-settings-description" className={SETTINGS_FIELD_LABEL}>Descrição</label>
            <TextArea id="server-settings-description" value={draft.description} maxLength={280} rows={3} onChange={(event) => onDraftChange({ description: event.target.value })} placeholder="Do que se trata o servidor?" />
            <small className="text-right text-xs text-stone-400">{draft.description.length}/280</small>
          </section>
          <FormError>{error}</FormError>
        </div>
        <aside className="server-settings-preview grid content-start gap-2 lg:sticky lg:top-0 lg:self-start" aria-label="Prévia do servidor">
          <h2 className={SETTINGS_FIELD_LABEL}>Prévia</h2>
          <div className="w-full max-w-[300px] overflow-hidden rounded-lg bg-white shadow-lg ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700">
            <div className="h-[120px] bg-cover bg-center" style={{ backgroundColor: draft.accentColor, backgroundImage: draft.bannerUrl ? `url(${profileMediaUrl(draft.bannerUrl)})` : undefined }} aria-hidden="true" />
            <div className="relative grid gap-1 px-4 pb-4 pt-10">
              <span className="absolute -top-8 left-4 rounded-full ring-[6px] ring-white dark:ring-stone-900"><ProfileAvatar name={draft.name || "Servidor"} url={draft.iconUrl} accent={draft.accentColor} size="2xl" /></span>
              <b className="truncate text-base/5 font-semibold text-stone-900 dark:text-stone-100">{draft.name || "Servidor"}</b>
              <p className="line-clamp-3 break-words text-sm/[18px] text-stone-500 dark:text-stone-400">{draft.description || "Servidor privado do Concord"}</p>
              {memberCount !== undefined && <small className="pt-1 text-xs text-stone-500 dark:text-stone-400">{memberCount} membro{memberCount === 1 ? "" : "s"}</small>}
            </div>
          </div>
        </aside>
      </form>
    </SettingsShell>
  );
}

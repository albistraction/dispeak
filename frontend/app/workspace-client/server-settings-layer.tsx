"use client";

import { useState } from "react";
import { RiDeleteBinFill, RiPriceTag3Fill, RiServerFill } from "@remixicon/react";
import { useEscapeClose } from "../overlay-utils";
import { FormError } from "../ui";
import { ProfileAvatar } from "./profile-avatar";
import { UnsavedChangesBar } from "./profile-editor";
import { ServerProfileFields, ServerProfilePreview, type ServerAssetKind, type ServerDraft } from "./server-profile-form";
import { ServerRolesSettings } from "./server-roles-settings";
import { SettingsShell, type SettingsShellGroup } from "./settings-layer";
import type { Server, ServerRole } from "./types";

export type { ServerAssetKind, ServerDraft } from "./server-profile-form";
type ServerSettingsSection = "profile" | "roles" | "delete";

export const serverDraftFrom = (server: Server): ServerDraft => ({ name: server.name, description: server.description ?? "", iconUrl: server.iconUrl ?? "", bannerUrl: server.bannerUrl ?? "", accentColor: server.accentColor ?? "#1a76cb" });
export const serverDraftDirty = (draft: ServerDraft, server: Server) => { const saved = serverDraftFrom(server); return (Object.keys(saved) as (keyof ServerDraft)[]).some((key) => draft[key] !== saved[key]); };

/* Configurações do servidor: a mesma casca das configurações pessoais (1360x820, barra lateral de 253, corpo de até 700).
   "Perfil do servidor" em duas colunas a partir de lg — campos à esquerda, prévia fixa de 300 à direita — e sem botões de
   rodapé: com rascunho pendente aparece a barra de alterações não salvas, e fechar (X, Esc, fundo) só faz a barra tremer. */
export function ServerSettingsLayer({ open, suspended = false, server, draft, dirty, saving, uploading, error, memberCount, roles, rolesLoading = false, onRolesChange, onDraftChange, onPickAsset, onSave, onReset, onDelete, onClose }: { open: boolean; suspended?: boolean; server: Server; draft: ServerDraft; dirty: boolean; saving: boolean; uploading: ServerAssetKind | null; error: string; memberCount?: number; roles: ServerRole[]; rolesLoading?: boolean; onRolesChange(roles: ServerRole[]): void; onDraftChange(patch: Partial<ServerDraft>): void; onPickAsset(file: File, kind: ServerAssetKind): void; onSave(): void; onReset(): void; onDelete?(): void; onClose(): void }) {
  const [shakeKey, setShakeKey] = useState(0);
  const [section, setSection] = useState<ServerSettingsSection>("profile");
  /* fechar com rascunho pendente não descarta nada: chama a atenção para a barra */
  function requestClose() { if (dirty || saving) setShakeKey((current) => current + 1); else onClose(); }
  /* Esc com o foco fora da camada; dentro dela quem trata é o useFocusTrap da casca. Pausado enquanto o recorte de imagem está aberto por cima. */
  useEscapeClose(open && !suspended, requestClose);
  if (!dirty && shakeKey !== 0) setShakeKey(0); /* salvou ou redefiniu: a próxima barra nasce calma */
  const groups: SettingsShellGroup<ServerSettingsSection>[] = [{ label: server.name, items: [{ id: "profile", label: "Perfil do servidor", icon: RiServerFill, keywords: "nome ícone banner cor descrição identidade" }, { id: "roles", label: "Cargos", icon: RiPriceTag3Fill, keywords: "cargos tags etiquetas cores membros grupos ordem" }] }];
  if (onDelete) groups.push({ items: [{ id: "delete", label: "Excluir servidor", icon: RiDeleteBinFill, keywords: "excluir apagar remover servidor", danger: true, action: onDelete }] });
  const header = <header className="flex items-center gap-3 pr-3">
    <ProfileAvatar name={draft.name || server.name} url={draft.iconUrl} accent={draft.accentColor} size="lg" />
    <span className="grid min-w-0 gap-0.5">
      <b className="truncate text-base/5 font-semibold">{server.name}</b>
      <small className="truncate text-sm text-stone-500 dark:text-stone-400">Configurações do servidor</small>
    </span>
  </header>;
  const footer = dirty ? <UnsavedChangesBar key={shakeKey} shakeKey={shakeKey} saving={saving} disabled={draft.name.trim().length < 2 || Boolean(uploading)} contained onReset={onReset} onSave={onSave} /> : null;
  return (
    <SettingsShell open={open} suspended={suspended} ariaLabel="Configurações do servidor" sidebarHeader={header} groups={groups} section={section} onSectionChange={(next: ServerSettingsSection) => setSection(next)} title={section === "roles" ? "Cargos" : "Perfil do servidor"} footer={footer} onClose={requestClose}>
      {section === "roles" ? <ServerRolesSettings serverId={server.id} roles={roles} loading={rolesLoading} onRolesChange={onRolesChange} /> : <form className="server-settings-profile grid gap-8 pb-16 lg:grid-cols-[minmax(0,1fr)_300px]" onSubmit={(event) => { event.preventDefault(); if (dirty && !saving) onSave(); }}>
        <div className="grid min-w-0 content-start gap-8">
          <ServerProfileFields idPrefix="server-settings" draft={draft} uploading={uploading} onDraftChange={onDraftChange} onPickAsset={onPickAsset} />
          <FormError>{error}</FormError>
        </div>
        <ServerProfilePreview className="server-settings-preview lg:sticky lg:top-0 lg:self-start" draft={draft} memberCount={memberCount} />
      </form>}
    </SettingsShell>
  );
}

"use client";

import { Button, Dialog, FormError } from "../ui";
import { ServerProfileFields, ServerProfilePreview, type ServerAssetKind, type ServerDraft } from "./server-profile-form";

/* Criar servidor já com o perfil inteiro (nome, ícone, banner, cor, descrição) — os mesmos campos e a mesma prévia das
   configurações do servidor. Duas colunas a partir de md (campos | prévia de 300), uma coluna abaixo. Só o nome é obrigatório;
   o backend grava tudo na mesma transação da criação (POST /api/servers). */
export function CreateServerDialog({ open, draft, uploading, creating, error, onDraftChange, onPickAsset, onSubmit, onClose }: { open: boolean; draft: ServerDraft; uploading: ServerAssetKind | null; creating: boolean; error: string; onDraftChange(patch: Partial<ServerDraft>): void; onPickAsset(file: File, kind: ServerAssetKind): void; onSubmit(): void; onClose(): void }) {
  const canCreate = draft.name.trim().length >= 2 && !uploading && !creating;
  return (
    <Dialog open={open} onClose={onClose} className="max-w-[880px]" title="Criar servidor" description="Dê nome, cara e cor ao servidor. Só o nome é obrigatório: o resto também dá para mudar depois nas configurações." footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="create-server-form" disabled={!canCreate}>{creating ? "Criando…" : "Criar servidor"}</Button></>}>
      <form id="create-server-form" className="create-server-form grid gap-8 md:grid-cols-[minmax(0,1fr)_300px]" onSubmit={(event) => { event.preventDefault(); if (canCreate) onSubmit(); }}>
        <div className="grid min-w-0 content-start gap-6">
          <ServerProfileFields idPrefix="create-server" draft={draft} uploading={uploading} autoFocusName onDraftChange={onDraftChange} onPickAsset={onPickAsset} />
          <FormError>{error}</FormError>
        </div>
        <ServerProfilePreview className="md:sticky md:top-0 md:self-start" draft={draft} />
      </form>
    </Dialog>
  );
}

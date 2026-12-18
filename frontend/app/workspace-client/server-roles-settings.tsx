"use client";

import { useState } from "react";
import type { DragEvent } from "react";
import { RiAddFill, RiArrowDownSFill, RiArrowUpSFill, RiCheckFill, RiDeleteBinFill, RiDraggable, RiGroupFill, RiPencilFill, RiPriceTag3Fill } from "@remixicon/react";
import { api } from "../api-client";
import { Button, FormError, IconButton, ListRowSkeleton, TextInput } from "../ui";
import { SETTINGS_FIELD_LABEL, SETTINGS_HINT } from "./settings-layer";
import { HEX_COLOR, ROLE_COLOR_PRESETS, ROLE_NAME_MAX, dropRoleId, moveRoleId, normalizeRoleColor, sortRoles } from "./server-roles";
import type { ServerRole } from "./types";

type RoleDraft = { id: string | null; name: string; color: string | null; customColor: string; hoist: boolean };
const draftFrom = (role?: ServerRole): RoleDraft => ({ id: role?.id ?? null, name: role?.name ?? "", color: normalizeRoleColor(role?.color), customColor: role?.color ?? "", hoist: role?.hoist ?? false });

/* Seção "Cargos" das configurações do servidor: lista (ponto na cor, nome, quantos membros), criar/editar com paleta +
   hex livre e "Mostrar separadamente na lista de membros", reordenar arrastando ou pelas setas, excluir com confirmação
   na própria linha. Cada ação já salva (não usa a barra de alterações não salvas, que é só do perfil do servidor). */
export function ServerRolesSettings({ serverId, roles, loading = false, onRolesChange }: { serverId: string; roles: ServerRole[]; loading?: boolean; onRolesChange(roles: ServerRole[]): void }) {
  const ordered = sortRoles(roles);
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState("");
  const [dragging, setDragging] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true); setError("");
    try { await action(); } catch (caught) { setError(caught instanceof Error ? caught.message : failure); }
    finally { setBusy(false); }
  }

  function saveDraft() {
    if (!draft) return;
    const body = JSON.stringify({ name: draft.name.trim(), color: draft.color, hoist: draft.hoist });
    void run(async () => {
      if (draft.id) { const result = await api<{ role: ServerRole }>(`/api/servers/${serverId}/roles/${draft.id}`, { method: "PATCH", body }); onRolesChange(roles.map((role) => role.id === result.role.id ? result.role : role)); }
      else { const result = await api<{ role: ServerRole }>(`/api/servers/${serverId}/roles`, { method: "POST", body }); onRolesChange([...roles, result.role]); }
      setDraft(null);
    }, "Não foi possível salvar o cargo.");
  }

  function reorder(ids: string[]) {
    if (ids.join() === ordered.map((role) => role.id).join()) return;
    const previous = roles;
    /* otimista: a lista já anda; se o backend recusar, volta */
    onRolesChange(ids.map((id, index) => ({ ...roles.find((role) => role.id === id)!, position: ids.length - index })));
    void run(async () => {
      try { const result = await api<{ roles: ServerRole[] }>(`/api/servers/${serverId}/roles/order`, { method: "PUT", body: JSON.stringify({ roleIds: ids }) }); onRolesChange(result.roles); }
      catch (caught) { onRolesChange(previous); throw caught; }
    }, "Não foi possível reordenar os cargos.");
  }

  function remove(role: ServerRole) {
    void run(async () => { await api<void>(`/api/servers/${serverId}/roles/${role.id}`, { method: "DELETE" }); onRolesChange(roles.filter((item) => item.id !== role.id)); setConfirmingDelete(""); if (draft?.id === role.id) setDraft(null); }, "Não foi possível excluir o cargo.");
  }

  function drop(event: DragEvent<HTMLLIElement>, targetId: string) {
    event.preventDefault();
    const id = dragging || event.dataTransfer.getData("text/plain");
    setDragging("");
    if (id && id !== targetId) reorder(dropRoleId(ordered.map((role) => role.id), id, targetId));
  }

  const draftValid = Boolean(draft && draft.name.trim().length >= 1 && draft.name.trim().length <= ROLE_NAME_MAX);
  return <div className="server-roles-settings grid gap-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className={`${SETTINGS_HINT} min-w-0 flex-1`}>Use cargos para agrupar membros e dar cor ao nome deles na lista de membros e no chat. O nome usa a cor do cargo mais alto.</p>
      <Button variant="primary" disabled={busy || Boolean(draft && !draft.id)} onClick={() => { setDraft(draftFrom()); setConfirmingDelete(""); }}><RiAddFill className="h-4 w-4" /> Criar cargo</Button>
    </div>
    {draft && <form className="role-editor grid gap-5 rounded-lg border border-stone-200 bg-stone-50 p-4 dark:border-stone-700 dark:bg-stone-900/60" onSubmit={(event) => { event.preventDefault(); if (draftValid && !busy) saveDraft(); }} aria-label={draft.id ? "Editar cargo" : "Novo cargo"}>
      <label className={`grid gap-2 ${SETTINGS_FIELD_LABEL}`}>Nome do cargo<TextInput value={draft.name} maxLength={ROLE_NAME_MAX} required onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Novo cargo" /></label>
      <fieldset className="grid gap-2">
        <legend className={`${SETTINGS_FIELD_LABEL} mb-2`}>Cor do cargo</legend>
        <p className={SETTINGS_HINT}>Membros usam a cor do cargo mais alto que tiverem.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={`grid h-[50px] w-[66px] place-items-center rounded-md border-2 bg-stone-200 text-stone-500 dark:bg-stone-700 dark:text-stone-300 ${draft.color === null ? "border-brand-500" : "border-transparent hover:border-stone-400 dark:hover:border-stone-500"}`} aria-pressed={draft.color === null} onClick={() => setDraft({ ...draft, color: null })} aria-label="Sem cor" title="Sem cor">{draft.color === null && <RiCheckFill className="h-5 w-5" />}</button>
          <label className={`relative grid h-[50px] w-[66px] cursor-pointer place-items-center overflow-hidden rounded-md border-2 ${draft.color && !ROLE_COLOR_PRESETS.includes(draft.color as typeof ROLE_COLOR_PRESETS[number]) ? "border-brand-500" : "border-stone-300 dark:border-stone-600"}`} style={{ backgroundColor: normalizeRoleColor(draft.customColor) ?? undefined }} title="Cor personalizada"><span className="visually-hidden">Cor personalizada</span><RiPencilFill className="h-4 w-4 text-white mix-blend-difference" aria-hidden="true" /><input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={normalizeRoleColor(draft.customColor) ?? "#68806e"} onChange={(event) => setDraft({ ...draft, color: event.target.value.toLowerCase(), customColor: event.target.value.toLowerCase() })} /></label>
          <span className="grid grid-cols-6 gap-1.5" role="group" aria-label="Cores prontas">{ROLE_COLOR_PRESETS.map((color) => <button type="button" key={color} className={`grid h-[22px] w-[22px] place-items-center rounded-md ring-offset-2 ring-offset-stone-50 dark:ring-offset-stone-900 ${draft.color === color ? "ring-2 ring-brand-500" : "hover:ring-2 hover:ring-stone-300 dark:hover:ring-stone-600"}`} style={{ backgroundColor: color }} aria-pressed={draft.color === color} aria-label={`Cor ${color}`} onClick={() => setDraft({ ...draft, color })}>{draft.color === color && <RiCheckFill className="h-3.5 w-3.5 text-white" aria-hidden="true" />}</button>)}</span>
        </div>
        <label className="flex w-fit items-center gap-2 text-sm text-stone-600 dark:text-stone-300">Hex<TextInput className="!w-28 font-mono" value={draft.customColor} maxLength={7} placeholder="#68806e" onChange={(event) => { const value = event.target.value.startsWith("#") ? event.target.value : `#${event.target.value}`; setDraft({ ...draft, customColor: value, color: HEX_COLOR.test(value) ? value.toLowerCase() : draft.color }); }} aria-invalid={Boolean(draft.customColor) && !HEX_COLOR.test(draft.customColor)} /></label>
      </fieldset>
      <div className="flex items-center justify-between gap-4 border-t border-stone-200 pt-4 dark:border-stone-700">
        <span className="grid gap-1"><span id="role-hoist-label" className={SETTINGS_FIELD_LABEL}>Mostrar separadamente na lista de membros</span><small className={SETTINGS_HINT}>Quem tem este cargo e está disponível aparece num grupo próprio.</small></span>
        <button type="button" role="switch" aria-checked={draft.hoist} aria-labelledby="role-hoist-label" className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${draft.hoist ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-600"}`} onClick={() => setDraft({ ...draft, hoist: !draft.hoist })}><i className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm left-0.5 transition-transform duration-160 ease-in-out ${draft.hoist ? "translate-x-4" : ""}`} aria-hidden="true" /></button>
      </div>
      <div className="flex justify-end gap-2"><Button size="sm" onClick={() => setDraft(null)} disabled={busy}>Cancelar</Button><Button size="sm" variant="primary" type="submit" disabled={!draftValid || busy}>{busy ? "Salvando…" : draft.id ? "Salvar cargo" : "Criar cargo"}</Button></div>
    </form>}
    <FormError>{error}</FormError>
    <section className="grid gap-2" aria-label="Cargos do servidor">
      <h2 className="text-xs font-semibold text-stone-500 dark:text-stone-400">Cargos<span className="ml-1.5 font-normal tabular-nums text-stone-400 dark:text-stone-500">{ordered.length}</span></h2>
      {ordered.length === 0 && loading ? <ListRowSkeleton rows={4} size="sm" avatar="square" label="Carregando cargos" /> : ordered.length === 0 ? <div className="grid justify-items-center gap-2 rounded-lg border border-dashed border-stone-300 px-6 py-10 text-center dark:border-stone-700"><RiPriceTag3Fill className="h-8 w-8 text-stone-400" aria-hidden="true" /><b className="text-base/5 font-semibold">Nenhum cargo ainda</b><p className={SETTINGS_HINT}>Crie um cargo como “Moderação” ou “Cinéfilos” e atribua pelo perfil de cada membro.</p></div> : <ul className="grid gap-1">
        {ordered.map((role, index) => <li key={role.id} draggable={!busy} onDragStart={(event) => { setDragging(role.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", role.id); }} onDragEnd={() => setDragging("")} onDragOver={(event) => { if (dragging) event.preventDefault(); }} onDrop={(event) => drop(event, role.id)} className={`group flex min-h-12 items-center gap-2 rounded-lg border px-2 transition-colors ${dragging === role.id ? "border-brand-500 opacity-60" : "border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-white/[0.03]"}`}>
          {confirmingDelete === role.id ? <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 py-2"><span className="min-w-0 flex-1 text-sm">Excluir o cargo <b className="font-semibold">{role.name}</b>? Ele sai de {role.memberCount} {role.memberCount === 1 ? "membro" : "membros"}.</span><Button size="sm" onClick={() => setConfirmingDelete("")} disabled={busy}>Cancelar</Button><Button size="sm" variant="danger" onClick={() => remove(role)} disabled={busy}>Excluir</Button></div> : <>
            <RiDraggable className="h-5 w-5 shrink-0 cursor-grab text-stone-400" aria-hidden="true" />
            <i className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: role.color ?? "#a8a29e" }} aria-hidden="true" />
            <span className="min-w-0 flex-1"><b className="block truncate text-base/5 font-medium" style={role.color ? { color: role.color } : undefined}>{role.name}</b>{role.hoist && <small className="text-xs text-stone-500 dark:text-stone-400">Separado na lista de membros</small>}</span>
            <span className="flex shrink-0 items-center gap-1 text-sm text-stone-500 dark:text-stone-400" title={`${role.memberCount} ${role.memberCount === 1 ? "membro" : "membros"}`}>{role.memberCount}<RiGroupFill className="h-4 w-4" aria-label="membros" /></span>
            <span className="flex shrink-0 items-center gap-0.5">
              <IconButton size="sm" disabled={busy || index === 0} onClick={() => reorder(moveRoleId(ordered.map((item) => item.id), role.id, -1))} aria-label={`Subir ${role.name}`} title="Subir"><RiArrowUpSFill className="h-5 w-5" /></IconButton>
              <IconButton size="sm" disabled={busy || index === ordered.length - 1} onClick={() => reorder(moveRoleId(ordered.map((item) => item.id), role.id, 1))} aria-label={`Descer ${role.name}`} title="Descer"><RiArrowDownSFill className="h-5 w-5" /></IconButton>
              <IconButton size="sm" active={draft?.id === role.id} disabled={busy} onClick={() => { setDraft(draftFrom(role)); setConfirmingDelete(""); }} aria-label={`Editar ${role.name}`} title="Editar"><RiPencilFill className="h-4 w-4" /></IconButton>
              <IconButton size="sm" className="hover:!text-danger-600 dark:hover:!text-danger-400" disabled={busy} onClick={() => setConfirmingDelete(role.id)} aria-label={`Excluir ${role.name}`} title="Excluir"><RiDeleteBinFill className="h-4 w-4" /></IconButton>
            </span>
          </>}
        </li>)}
      </ul>}
    </section>
  </div>;
}

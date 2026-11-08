"use client";

import { useState } from "react";
import { RiAddFill, RiCloseFill, RiSearchFill } from "@remixicon/react";
import { filterRoles, memberRoles, sortRoles } from "./server-roles";
import type { ServerMember, ServerRole } from "./types";

/* Linha "Cargos" do cartão de perfil de um membro do servidor: pílulas (ponto na cor + nome) do mais alto para o
   mais baixo. Quem gerencia (dono/admin) vê o × para tirar e o "+" que abre a busca dos cargos que faltam. */
export function MemberRolesSection({ member, roles, canManage, busy, onAssign, onUnassign }: { member: ServerMember; roles: ServerRole[]; canManage: boolean; busy: boolean; onAssign(roleId: string): void; onUnassign(roleId: string): void }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const assigned = memberRoles(member, roles);
  const available = filterRoles(sortRoles(roles.filter((role) => !assigned.some((item) => item.id === role.id))), query);
  if (!assigned.length && !canManage) return null;
  return <section className="member-roles grid gap-1.5">
    <h3 className="text-xs/4 font-medium text-stone-500 dark:text-stone-400">Cargos</h3>
    <ul className="flex flex-wrap items-center gap-1" aria-label={`Cargos de ${member.displayName}`}>
      {assigned.map((role) => <li key={role.id} className="group/role flex h-6 max-w-full items-center gap-1 rounded-[4px] bg-stone-100 pl-1.5 pr-2 text-xs font-medium text-stone-700 dark:bg-white/[0.07] dark:text-stone-200">
        {canManage
          ? <button type="button" className="relative grid h-3 w-3 shrink-0 place-items-center rounded-full disabled:opacity-50" style={{ backgroundColor: role.color ?? "#a8a29e" }} disabled={busy} onClick={() => onUnassign(role.id)} aria-label={`Remover o cargo ${role.name}`} title={`Remover o cargo ${role.name}`}><RiCloseFill className="h-3 w-3 text-white opacity-0 transition-opacity group-hover/role:opacity-100 group-focus-within/role:opacity-100" /></button>
          : <i className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: role.color ?? "#a8a29e" }} aria-hidden="true" />}
        <span className="truncate">{role.name}</span>
      </li>)}
      {canManage && <li><button type="button" className="grid h-6 w-6 place-items-center rounded-[4px] bg-stone-100 text-stone-600 hover:bg-stone-200 hover:text-stone-900 disabled:opacity-50 dark:bg-white/[0.07] dark:text-stone-300 dark:hover:bg-white/15 dark:hover:text-white" aria-expanded={pickerOpen} disabled={busy || !roles.length} onClick={() => { setPickerOpen((open) => !open); setQuery(""); }} aria-label="Adicionar cargo" title={roles.length ? "Adicionar cargo" : "Crie cargos nas configurações do servidor"}><RiAddFill className="h-4 w-4" /></button></li>}
    </ul>
    {canManage && pickerOpen && <div className="member-role-picker grid gap-1 rounded-lg border border-stone-200 bg-white p-1.5 shadow-lg dark:border-stone-700 dark:bg-stone-950">
      <label className="relative block"><span className="visually-hidden">Buscar cargos</span><RiSearchFill className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" aria-hidden="true" /><input className="h-8 w-full rounded-md border border-stone-200 bg-stone-50 pl-7 pr-2 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:border-brand-500 focus-visible:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setPickerOpen(false); } }} placeholder="Cargo" /></label>
      <ul className="thin-scroll grid max-h-40 overflow-y-auto" aria-label="Cargos disponíveis">
        {available.length === 0 && <li className="px-2 py-1.5 text-xs text-stone-500 dark:text-stone-400">{query.trim() ? "Nenhum cargo encontrado." : "Este membro já tem todos os cargos."}</li>}
        {available.map((role) => <li key={role.id}><button type="button" className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-stone-700 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-50 dark:text-stone-200 dark:hover:bg-white/10 dark:hover:text-white" disabled={busy} onClick={() => { onAssign(role.id); setPickerOpen(false); }}><i className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: role.color ?? "#a8a29e" }} aria-hidden="true" /><span className="truncate">{role.name}</span></button></li>)}
      </ul>
    </div>}
  </section>;
}

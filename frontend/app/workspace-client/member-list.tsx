"use client";

import { RiVipCrownFill, RiVolumeUpFill } from "@remixicon/react";
import { PRESENCE_LABELS } from "./profile-card";
import { PRESENCE_DOT_CLASS, ProfileAvatar } from "./profile-avatar";
import { groupMembersForList, isMemberOnline, memberRoleColor } from "./server-roles";
import type { ServerMember, ServerRole } from "./types";

type Anchor = { left: number; right: number; top: number; bottom: number };

/* Lista de membros (estrutura, não assets): grupos por cargo separado, "Disponível" e "Offline".
   Título 12 semibold caixa alta, tracking 0.02em, padding 24 8 4 16. Linha de 42 com margem 8 e raio 4; avatar 32 com
   o ponto de status por cima do canto, anel na cor da coluna; nome 16 peso 500 na cor do cargo; atividade 12 abaixo.
   Offline fica a 60% (a 35% o nome não se lia) e sem ponto. */
export function MemberList({ members, roles, activityFor, onOpenProfile }: { members: ServerMember[]; roles: ServerRole[]; activityFor(member: ServerMember): string; onOpenProfile(member: ServerMember, anchor: Anchor): void }) {
  return <>{groupMembersForList(members, roles).map((group) => <section key={group.key} aria-label={`${group.label} — ${group.members.length}`}>
    <h2 className="member-group-title truncate pb-1 pl-4 pr-2 pt-6 text-xs font-semibold leading-4 text-stone-500 dark:text-stone-400">{group.label}<span className="ml-1.5 font-normal tabular-nums text-stone-400 dark:text-stone-500">{group.members.length}</span></h2>
    <ul>{group.members.map((member) => {
      const online = isMemberOnline(member.presenceStatus);
      const activity = activityFor(member);
      const color = memberRoleColor(member, roles);
      return <li key={member.id} className="mx-2">
        <button type="button" className={`member-row group flex h-[42px] w-full items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-stone-200/80 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 dark:hover:bg-white/[0.06] ${online ? "" : "opacity-60 hover:opacity-100 focus-visible:opacity-100"}`} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); onOpenProfile(member, { left: box.left - 340, right: box.left, top: box.top, bottom: box.bottom }); }} aria-label={`Ver perfil de ${member.displayName}, ${PRESENCE_LABELS[member.presenceStatus]}${activity ? `, ${activity}` : ""}`}>
          <span className="relative inline-flex shrink-0">
            <ProfileAvatar name={member.displayName} url={member.avatarUrl} accent={member.accentColor} size="sm" />
            {online && <i className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-stone-100 transition-shadow group-hover:ring-stone-200 dark:ring-stone-900 dark:group-hover:ring-stone-800 ${PRESENCE_DOT_CLASS[member.presenceStatus]}`} aria-hidden="true" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1"><b className={`truncate text-base font-medium leading-5 ${color ? "" : "text-stone-700 group-hover:text-stone-900 dark:text-stone-300 dark:group-hover:text-stone-100"}`} style={color ? { color } : undefined}>{member.displayName}</b>{member.isOwner && <RiVipCrownFill className="h-3.5 w-3.5 shrink-0 text-warn-500 dark:text-warn-400" aria-label="Dono do servidor" />}</span>
            {activity && <small className="flex min-w-0 items-center gap-1 text-xs leading-4 text-stone-500 dark:text-stone-400"><RiVolumeUpFill className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{activity}</span></small>}
          </span>
        </button>
      </li>;
    })}</ul>
  </section>)}</>;
}

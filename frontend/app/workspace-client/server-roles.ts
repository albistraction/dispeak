// Lógica pura dos cargos de servidor (tags de membro) e da lista de membros no
// estilo Discord — fora dos componentes para ser testável sem React/DOM (ver
// tests/server-roles.test.mjs).
import type { PresenceStatus, ServerMember, ServerRole } from "./types";

/** Paleta própria do Concord para cargos (sem o "blurple" do Discord); a última opção do seletor é a cor livre em hex. */
export const ROLE_COLOR_PRESETS = ["#68806e", "#3f9d7a", "#2f8f9d", "#3b82c4", "#5b7fa6", "#c2a14a", "#d9822b", "#c0533a", "#c94f6d", "#a05a8c", "#8a7f72", "#5c6b73"] as const;
export const ROLE_NAME_MAX = 32;

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
export const normalizeRoleColor = (raw: string | null | undefined) => { const value = raw?.trim() ?? ""; return HEX_COLOR.test(value) ? value.toLowerCase() : null; };

/** Mais alto primeiro; empate fica com o mais antigo (mesma ordem do backend). */
export function sortRoles<T extends Pick<ServerRole, "position" | "createdAt">>(roles: readonly T[]): T[] {
  return [...roles].sort((left, right) => right.position - left.position || left.createdAt.localeCompare(right.createdAt));
}

/** Cargos do membro, do mais alto para o mais baixo (ids desconhecidos são ignorados). */
export function memberRoles(member: Pick<ServerMember, "roleIds">, roles: readonly ServerRole[]): ServerRole[] {
  const ids = new Set(member.roleIds ?? []);
  return sortRoles(roles.filter((role) => ids.has(role.id)));
}

/** Cor do nome: a do cargo mais alto que TEM cor (como no Discord); null = cor padrão do texto. */
export function memberRoleColor(member: Pick<ServerMember, "roleIds">, roles: readonly ServerRole[]): string | null {
  return memberRoles(member, roles).find((role) => normalizeRoleColor(role.color))?.color?.toLowerCase() ?? null;
}

export const isMemberOnline = (status: PresenceStatus) => status !== "invisible";

export type MemberListGroup<T> = { key: string; label: string; roleId: string | null; members: T[] };

/** Grupos da lista de membros: cargos com "mostrar separadamente" na ordem de posição (cada pessoa disponível
 *  entra só no seu cargo separado mais alto), depois "Disponível" com o resto de quem está online e por fim
 *  "Offline" (offline nunca é separado por cargo). Grupos vazios somem; dentro do grupo, ordem alfabética. */
export function groupMembersForList<T extends Pick<ServerMember, "id" | "displayName" | "presenceStatus" | "roleIds">>(members: readonly T[], roles: readonly ServerRole[]): MemberListGroup<T>[] {
  const hoisted = sortRoles(roles.filter((role) => role.hoist));
  const byName = (left: T, right: T) => left.displayName.localeCompare(right.displayName, "pt-BR", { sensitivity: "base" });
  const groups: MemberListGroup<T>[] = hoisted.map((role) => ({ key: `role:${role.id}`, label: role.name, roleId: role.id, members: [] }));
  const online: T[] = [];
  const offline: T[] = [];
  for (const member of members) {
    if (!isMemberOnline(member.presenceStatus)) { offline.push(member); continue; }
    const ids = new Set(member.roleIds ?? []);
    const index = hoisted.findIndex((role) => ids.has(role.id));
    if (index >= 0) groups[index].members.push(member); else online.push(member);
  }
  groups.push({ key: "online", label: "Disponível", roleId: null, members: online }, { key: "offline", label: "Offline", roleId: null, members: offline });
  return groups.filter((group) => group.members.length > 0).map((group) => ({ ...group, members: [...group.members].sort(byName) }));
}

/** Busca do seletor de cargos: sem acento e sem caixa. */
export function filterRoles<T extends Pick<ServerRole, "name">>(roles: readonly T[], query: string): T[] {
  const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const needle = fold(query);
  return needle ? roles.filter((role) => fold(role.name).includes(needle)) : [...roles];
}

/** Move um cargo `delta` casas na lista (mais alto primeiro), devolvendo os ids na ordem nova — base do PUT de ordem. */
export function moveRoleId(ids: readonly string[], id: string, delta: number): string[] {
  const from = ids.indexOf(id);
  const to = Math.max(0, Math.min(ids.length - 1, from + delta));
  if (from < 0 || from === to) return [...ids];
  const next = [...ids];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Arrastar e soltar: põe `id` na posição de `targetId`. */
export function dropRoleId(ids: readonly string[], id: string, targetId: string): string[] {
  const to = ids.indexOf(targetId);
  return to < 0 ? [...ids] : moveRoleId(ids, id, to - ids.indexOf(id));
}

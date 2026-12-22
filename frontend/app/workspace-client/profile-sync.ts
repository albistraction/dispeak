/* Perfil de pessoa e de servidor ao vivo: os avisos `profile_changed` e `server_changed` do hub de workspace já trazem o
   perfil novo, então cada lista da tela é corrigida no lugar, sem refazer GET. Tudo aqui devolve a MESMA referência quando
   nada muda (o setState não re-renderiza à toa). Puro, para o teste executar (tests/profile-sync.test.mjs). */
import type { DirectConversation, FriendOverview, MentionNotification, PrivateCall, Server, ServerMember, User, VoiceMember } from "./types";
import type { VoiceRosterStore } from "./voice-roster";

export type ProfileChange = { userId: string; displayName: string; avatarUrl: string | null; bannerUrl: string | null; bio: string | null; accentColor: string };
export type ServerChange = { serverId: string; name: string; description: string | null; iconUrl: string | null; bannerUrl: string | null; accentColor: string };

const optionalText = (value: unknown) => typeof value === "string" ? value : null;

/** Valida o payload de `profile_changed` (vem do socket: nunca confiar no formato). */
export function parseProfileChange(payload: unknown): ProfileChange | null {
  if (!payload || typeof payload !== "object") return null;
  const { userId, displayName, avatarUrl, bannerUrl, bio, accentColor } = payload as Record<string, unknown>;
  if (typeof userId !== "string" || typeof displayName !== "string" || typeof accentColor !== "string") return null;
  return { userId, displayName, avatarUrl: optionalText(avatarUrl), bannerUrl: optionalText(bannerUrl), bio: optionalText(bio), accentColor };
}

/** Valida o payload de `server_changed`. */
export function parseServerChange(payload: unknown): ServerChange | null {
  if (!payload || typeof payload !== "object") return null;
  const { serverId, name, description, iconUrl, bannerUrl, accentColor } = payload as Record<string, unknown>;
  if (typeof serverId !== "string" || typeof name !== "string" || typeof accentColor !== "string") return null;
  return { serverId, name, description: optionalText(description), iconUrl: optionalText(iconUrl), bannerUrl: optionalText(bannerUrl), accentColor };
}

/** Aplica `patch` ao item; `null` e ausente contam como iguais. */
function patched<T extends object>(item: T, patch: Partial<T>): T {
  const changed = (Object.keys(patch) as (keyof T)[]).some((key) => (item[key] ?? null) !== (patch[key] ?? null));
  return changed ? { ...item, ...patch } : item;
}

function patchWhere<T extends object>(items: T[], matches: (item: T) => boolean, patch: Partial<T>): T[] {
  let changed = false;
  const next = items.map((item) => {
    if (!matches(item)) return item;
    const result = patched(item, patch);
    if (result !== item) changed = true;
    return result;
  });
  return changed ? next : items;
}

export function applyProfileToUser(user: User, change: ProfileChange): User {
  if (user.id !== change.userId) return user;
  return patched(user, { displayName: change.displayName, avatarUrl: change.avatarUrl, bannerUrl: change.bannerUrl, bio: change.bio, accentColor: change.accentColor });
}

export function applyProfileToSocial(social: FriendOverview, change: ProfileChange): FriendOverview {
  const { userId, displayName, avatarUrl, bio, accentColor } = change;
  const friends = patchWhere(social.friends, (item) => item.id === userId, { displayName, avatarUrl, bio, accentColor });
  const incoming = patchWhere(social.incoming, (item) => item.userId === userId, { displayName, avatarUrl });
  const outgoing = patchWhere(social.outgoing, (item) => item.userId === userId, { displayName, avatarUrl });
  return friends === social.friends && incoming === social.incoming && outgoing === social.outgoing ? social : { ...social, friends, incoming, outgoing };
}

export function applyProfileToDirect(items: DirectConversation[], change: ProfileChange): DirectConversation[] {
  return patchWhere(items, (item) => item.otherUserId === change.userId, { otherDisplayName: change.displayName, otherAvatarUrl: change.avatarUrl, otherBio: change.bio, accentColor: change.accentColor });
}

export function applyProfileToMembers(items: ServerMember[], change: ProfileChange): ServerMember[] {
  return patchWhere(items, (item) => item.id === change.userId, { displayName: change.displayName, avatarUrl: change.avatarUrl, accentColor: change.accentColor });
}

export function applyProfileToMentions(items: MentionNotification[], change: ProfileChange): MentionNotification[] {
  return patchWhere(items, (item) => item.senderUserId === change.userId, { senderDisplayName: change.displayName, senderAvatarUrl: change.avatarUrl });
}

export function applyProfileToCall(call: PrivateCall | null, change: ProfileChange): PrivateCall | null {
  if (call?.callerId === change.userId) return patched(call, { callerDisplayName: change.displayName });
  if (call?.calleeId === change.userId) return patched(call, { calleeDisplayName: change.displayName });
  return call;
}

/** Todas as sessões de voz da pessoa; preserva `receivedAt` (trocar a foto não torna o dado de presença mais novo).
 *  Devolve true se algo mudou. */
export function applyProfileToVoiceRoster(store: VoiceRosterStore, change: ProfileChange): boolean {
  let changed = false;
  for (const [key, entry] of store.get(change.userId) ?? []) {
    const member: VoiceMember = patched(entry.member, { displayName: change.displayName, avatarUrl: change.avatarUrl, accentColor: change.accentColor });
    if (member === entry.member) continue;
    store.get(change.userId)!.set(key, { ...entry, member });
    changed = true;
  }
  return changed;
}

export function applyServerChange(servers: Server[], change: ServerChange): Server[] {
  return patchWhere(servers, (item) => item.id === change.serverId, { name: change.name, description: change.description, iconUrl: change.iconUrl, bannerUrl: change.bannerUrl, accentColor: change.accentColor });
}

/** Resync depois de uma queda do hub: só o perfil dos servidores já listados (canais, ordem e seleção ficam como estão). */
export function applyServerSnapshot(servers: Server[], snapshot: readonly Server[]): Server[] {
  return snapshot.reduce((current, item) => applyServerChange(current, { serverId: item.id, name: item.name, description: item.description ?? null, iconUrl: item.iconUrl ?? null, bannerUrl: item.bannerUrl ?? null, accentColor: item.accentColor ?? "#68806e" }), servers);
}

// Lógica pura de "Sair do servidor" — fora do workspace-client.tsx para ser
// testável sem React/DOM (ver tests/server-membership.test.mjs).
import type { Server } from "./types";

/** Só quem não é dono pode sair; o dono exclui o servidor (o backend responde 409 se tentar). */
export const canLeaveServer = (server: Pick<Server, "ownerId">, userId: string) => server.ownerId !== userId;

/** Depois de sair (ou excluir): tira o servidor da barra e escolhe o próximo servidor e a primeira sala dele. */
export function serversAfterRemoval<T extends Pick<Server, "id" | "channels">>(servers: readonly T[], removedId: string) {
  const remaining = servers.filter((item) => item.id !== removedId);
  const next = remaining[0] ?? null;
  return { remaining, nextServerId: next?.id ?? "", nextChannelId: next?.channels[0]?.id ?? "" };
}

/** A chamada ativa pertence ao servidor? Se sim, é preciso sair da voz antes de sair do servidor. */
export const serverHasChannel = (server: Pick<Server, "channels"> | undefined, channelId: string | null | undefined) =>
  Boolean(channelId && server?.channels.some((item) => item.id === channelId));

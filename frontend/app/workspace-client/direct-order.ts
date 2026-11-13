/* Ordem das conversas diretas (2026-11-12): a de mensagem mais recente primeiro, como no Fluxer. A base vem do backend
   (`lastMessageAt` em GET /api/direct, já ordenada); o aviso `direct_message` do hub de workspace sobe a conversa na
   hora, tanto para quem recebe quanto para quem enviou. Puro, para o teste executar (tests/direct-order.test.mjs). */
export type DirectOrderItem = { id: string; createdAt: string; lastMessageAt?: string | null };
export type DirectMessageEvent = { conversationId: string; messageId: string; userId: string; createdAt: string };

/** Hora da última atividade: a última mensagem ou, sem nenhuma, a criação da conversa (conversa nova aberta agora sobe). */
export function directActivityAt(item: DirectOrderItem): number {
  const at = Date.parse(item.lastMessageAt ?? item.createdAt);
  return Number.isFinite(at) ? at : 0;
}

/** Mais recente primeiro; empate pelo id para a ordem não pular entre renderizações. Não muda o array de entrada. */
export function sortDirectConversations<T extends DirectOrderItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => directActivityAt(b) - directActivityAt(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Registra uma mensagem nova na conversa. Devolve o MESMO array quando nada muda (conversa desconhecida ou evento
 *  atrasado, mais antigo que a última mensagem já conhecida): o setState não re-renderiza à toa. */
export function bumpDirectConversation<T extends DirectOrderItem>(items: T[], conversationId: string, at: string): T[] {
  const index = items.findIndex((item) => item.id === conversationId);
  if (index < 0 || !Number.isFinite(Date.parse(at))) return items;
  const current = items[index];
  if (current.lastMessageAt && Date.parse(current.lastMessageAt) >= Date.parse(at)) return items;
  const next = [...items];
  next[index] = { ...current, lastMessageAt: at };
  return next;
}

/** Valida o payload do evento `direct_message` (vem do socket: nunca confiar no formato). */
export function parseDirectMessageEvent(payload: unknown): DirectMessageEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const { conversationId, messageId, userId, createdAt } = payload as Record<string, unknown>;
  if (typeof conversationId !== "string" || typeof messageId !== "string" || typeof userId !== "string" || typeof createdAt !== "string") return null;
  return Number.isFinite(Date.parse(createdAt)) ? { conversationId, messageId, userId, createdAt } : null;
}

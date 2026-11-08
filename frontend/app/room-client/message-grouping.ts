/* Agrupamento de mensagens por autor: a primeira do grupo mostra avatar, nome e horário; as
   seguintes do mesmo autor ficam compactas (horário só no hover). Um grupo quebra na troca de
   autor, de dia, em resposta (que precisa do contexto visual) ou após uma pausa longa. */
export const MESSAGE_GROUP_WINDOW_MS = 7 * 60_000;

type GroupableMessage = { userId: string; createdAt: string; replyTo?: unknown };

function dayKey(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function startsMessageGroup(previous: GroupableMessage | undefined, item: GroupableMessage) {
  if (!previous || item.replyTo || previous.userId !== item.userId || dayKey(previous.createdAt) !== dayKey(item.createdAt)) return true;
  const gap = Date.parse(item.createdAt) - Date.parse(previous.createdAt);
  return !Number.isFinite(gap) || gap < 0 || gap >= MESSAGE_GROUP_WINDOW_MS;
}

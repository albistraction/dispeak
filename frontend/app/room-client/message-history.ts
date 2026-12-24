/** Histórico do chat: a consulta periódica traz só a página mais recente; as anteriores entram por cima, sob demanda. */

/** Mensagens por página (o LIMIT de GET …/messages no backend). */
export const MESSAGE_PAGE_SIZE = 100;

type HistoryMessage = { id: string; createdAt: string };

/** Junta a página mais recente ao que já estava carregado: dela para a frente vale o servidor (edição, reação e exclusão aparecem);
 *  o que é mais antigo que ela fica como estava. Página incompleta = a conversa inteira. */
export function mergeLatestPage<T extends HistoryMessage>(current: readonly T[], latest: T[]): T[] {
  if (latest.length < MESSAGE_PAGE_SIZE) return latest;
  const ids = new Set(latest.map((item) => item.id));
  const start = Date.parse(latest[0].createdAt);
  const older = current.filter((item) => !ids.has(item.id) && Date.parse(item.createdAt) <= start);
  return older.length ? [...older, ...latest] : latest;
}

/** Página anterior por cima da lista, sem repetir o que já está nela. */
export function prependOlderPage<T extends HistoryMessage>(current: readonly T[], older: readonly T[]): T[] {
  const ids = new Set(current.map((item) => item.id));
  return [...older.filter((item) => !ids.has(item.id)), ...current];
}

/** Mensagens realmente novas: as do fim, depois da última conhecida. Apagar uma mensagem faz uma antiga entrar no começo da página, e ela não é novidade. */
export function newestUnknownMessages<T extends HistoryMessage>(latest: readonly T[], known: ReadonlySet<string>): T[] {
  let index = latest.length;
  while (index > 0 && !known.has(latest[index - 1].id)) index -= 1;
  return latest.slice(index);
}

/** Endereço da página anterior à mensagem mais antiga carregada. */
export const olderPagePath = (endpoint: string, oldest: HistoryMessage) =>
  `${endpoint}?before=${encodeURIComponent(oldest.createdAt)}&beforeId=${oldest.id}`;

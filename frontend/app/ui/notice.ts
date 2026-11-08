// Avisos do app (toast): tipo, texto e duração. Puro — sem React — para o
// teste executar (tests/notice.test.mjs). Toda tela mostra avisos pelo mesmo
// <Toast> (app/ui/toast.tsx) com `useNotice`; quem chama ainda pode passar só
// o texto (setNotice("…")) e o tipo sai do próprio texto.
export type NoticeKind = "info" | "loading" | "success" | "warning" | "error";
export type NoticeAction = { label: string; onClick: () => void };
export type Notice = { kind: NoticeKind; title: string; description?: string; action?: NoticeAction };
export type NoticeInput = string | (Partial<Notice> & { title: string });

/** Quanto cada tipo fica na tela. "loading" fica até ser trocado/fechado (o teto só evita aviso preso). */
export const NOTICE_DURATION_MS: Record<NoticeKind, number> = { info: 4200, success: 4200, warning: 6000, error: 7000, loading: 20000 };

const ERROR = /^(não foi possível|não consegui|falha|erro\b)|\b(falhou|recusad[oa]|negad[oa]|travou|não pôde|não pode ser|inválid[oa]|não é suportad[oa])\b/i;
const WARNING = /\b(caiu|bloqueou|indisponível|instável|limite|demorando|sem conexão|não está mais disponível|use fones|cuidado)\b|^(aguarde|atenção)\b/i;
const SUCCESS = /\b(salv[oa]s?|enviad[oa]s?|copiad[oa]s?|aprovad[oa]|criad[oa]|removid[oa]|atualizad[oa]|publicad[oa]|conectad[oa]|restaurad[oa]|recuperad[oa])\b[^…]*$/i;

/** Tipo de um aviso só com texto: reticências no fim = carregando; depois erro, aviso, sucesso; senão informação. */
export function noticeKindFor(text: string): NoticeKind {
  const value = text.trim();
  if (/…$|\.\.\.$/.test(value) && !ERROR.test(value)) return "loading";
  if (ERROR.test(value)) return "error";
  if (WARNING.test(value)) return "warning";
  if (SUCCESS.test(value)) return "success";
  return "info";
}

/** Texto longo com mais de uma frase vira título (a primeira) + descrição (o resto), sem mudar uma palavra. */
export function splitNoticeText(text: string): { title: string; description?: string } {
  const value = text.trim();
  const match = value.length > 48 ? /^(.{12,}?[.!?])\s+(\S[\s\S]*)$/.exec(value) : null;
  return match ? { title: match[1], description: match[2] } : { title: value };
}

export function toNotice(input: NoticeInput): Notice | null {
  if (typeof input === "string") return input.trim() ? { kind: noticeKindFor(input), ...splitNoticeText(input) } : null;
  if (!input.title.trim()) return null;
  return { kind: input.kind ?? noticeKindFor(input.title), title: input.title.trim(), ...(input.description ? { description: input.description } : {}), ...(input.action ? { action: input.action } : {}) };
}

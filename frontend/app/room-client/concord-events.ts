// Últimos avisos "Concord:" do console (falha do SFU, queda para P2P, recuperação…) guardados em memória para o
// "Copiar diagnóstico": quem não consegue abrir o DevTools ainda manda o porquê junto. Só o texto do próprio
// app, com ids encurtados; nada sai do navegador sozinho. Testado em tests/concord-events.test.mjs.

export type ConcordEvent = { at: string; level: "warn" | "debug"; text: string };

export const CONCORD_EVENTS_LIMIT = 80;
const TEXT_LIMIT = 300;
const PREFIX = "Concord:";
const UUID = /\b([0-9a-f]{4})[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const LONG_HEX = /\b([0-9a-f]{4})[0-9a-f]{20,}\b/gi;

function describe(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (value === null || value === undefined || typeof value === "number" || typeof value === "boolean") return String(value);
  try { return JSON.stringify(value); } catch { return Object.prototype.toString.call(value); }
}

/** Uma linha do registro a partir dos argumentos do console; null quando não é aviso do app. */
export function concordEventFrom(level: ConcordEvent["level"], args: readonly unknown[], now = new Date()): ConcordEvent | null {
  if (typeof args[0] !== "string" || !args[0].startsWith(PREFIX)) return null;
  const text = args.map(describe).join(" ").slice(PREFIX.length).trim().replace(UUID, "$1…").replace(LONG_HEX, "$1…");
  return { at: now.toISOString().slice(11, 19), level, text: text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text };
}

const events: ConcordEvent[] = [];
let installed = false;

export function recordConcordEvent(event: ConcordEvent | null) {
  if (!event) return;
  events.push(event);
  if (events.length > CONCORD_EVENTS_LIMIT) events.splice(0, events.length - CONCORD_EVENTS_LIMIT);
}

export function concordEvents(): ConcordEvent[] { return [...events]; }

/** Passa a guardar os console.warn/console.debug "Concord:" (uma vez por página; o console continua igual). */
export function installConcordEventCapture(target: Pick<Console, "warn" | "debug"> = console) {
  if (installed) return;
  installed = true;
  for (const level of ["warn", "debug"] as const) {
    const original = target[level].bind(target);
    target[level] = (...args: unknown[]) => {
      try { recordConcordEvent(concordEventFrom(level, args)); } catch { /* o registro nunca derruba o console */ }
      original(...args);
    };
  }
}

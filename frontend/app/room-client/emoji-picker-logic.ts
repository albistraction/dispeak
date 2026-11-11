/* Lógica pura do seletor de emojis (complete-emoji-picker.tsx): categorias, busca sem acento, tons de pele,
   recentes e navegação por setas. Sem React e sem pacote de terceiros para poder rodar em teste de unidade. */

/** Entrada do `emojibase-data/pt/compact.json` (só os campos usados). */
export type RawEmoji = { unicode: string; label: string; hexcode: string; group?: number; order?: number; tags?: string[]; skins?: { unicode: string; hexcode: string }[] };
export type EmojiEntry = { unicode: string; label: string; slug: string; search: string; group: number; skins: string[][] };

/** Grupos do Unicode (0-9); o 2 são só componentes (tons e cabelo) e não entra. */
export const EMOJI_GROUPS = [
  { id: 0, label: "Carinhas e emoções" },
  { id: 1, label: "Pessoas e corpo" },
  { id: 3, label: "Animais e natureza" },
  { id: 4, label: "Comidas e bebidas" },
  { id: 5, label: "Viagens e lugares" },
  { id: 6, label: "Atividades" },
  { id: 7, label: "Objetos" },
  { id: 8, label: "Símbolos" },
  { id: 9, label: "Bandeiras" },
] as const;

export const SKIN_TONE_CODEPOINTS = ["1F3FB", "1F3FC", "1F3FD", "1F3FE", "1F3FF"] as const;
export const SKIN_TONE_LABELS = ["Padrão", "Pele clara", "Pele morena clara", "Pele morena", "Pele morena escura", "Pele escura"] as const;
export const RECENT_EMOJI_LIMIT = 27;

export function foldText(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** ":mão_acenando:" sem acento nem pontuação, para o rodapé de prévia. */
export function emojiSlug(label: string) {
  return foldText(label).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/** Variantes por tom (índice 0..4 = tons 1..5): cada tom guarda o emoji cujo código só usa aquele tom. */
function skinsByTone(raw: RawEmoji): string[][] {
  const tones: string[][] = [[], [], [], [], []];
  for (const skin of raw.skins ?? []) {
    const used = SKIN_TONE_CODEPOINTS.map((cp, index) => skin.hexcode.split("-").includes(cp) ? index : -1).filter((index) => index >= 0);
    if (used.length === 0) continue;
    const first = used[0];
    const uniform = skin.hexcode.split("-").filter((cp) => (SKIN_TONE_CODEPOINTS as readonly string[]).includes(cp)).every((cp) => cp === SKIN_TONE_CODEPOINTS[first]);
    if (uniform) tones[first].push(skin.unicode);
  }
  return tones;
}

export function buildEmojiEntries(rawList: RawEmoji[]): EmojiEntry[] {
  const entries: EmojiEntry[] = [];
  for (const raw of rawList) {
    if (raw.group === undefined || raw.group === 2) continue;
    entries.push({ unicode: raw.unicode, label: raw.label, slug: emojiSlug(raw.label), search: foldText([raw.label, ...(raw.tags ?? [])].join(" ")), group: raw.group, skins: skinsByTone(raw) });
  }
  return entries;
}

/** Emoji exibido para o tom escolhido (0 = padrão); sem variante cai no emoji base. */
export function emojiForTone(entry: EmojiEntry, tone: number) {
  return tone > 0 ? entry.skins[tone - 1]?.[0] ?? entry.unicode : entry.unicode;
}

/** Todas as palavras da busca precisam aparecer; quem começa pelo nome vem primeiro. */
export function searchEmojis(entries: EmojiEntry[], query: string) {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return entries;
  const matches = entries.filter((entry) => words.every((word) => entry.search.includes(word)));
  const rank = (entry: EmojiEntry) => foldText(entry.label).startsWith(words[0]) ? 0 : 1;
  return matches.map((entry, index) => ({ entry, index })).sort((a, b) => rank(a.entry) - rank(b.entry) || a.index - b.index).map((item) => item.entry);
}

export function parseRecentEmojis(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string" && item.length > 0).slice(0, RECENT_EMOJI_LIMIT) : [];
  } catch {
    return [];
  }
}

export function pushRecentEmoji(recent: string[], unicode: string) {
  return [unicode, ...recent.filter((item) => item !== unicode)].slice(0, RECENT_EMOJI_LIMIT);
}

export function gridColumns(width: number, cell = 48, minimum = 5) {
  return Math.max(minimum, Math.floor(width / cell));
}

/** Movimento das setas entre seções (cada uma com a sua grade): devolve [seção, índice] ou null se bateu no limite. */
export function moveInSections(lengths: number[], section: number, index: number, key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown", columns: number): [number, number] | null {
  const lastSection = lengths.length - 1;
  const nonEmptyBefore = (from: number) => { for (let s = from; s >= 0; s -= 1) if (lengths[s] > 0) return s; return -1; };
  const nonEmptyAfter = (from: number) => { for (let s = from; s <= lastSection; s += 1) if (lengths[s] > 0) return s; return -1; };
  if (key === "ArrowLeft") {
    if (index > 0) return [section, index - 1];
    const previous = nonEmptyBefore(section - 1);
    return previous < 0 ? null : [previous, lengths[previous] - 1];
  }
  if (key === "ArrowRight") {
    if (index < lengths[section] - 1) return [section, index + 1];
    const next = nonEmptyAfter(section + 1);
    return next < 0 ? null : [next, 0];
  }
  const column = index % columns;
  if (key === "ArrowDown") {
    if (index + columns < lengths[section]) return [section, index + columns];
    const next = nonEmptyAfter(section + 1);
    return next < 0 ? null : [next, Math.min(column, lengths[next] - 1)];
  }
  if (index - columns >= 0) return [section, index - columns];
  const previous = nonEmptyBefore(section - 1);
  if (previous < 0) return null;
  const lastRowStart = Math.floor((lengths[previous] - 1) / columns) * columns;
  return [previous, Math.min(lastRowStart + column, lengths[previous] - 1)];
}

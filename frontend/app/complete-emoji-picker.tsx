"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import twemoji from "@twemoji/api";
import compactPt from "emojibase-data/pt/compact.json";
import { RiBasketballFill, RiBearSmileFill, RiEmotionHappyFill, RiFlagFill, RiLightbulbFill, RiMapPinFill, RiRestaurantFill, RiSearchFill, RiShapesFill, RiTimeFill, RiUserFill } from "@remixicon/react";
import type { RemixiconComponentType } from "@remixicon/react";
import { TextInput } from "./ui";
import {
  EMOJI_GROUPS, SKIN_TONE_LABELS, buildEmojiEntries, emojiForTone, emojiSlug, gridColumns, moveInSections, parseRecentEmojis, pushRecentEmoji, searchEmojis,
  type EmojiEntry, type RawEmoji,
} from "./room-client/emoji-picker-logic";

export type EmojiSelection = { emoji: string; name: string };

export type CompleteEmojiPickerProps = {
  height?: number | string;
  onSelect(emoji: EmojiSelection): void;
  /** Esc dentro do seletor */
  onClose?(): void;
};

/* Tamanhos medidos no seletor de expressões do Fluxer (só geometria): coluna de categorias de 46, célula de 48 com o emoji a 83%,
   título de seção 14 em negrito, rodapé de prévia de 48 com o emoji a 32, botão de tom de pele de 24 e lista de tons de 192. */
const RECENT_KEY = "dispeak-emoji-recent";
const TONE_KEY = "dispeak-emoji-tone";
const ENTRIES: EmojiEntry[] = buildEmojiEntries(compactPt as unknown as RawEmoji[]);
const ENTRY_BY_UNICODE = new Map<string, EmojiEntry>();
for (const entry of ENTRIES) { ENTRY_BY_UNICODE.set(entry.unicode, entry); for (const tone of entry.skins) for (const skin of tone) ENTRY_BY_UNICODE.set(skin, entry); }

const GROUP_ICONS: Record<number, RemixiconComponentType> = { 0: RiEmotionHappyFill, 1: RiUserFill, 3: RiBearSmileFill, 4: RiRestaurantFill, 5: RiMapPinFill, 6: RiBasketballFill, 7: RiLightbulbFill, 8: RiShapesFill, 9: RiFlagFill };

type Cell = { unicode: string; label: string; slug: string };
type Section = { id: string; label: string; cells: Cell[] };

/* Gráfico Twemoji pelo código do emoji, na versão que o pacote @twemoji/api fixa (jsDelivr). */
function emojiUrl(unicode: string) {
  const stripped = unicode.includes("‍") ? unicode : unicode.replace(/️/g, "");
  return `${twemoji.base}svg/${twemoji.convert.toCodePoint(stripped)}.svg`;
}

function readStored(key: string) {
  if (typeof window === "undefined") return null;
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writeStored(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* sem armazenamento: o seletor segue sem lembrar */ }
}

/* Sem rede (ou bloqueio do CDN) o emoji nativo do sistema entra no lugar da imagem. */
const EmojiGlyph = memo(function EmojiGlyph({ unicode, label, className }: { unicode: string; label: string; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className={`grid place-items-center leading-none ${className}`} role="img" aria-label={label}>{unicode}</span>;
  return <img src={emojiUrl(unicode)} alt={label} loading="lazy" decoding="async" draggable={false} className={className} onError={() => setFailed(true)} />;
});

function cellFor(unicode: string): Cell {
  const entry = ENTRY_BY_UNICODE.get(unicode);
  return entry ? { unicode, label: entry.label, slug: entry.slug } : { unicode, label: unicode, slug: emojiSlug(unicode) };
}

export default function CompleteEmojiPicker({ height = "100%", onSelect, onClose }: CompleteEmojiPickerProps) {
  const [query, setQuery] = useState("");
  const [tone, setTone] = useState(() => { const saved = Number(readStored(TONE_KEY)); return Number.isInteger(saved) && saved >= 0 && saved <= 5 ? saved : 0; });
  const [toneOpen, setToneOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>(() => parseRecentEmojis(readStored(RECENT_KEY)));
  const [preview, setPreview] = useState<Cell | null>(null);
  const [activeSection, setActiveSection] = useState("");
  const [columns, setColumns] = useState(9);
  const [focusPos, setFocusPos] = useState<[number, number]>([0, 0]);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const measure = () => setColumns(gridColumns(scroller.clientWidth - 16));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  const sections = useMemo<Section[]>(() => {
    if (query.trim()) {
      return [{ id: "search", label: "Resultados", cells: searchEmojis(ENTRIES, query).map((entry) => ({ unicode: emojiForTone(entry, tone), label: entry.label, slug: entry.slug })) }];
    }
    const list: Section[] = [];
    if (recent.length) list.push({ id: "recent", label: "Recentes", cells: recent.map((unicode) => cellFor(unicode)) });
    for (const group of EMOJI_GROUPS) {
      list.push({ id: `g${group.id}`, label: group.label, cells: ENTRIES.filter((entry) => entry.group === group.id).map((entry) => ({ unicode: emojiForTone(entry, tone), label: entry.label, slug: entry.slug })) });
    }
    return list;
  }, [query, recent, tone]);

  const lengths = useMemo(() => sections.map((section) => section.cells.length), [sections]);

  const pick = useCallback((cell: Cell) => {
    setRecent((current) => {
      const next = pushRecentEmoji(current, cell.unicode);
      writeStored(RECENT_KEY, JSON.stringify(next));
      return next;
    });
    onSelect({ emoji: cell.unicode, name: cell.slug });
  }, [onSelect]);

  function focusCell(section: number, index: number) {
    setFocusPos([section, index]);
    const target = scrollerRef.current?.querySelector<HTMLElement>(`[data-s="${section}"][data-i="${index}"]`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }

  function handleGridKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-s]");
    if (!target) return;
    event.preventDefault();
    const next = moveInSections(lengths, Number(target.dataset.s), Number(target.dataset.i), event.key, columns);
    if (next) focusCell(next[0], next[1]);
    else if (event.key === "ArrowUp") searchRef.current?.focus();
  }

  function handleRootKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (toneOpen) { setToneOpen(false); return; }
    onClose?.();
  }

  function handleSearchKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    const firstSection = lengths.findIndex((length) => length > 0);
    if (firstSection < 0) return;
    if (event.key === "ArrowDown") { event.preventDefault(); focusCell(firstSection, 0); }
    if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); pick(sections[firstSection].cells[0]); }
  }

  function handleScroll() {
    const scroller = scrollerRef.current;
    if (!scroller || query.trim()) return;
    let current = sections[0]?.id ?? "";
    for (const section of sections) {
      const heading = scroller.querySelector<HTMLElement>(`[data-section="${section.id}"]`);
      if (heading && heading.offsetTop <= scroller.scrollTop + 8) current = section.id;
    }
    setActiveSection(current);
  }

  function jumpTo(id: string) {
    const heading = scrollerRef.current?.querySelector<HTMLElement>(`[data-section="${id}"]`);
    if (!heading || !scrollerRef.current) return;
    setQuery("");
    scrollerRef.current.scrollTo({ top: heading.offsetTop, behavior: "auto" });
    setActiveSection(id);
  }

  function changeTone(next: number) {
    setTone(next);
    setToneOpen(false);
    writeStored(TONE_KEY, String(next));
  }

  const navSections = sections.filter((section) => section.id !== "search");
  const toneSample = ENTRY_BY_UNICODE.get("👋");
  const rowStyle = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` };

  return <div className="complete-emoji-picker flex min-h-0 bg-white text-stone-900 dark:bg-stone-900 dark:text-stone-100" style={{ height }} role="presentation" onKeyDown={handleRootKey}>
    <nav className="flex w-[46px] shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-stone-200 bg-stone-50 py-2 dark:border-stone-800 dark:bg-stone-950" aria-label="Categorias de emoji">
      {navSections.map((section) => {
        const Icon = section.id === "recent" ? RiTimeFill : GROUP_ICONS[Number(section.id.slice(1))] ?? RiShapesFill;
        const active = (activeSection || navSections[0]?.id) === section.id;
        return <button key={section.id} type="button" className={`grid h-[26px] w-[26px] shrink-0 place-items-center rounded-md transition-colors focus-visible:outline-offset-0 ${active ? "bg-brand-500 text-white" : "text-stone-500 hover:bg-stone-200 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"}`} aria-label={section.label} data-tooltip={section.label} data-tooltip-side="right" aria-current={active ? "true" : undefined} onClick={() => jumpTo(section.id)}><Icon className="h-4 w-4" aria-hidden="true" /></button>;
      })}
    </nav>
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="relative flex shrink-0 items-center gap-2 border-b border-stone-200 p-3 dark:border-stone-800">
        <label className="relative min-w-0 flex-1"><RiSearchFill className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden="true" /><span className="sr-only">Buscar emoji</span><TextInput ref={searchRef} className="pl-8" type="search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={handleSearchKey} placeholder="Buscar emoji" autoComplete="off" spellCheck={false} /></label>
        <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-md hover:bg-stone-100 dark:hover:bg-stone-800" aria-label={`Tom de pele: ${SKIN_TONE_LABELS[tone]}`} aria-expanded={toneOpen} aria-haspopup="listbox" data-tooltip="Tom de pele" onClick={() => setToneOpen((open) => !open)}>
          {toneSample && <EmojiGlyph unicode={emojiForTone(toneSample, tone)} label="" className="h-6 w-6" />}
        </button>
        {toneOpen && toneSample && <ul className="absolute right-3 top-full z-30 mt-1 flex h-48 w-8 flex-col overflow-hidden rounded-md border border-stone-200 bg-white shadow-xl dark:border-stone-700 dark:bg-stone-900" role="listbox" aria-label="Tom de pele">
          {SKIN_TONE_LABELS.map((label, index) => <li key={label} role="option" aria-selected={index === tone}><button type="button" className={`grid h-8 w-8 place-items-center hover:bg-stone-100 dark:hover:bg-stone-800 ${index === tone ? "bg-stone-100 dark:bg-stone-800" : ""}`} aria-label={label} onClick={() => changeTone(index)}><EmojiGlyph unicode={emojiForTone(toneSample, index)} label="" className="h-6 w-6" /></button></li>)}
        </ul>}
      </div>
      <div ref={scrollerRef} className="thin-scroll relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2" role="presentation" onScroll={handleScroll} onKeyDown={handleGridKey}>
        {lengths.every((length) => length === 0)
          ? <div className="grid h-full place-items-center px-4 text-center text-sm text-stone-500 dark:text-stone-400">Nenhum emoji encontrado para “{query.trim()}”.</div>
          : sections.map((section, sectionIndex) => section.cells.length === 0 ? null : <section key={section.id} aria-label={section.label}>
            <h3 data-section={section.id} className="sticky top-0 z-10 bg-white pb-1 pt-3 text-sm font-bold leading-[1.2] text-stone-700 dark:bg-stone-900 dark:text-stone-200">{section.label}</h3>
            <div className="grid" style={rowStyle}>
              {section.cells.map((cell, index) => <button key={`${cell.unicode}-${index}`} type="button" data-s={sectionIndex} data-i={index} tabIndex={focusPos[0] === sectionIndex && focusPos[1] === index ? 0 : -1} className="grid aspect-square w-full scroll-mt-9 place-items-center rounded-md transition-colors hover:bg-stone-100 focus-visible:bg-stone-100 focus-visible:outline-offset-[-2px] dark:hover:bg-stone-700 dark:focus-visible:bg-stone-700" aria-label={cell.label} onMouseEnter={() => setPreview(cell)} onFocus={() => setPreview(cell)} onClick={() => pick(cell)}>
                <EmojiGlyph unicode={cell.unicode} label={cell.label} className="h-[83%] w-[83%] max-h-10 max-w-10" />
              </button>)}
            </div>
          </section>)}
      </div>
      <div className="flex h-12 shrink-0 items-center gap-2 border-t border-stone-200 px-4 dark:border-stone-800" aria-live="polite">
        {preview
          ? <><EmojiGlyph unicode={preview.unicode} label="" className="h-8 w-8 shrink-0" /><span className="min-w-0 truncate text-sm font-semibold text-stone-700 dark:text-stone-200">:{preview.slug}:</span></>
          : <span className="truncate text-sm text-stone-500 dark:text-stone-400">Passe o mouse sobre um emoji para ver o nome.</span>}
      </div>
    </div>
  </div>;
}

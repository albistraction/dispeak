"use client";

import { useState } from "react";
import { RiPlayFill } from "@remixicon/react";
import { displayedMediaUrl } from "./media-cdn";
import type { FilmesJrPlayback, FilmesJrTitle } from "./types";

export function CatalogArtwork({ sources, alt = "", className = "", eager = false }: { sources: Array<string | null | undefined>; alt?: string; className?: string; eager?: boolean }) {
  const candidates = [...new Set(sources.map((source) => source?.trim()).filter((source): source is string => Boolean(source)))];
  return <CatalogArtworkCandidate key={candidates.join("|")} candidates={candidates} alt={alt} className={className} eager={eager} />;
}

function CatalogArtworkCandidate({ candidates, alt, className, eager }: { candidates: string[]; alt: string; className: string; eager: boolean }) {
  const [candidateIndex, setCandidateIndex] = useState(0);
  const source = candidates[candidateIndex];
  if (!source) return <span className={`grid place-items-center bg-stone-200 text-stone-400 dark:bg-stone-800 dark:text-stone-500 ${className}`.trim()} aria-hidden="true"><RiPlayFill className="h-4 w-4" /></span>;
  return <img className={className} src={displayedMediaUrl(source)} alt={alt} loading={eager ? "eager" : "lazy"} onError={() => setCandidateIndex((index) => index + 1)} />;
}

export function catalogTitleYear(title: FilmesJrTitle) {
  const explicit = Number(title.year);
  if (Number.isInteger(explicit) && explicit >= 1888 && explicit <= new Date().getFullYear() + 2) return explicit;
  const match = title.name.match(/(?:\s[-–—]\s|\s*\()((?:19|20)\d{2})\)?$/);
  return match ? Number(match[1]) : null;
}

export function catalogTitleName(title: FilmesJrTitle) {
  const year = catalogTitleYear(title);
  return year ? title.name.replace(new RegExp(`(?:\\s[-–—]\\s|\\s*\\()${year}\\)?$`), "").trim() : title.name;
}

export function catalogTitleTags(title: FilmesJrTitle) {
  return [...(title.genres ?? []), ...(title.streamingProviders ?? [])]
    .map((value) => value.trim())
    .filter((value, index, values) => value.length > 1 && value !== "0" && values.indexOf(value) === index)
    .slice(0, 6);
}

export function catalogEpisodeName(playback: FilmesJrPlayback, index: number) {
  const candidate = playback.name?.trim() ?? "";
  if (!candidate || /^T\d+\s*E\d+$/i.test(candidate)) return `Episódio ${playback.episodeNumber ?? index + 1}`;
  return candidate;
}

export function catalogEpisodeCode(playback: FilmesJrPlayback) {
  if (playback.seasonNumber === null || playback.seasonNumber === undefined) return "Filme completo";
  return `T${String(playback.seasonNumber).padStart(2, "0")} · E${String(playback.episodeNumber ?? 0).padStart(2, "0")}`;
}

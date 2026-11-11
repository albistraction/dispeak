/* "Continuar de onde parou" do catálogo FilmesJr: qual episódio e minuto retomar quando a sala abre um título, e
   quando gravar o progresso de quem conduz a sessão. A posição é metadado de reprodução (episódio + segundos) guardado
   por sala no backend (/api/filmesjr/rooms/{roomId}/progress/{titleId}); o vídeo nunca passa pelo Dispeak. */

/** Grava no máximo a cada 15 s enquanto toca; pausa, troca de episódio, fim e saída gravam na hora. */
export const CATALOG_PROGRESS_SAVE_MS = 15_000;
/** Menos que isso do começo não vale "continuar": começa do zero (mas no episódio certo). */
export const CATALOG_RESUME_MIN_SECONDS = 30;
/** Acima de 95% da duração conta como assistido: filme recomeça, série vai para o próximo episódio. */
export const CATALOG_FINISHED_RATIO = 0.95;
/** Sem duração conhecida, faltar menos que isso para o fim também conta como assistido. */
export const CATALOG_FINISHED_TAIL_SECONDS = 90;

export type CatalogProgress = { titleId: string; seasonNumber?: number | null; episodeNumber?: number | null; positionSeconds: number; durationSeconds?: number | null; updatedAt?: string };
type PlaybackLike = { seasonNumber?: number | null; episodeNumber?: number | null; durationMinutes?: number | null };
export type CatalogResumePlan<T extends PlaybackLike> = { playback: T; positionSeconds: number; resumed: boolean; reason: "resume" | "next-episode" | "restart" | "start" };
export type CatalogSaveReason = "tick" | "pause" | "switch" | "ended" | "leave";

const sameEpisode = (playback: PlaybackLike, progress: Pick<CatalogProgress, "seasonNumber" | "episodeNumber">) =>
  (playback.seasonNumber ?? null) === (progress.seasonNumber ?? null) && (playback.episodeNumber ?? null) === (progress.episodeNumber ?? null);

/** Duração em segundos de um item do catálogo (o campo vem em minutos; valores acima de 6 h já estão em segundos). */
function playbackDurationSeconds(playback: PlaybackLike) {
  const minutes = playback.durationMinutes;
  if (!Number.isFinite(minutes) || !minutes || minutes <= 0) return 0;
  return minutes > 360 ? Math.round(minutes) : Math.round(minutes * 60);
}

/** Assistido até o fim? Usa a duração que o player mediu; sem ela, a do catálogo; sem nenhuma, nunca. */
export function catalogProgressFinished(positionSeconds: number, durationSeconds: number | null | undefined) {
  const duration = Number.isFinite(durationSeconds) && (durationSeconds ?? 0) > 0 ? durationSeconds as number : 0;
  if (!duration || !Number.isFinite(positionSeconds)) return false;
  return positionSeconds >= duration * CATALOG_FINISHED_RATIO || duration - positionSeconds <= Math.min(CATALOG_FINISHED_TAIL_SECONDS, duration * 0.1);
}

/** O que tocar ao abrir um título, dada a fila ordenada (temporada, episódio) e o progresso salvo da sala.
 *  - sem progresso (ou episódio que sumiu do catálogo): o primeiro item, do zero;
 *  - parou no meio: o mesmo episódio/filme na posição salva;
 *  - perto do fim: filme recomeça; série vai para o próximo episódio — no último, a série recomeça do primeiro. */
export function catalogResumePlan<T extends PlaybackLike>(ordered: readonly T[], progress: CatalogProgress | null | undefined): CatalogResumePlan<T> | null {
  const first = ordered[0];
  if (!first) return null;
  if (!progress) return { playback: first, positionSeconds: 0, resumed: false, reason: "start" };
  const index = ordered.findIndex((item) => sameEpisode(item, progress));
  // filme: um item só e progresso sem temporada/episódio, mesmo que o catálogo tenha numerado diferente
  const movieIndex = index < 0 && ordered.length === 1 ? 0 : index;
  if (movieIndex < 0) return { playback: first, positionSeconds: 0, resumed: false, reason: "start" };
  const current = ordered[movieIndex];
  const duration = progress.durationSeconds ?? playbackDurationSeconds(current);
  const position = Math.max(0, Number.isFinite(progress.positionSeconds) ? progress.positionSeconds : 0);
  if (catalogProgressFinished(position, duration)) {
    const next = ordered[movieIndex + 1];
    if (next) return { playback: next, positionSeconds: 0, resumed: false, reason: "next-episode" };
    return { playback: ordered.length > 1 ? first : current, positionSeconds: 0, resumed: false, reason: "restart" };
  }
  if (position < CATALOG_RESUME_MIN_SECONDS) return { playback: current, positionSeconds: 0, resumed: false, reason: "start" };
  return { playback: current, positionSeconds: Math.floor(position), resumed: true, reason: "resume" };
}

/** Tempo de relógio para a dica: 23:41 ou 1:02:05. */
export function formatResumePosition(totalSeconds: number) {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const hours = Math.floor(safe / 3600), minutes = Math.floor((safe % 3600) / 60), seconds = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** "T2:E5 · 23:41" na série; só "23:41" no filme. */
export function catalogResumeLabel(playback: PlaybackLike, positionSeconds: number, isSeries: boolean) {
  const time = formatResumePosition(positionSeconds);
  return isSeries ? `T${playback.seasonNumber ?? 1}:E${playback.episodeNumber ?? 1} · ${time}` : time;
}

/** Throttle da gravação: o tique periódico respeita 15 s desde a última; pausa/troca/fim/saída gravam sempre — mas
 *  nada com menos de 1 s de mídia (o player recém-aberto ainda está em 0 e apagaria o progresso bom). */
export function shouldSaveCatalogProgress(state: { lastSavedAt: number; now: number; reason: CatalogSaveReason; positionSeconds: number }) {
  if (!Number.isFinite(state.positionSeconds) || state.positionSeconds < 1) return false;
  if (state.reason !== "tick") return true;
  return state.now - state.lastSavedAt >= CATALOG_PROGRESS_SAVE_MS;
}

/** Corpo do PUT: episódio do item (nulo no filme), posição e a duração que o player conhece. */
export function catalogProgressBody(playback: PlaybackLike, positionSeconds: number, durationSeconds: number | null | undefined) {
  const duration = Number.isFinite(durationSeconds) && (durationSeconds ?? 0) > 0 ? Math.round((durationSeconds as number) * 10) / 10 : null;
  return { seasonNumber: playback.seasonNumber ?? null, episodeNumber: playback.episodeNumber ?? null, positionSeconds: Math.max(0, Math.round(positionSeconds * 10) / 10), durationSeconds: duration };
}

// Regras de sincronia da sessão de player por URL.
// Ficam fora do componente para poderem ser testadas sem navegador: é a
// aritmética que decide se o vídeo de alguém deve pular, acelerar ou ficar quieto.

export const SYNC_HEARTBEAT_MS = 2000;
// Abaixo disso a diferença é imperceptível e corrigir só geraria oscilação.
export const SYNC_SOFT_DRIFT_SECONDS = 0.3;
// Acima disso não dá para alcançar acelerando: tem que pular.
export const SYNC_HARD_DRIFT_SECONDS = 2;
// Teto de aceleração/desaceleração. Acima de 10% o áudio fica perceptivelmente
// alterado, o que é pior do que a dessincronia que se quer corrigir.
export const SYNC_MAX_RATE_ADJUST = 0.1;
// Quanto de aceleração aplicar por segundo de atraso.
export const SYNC_RATE_PER_SECOND = 0.05;

export type SyncCorrection =
  | { action: "seek"; to: number; playbackRate: 1 }
  | { action: "rate"; playbackRate: number }
  | { action: "none"; playbackRate: 1 };

export type CatalogPlaybackLike = {
  url: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  durationMinutes?: number | null;
};

// A API privada pode expor a mesma entrada mais de uma vez quando há duas
// fontes para o episódio. Para a fila, temporada+número identificam o capítulo;
// a URL só é identidade quando esses metadados não existem (filmes e legados).
export function catalogPlaybackKey(playback: CatalogPlaybackLike): string {
  if (playback.seasonNumber != null && playback.episodeNumber != null)
    return `episode:${playback.seasonNumber}:${playback.episodeNumber}`;
  return `url:${playback.url}`;
}

export function sameCatalogPlayback(left: CatalogPlaybackLike | null | undefined, right: CatalogPlaybackLike | null | undefined): boolean {
  return Boolean(left && right && catalogPlaybackKey(left) === catalogPlaybackKey(right));
}

export function normalizeCatalogPlaybacks<T extends CatalogPlaybackLike>(playbacks: readonly T[]): T[] {
  const seen = new Set<string>();
  return [...playbacks]
    .sort((left, right) =>
      (left.seasonNumber ?? 0) - (right.seasonNumber ?? 0)
      || (left.episodeNumber ?? 0) - (right.episodeNumber ?? 0))
    .filter((playback) => {
      const key = catalogPlaybackKey(playback);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// O provedor histórico chama o campo de `durationMinutes`, mas parte do acervo
// antigo guarda segundos (ex.: 1420 para ~24 min). Valores acima de seis horas
// são, portanto, tratados como segundos; os demais continuam sendo minutos.
export function catalogDurationSeconds(durationMinutes: number | null | undefined): number {
  if (!Number.isFinite(durationMinutes) || !durationMinutes || durationMinutes <= 0) return 0;
  return durationMinutes > 360 ? Math.round(durationMinutes) : Math.round(durationMinutes * 60);
}

export const SYNC_SOURCE_RETRY_MS = 30_000;

/** Página HTTPS não toca vídeo http://: o endereço seguro precisa ser descoberto antes de carregar. */
export function needsSecureSource(mediaUrl: string, pageProtocol: string): boolean {
  return pageProtocol === "https:" && mediaUrl.startsWith("http:");
}

/**
 * Erro do player: vale procurar o endereço seguro (link que redireciona, ou endereço temporário vencido no meio do filme)?
 * Uma busca a cada 30 s; se o endereço recém-descoberto também falha, o erro é definitivo.
 */
export function shouldResolveAfterError(lastResolvedAt: number, now: number): boolean {
  return now - lastResolvedAt >= SYNC_SOURCE_RETRY_MS;
}

// Um `sync_start` pode chegar novamente quando o datachannel é recriado. Se a
// sessão e a mídia são as mesmas, recarregar o elemento <video> o devolveria a
// 00:00 antes do próximo heartbeat.
export function shouldReloadSyncMedia(
  currentSessionId: string | undefined,
  currentMediaUrl: string | undefined,
  nextSessionId: string,
  nextMediaUrl: string,
): boolean {
  return currentSessionId !== nextSessionId || currentMediaUrl !== nextMediaUrl;
}

// Onde o condutor deveria estar agora, contando o tempo decorrido desde que a
// mensagem chegou. Usa só o relógio local de propósito: os relógios das máquinas
// não são confiáveis entre si, e o trânsito pelo datachannel é pequeno o bastante
// para não valer uma sincronização de relógio.
export function expectedPosition(reportedSeconds: number, paused: boolean, secondsSinceReceipt: number): number {
  const reported = Number.isFinite(reportedSeconds) && reportedSeconds > 0 ? reportedSeconds : 0;
  if (paused) return reported;
  const elapsed = Number.isFinite(secondsSinceReceipt) && secondsSinceReceipt > 0 ? secondsSinceReceipt : 0;
  return reported + elapsed;
}

export function correctionFor(expectedSeconds: number, actualSeconds: number): SyncCorrection {
  const expected = Number.isFinite(expectedSeconds) ? expectedSeconds : 0;
  const actual = Number.isFinite(actualSeconds) ? actualSeconds : 0;
  const drift = expected - actual;

  if (Math.abs(drift) > SYNC_HARD_DRIFT_SECONDS) return { action: "seek", to: Math.max(0, expected), playbackRate: 1 };
  if (Math.abs(drift) <= SYNC_SOFT_DRIFT_SECONDS) return { action: "none", playbackRate: 1 };

  const adjust = Math.max(-SYNC_MAX_RATE_ADJUST, Math.min(SYNC_MAX_RATE_ADJUST, drift * SYNC_RATE_PER_SECOND));
  return { action: "rate", playbackRate: Number((1 + adjust).toFixed(3)) };
}

export function normalizeMediaUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

// Aceita watch/short/embed/live e o encurtador youtu.be; devolve só o id de 11
// caracteres que a IFrame Player API do YouTube espera, ou null se não for um
// link de vídeo do YouTube reconhecível.
export function extractYouTubeVideoId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`); } catch { return null; }
  const host = url.hostname.replace(/^www\./i, "").toLowerCase();
  const idPattern = /^[\w-]{11}$/;
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return idPattern.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    if (url.pathname === "/watch") {
      const id = url.searchParams.get("v") ?? "";
      return idPattern.test(id) ? id : null;
    }
    const match = url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/);
    return match ? match[1] : null;
  }
  return null;
}

export function formatPosition(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

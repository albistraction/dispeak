/* Volume LOCAL do player do YouTube na sessão sincronizada. Quem não conduz assiste com `controls: 0` (o YouTube
   não mostra barra nem atalhos, para ninguém pausar/pular só para si), então o volume vem do controlador do Dispeak
   pela IFrame Player API (setVolume/mute/unMute). Só esta pessoa ouve a diferença: nada vai para a sala nem mexe na
   sincronia (play/pause/posição seguem as regras do condutor e da votação). Lembrado por navegador. */

export const YOUTUBE_VOLUME_STORAGE_KEY = "dispeak-youtube-volume";
export const YOUTUBE_UNMUTE_FLOOR = 0.1;

export type YoutubeVolume = { volume: number; muted: boolean };
export const DEFAULT_YOUTUBE_VOLUME: YoutubeVolume = { volume: 1, muted: false };

const tidy = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;

export function parseYoutubeVolume(raw: string | null): YoutubeVolume {
  if (!raw) return DEFAULT_YOUTUBE_VOLUME;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return DEFAULT_YOUTUBE_VOLUME;
    const { volume, muted } = parsed as Record<string, unknown>;
    if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1) return DEFAULT_YOUTUBE_VOLUME;
    return { volume: tidy(volume), muted: muted === true };
  } catch { return DEFAULT_YOUTUBE_VOLUME; }
}

export const serializeYoutubeVolume = (state: YoutubeVolume) => JSON.stringify({ volume: tidy(state.volume), muted: state.muted });

/** O que o slider mostra: mudo aparece como 0, sem perder o volume de antes. */
export const youtubeSliderValue = (state: YoutubeVolume) => state.muted ? 0 : state.volume;

/** Slider: 0 = mudo (guarda o volume de antes); qualquer outro valor desmuta nele. */
export function youtubeVolumeFromSlider(state: YoutubeVolume, value: number): YoutubeVolume {
  const next = tidy(value);
  return next === 0 ? { volume: state.volume, muted: true } : { volume: next, muted: false };
}

/** Alto-falante: alterna o mudo; desmutar nunca volta em 0 (no mínimo 10%). */
export function toggledYoutubeVolume(state: YoutubeVolume): YoutubeVolume {
  if (!state.muted && state.volume > 0) return { volume: state.volume, muted: true };
  return { volume: Math.max(YOUTUBE_UNMUTE_FLOOR, state.volume), muted: false };
}

/** Comando para a IFrame API: volume inteiro 0–100 e mudo (volume 0 também conta como mudo). */
export function youtubePlayerCommand(state: YoutubeVolume) {
  const volume = Math.round(tidy(state.volume) * 100);
  return { volume, muted: state.muted || volume === 0 };
}

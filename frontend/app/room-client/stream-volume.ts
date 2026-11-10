/* Volume local por transmissão: cada tela assistida tem o próprio volume (0–1), lembrado por pessoa+tipo
   (o id da transmissão muda a cada nova captura). Só o espectador ouve a diferença; nada sai do navegador. */

export const STREAM_VOLUMES_STORAGE_KEY = "dispeak-stream-volumes";
export const STREAM_VOLUMES_LIMIT = 64;
export const STREAM_VOLUME_STEP = 0.05;
export const STREAM_VOLUME_BIG_STEP = 0.1;
export const STREAM_VOLUME_UNMUTE_FLOOR = 0.1;

export type StreamVolumes = Readonly<Record<string, number>>;

export const clampVolume = (value: number) => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
/* duas casas: o slider anda de 5 em 5% e o valor salvo não acumula ruído de ponto flutuante */
const tidy = (value: number) => Math.round(clampVolume(value) * 100) / 100;

export function streamVolumeKey(source: { userId: string; kind: "screen" | "camera" }) { return `${source.kind}:${source.userId}`; }

export function parseStreamVolumes(raw: string | null): StreamVolumes {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const entries = Object.entries(parsed as Record<string, unknown>)
      .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0 && entry[1] <= 1 && entry[0].length > 0 && entry[0].length <= 128)
      .slice(-STREAM_VOLUMES_LIMIT);
    return Object.fromEntries(entries);
  } catch { return {}; }
}

export const serializeStreamVolumes = (volumes: StreamVolumes) => JSON.stringify(volumes);

/** Volume com que uma tela nova nasce. Vem do volume salvo do player de sessão ("dispeak-screen-volume"), mas
    mudo ali (filme mutado) não pode virar mudo para toda transmissão: 0, vazio ou lixo nascem em 100%. */
export function defaultStreamVolumeFrom(raw: string | null): number {
  const value = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  return Number.isFinite(value) && value > 0 && value <= 1 ? value : 1;
}

export function streamVolumeOf(volumes: StreamVolumes, key: string, fallback = 1) { const value = volumes[key]; return typeof value === "number" ? value : clampVolume(fallback); }

/** Grava o volume da chave por último (a mais recente fica no fim); acima do limite, descarta as mais antigas. */
export function withStreamVolume(volumes: StreamVolumes, key: string, value: number): StreamVolumes {
  const rest = Object.entries(volumes).filter(([existing]) => existing !== key);
  return Object.fromEntries([...rest, [key, tidy(value)] as [string, number]].slice(-STREAM_VOLUMES_LIMIT));
}

/** Botão de alto-falante: mudo guarda o volume de antes; desmutar volta a ele (nunca a 0, no mínimo 10%). */
export function toggledStreamVolume(current: number, remembered: number) {
  if (current > 0) return { volume: 0, remembered: current };
  return { volume: Math.max(STREAM_VOLUME_UNMUTE_FLOOR, tidy(remembered)), remembered };
}

/** Teclado do slider vertical (padrão WAI-ARIA de slider): ↑/→ sobem 5%, ↓/← descem, PageUp/PageDown 10%, Home/End 0 e 100%. */
export function volumeFromKey(key: string, current: number): number | null {
  switch (key) {
    case "ArrowUp": case "ArrowRight": return tidy(current + STREAM_VOLUME_STEP);
    case "ArrowDown": case "ArrowLeft": return tidy(current - STREAM_VOLUME_STEP);
    case "PageUp": return tidy(current + STREAM_VOLUME_BIG_STEP);
    case "PageDown": return tidy(current - STREAM_VOLUME_BIG_STEP);
    case "Home": return 0;
    case "End": return 1;
    default: return null;
  }
}

/** Ponteiro sobre a trilha vertical: base = 0%, topo = 100%, preso nas pontas. */
export function volumeFromPointer(clientY: number, track: { top: number; height: number }) {
  if (!(track.height > 0)) return 0;
  return tidy((track.top + track.height - clientY) / track.height);
}

export const volumePercent = (value: number) => Math.round(clampVolume(value) * 100);

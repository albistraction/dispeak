// Soundboard (MyInstants) como EVENTO, não como áudio misturado no microfone:
// quem clica manda `soundboard_play` pelo datachannel da malha P2P e cada
// participante toca o som localmente, no próprio AudioContext — por isso cada
// um controla volume e "Silenciar efeitos sonoros" só para si, e a grade sabe
// quem tocou (anel azul). Os bytes do MP3 continuam vindo pelo proxy de mídia
// já existente do backend; nenhum áudio da chamada passa pelo servidor. Fica
// fora do componente porque cache/decodificação/normalização são lógica pura,
// testável sem DOM real.

export function createSoundboardCache(): Map<string, AudioBuffer> {
  return new Map();
}

/** AudioBuffer é dado decodificado bruto — não amarrado ao `context` que o
 * decodificou, então o cache sobrevive a troca de contexto. Nunca
 * rebusca/redecodifica a mesma URL. */
export async function fetchAndDecodeSound(mp3Url: string, apiUrl: string, context: BaseAudioContext, cache: Map<string, AudioBuffer>, fetchImpl: typeof fetch = fetch): Promise<AudioBuffer> {
  const cached = cache.get(mp3Url);
  if (cached) return cached;
  // credentials: "include" — /api/media/proxy exige sessão autenticada (ver
  // chat-voice-note.tsx, mesmo padrão); sem isso o cookie cross-domain não vai.
  const response = await fetchImpl(`${apiUrl}/api/media/proxy?url=${encodeURIComponent(mp3Url)}`, { credentials: "include" });
  if (!response.ok) throw new Error("Som indisponível.");
  const arrayBuffer = await response.arrayBuffer();
  const buffer = await context.decodeAudioData(arrayBuffer);
  cache.set(mp3Url, buffer);
  return buffer;
}

/** Toca o som só na saída local de quem chamou (nunca na malha). Devolve a
 * duração em ms, ou 0 quando não tocou (volume zerado). */
export function playSoundboardBuffer(buffer: AudioBuffer, context: BaseAudioContext, volume: number, destination: AudioNode = context.destination): number {
  const level = Math.min(1, Math.max(0, volume));
  if (level <= 0) return 0;
  const source = context.createBufferSource();
  source.buffer = buffer;
  const gain = context.createGain();
  gain.gain.value = level;
  source.connect(gain);
  gain.connect(destination);
  source.onended = () => { gain.disconnect(); source.disconnect(); }; // AudioBufferSourceNode é de uso único
  source.start();
  return Math.round((buffer.duration || 0) * 1000);
}

/** Só aceita som do MyInstants vindo de outro participante — o datachannel é
 * de amigos, mas o proxy de mídia não deve virar busca arbitrária por eles. */
export function isSoundboardSoundUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "www.myinstants.com" || url.hostname === "myinstants.com");
  } catch { return false; }
}

/** Quanto tempo o anel azul fica no quadradinho: a duração do som, com piso
 * para cliques muito curtos e teto para áudio longo; sem duração, 2 s. */
export function soundboardRingMs(durationMs: unknown): number {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs <= 0) return 2_000;
  return Math.round(Math.min(15_000, Math.max(1_200, durationMs)));
}

/** Preferências locais do soundboard (o que EU ouço — nunca o que os outros ouvem). */
export const SOUNDBOARD_PREFS_KEY = "concord-soundboard";
export type SoundboardPrefs = { volume: number; muted: boolean };
export const DEFAULT_SOUNDBOARD_PREFS: SoundboardPrefs = { volume: 0.7, muted: false };

export function normalizeSoundboardPrefs(value: unknown): SoundboardPrefs {
  if (!value || typeof value !== "object") return { ...DEFAULT_SOUNDBOARD_PREFS };
  const raw = value as Record<string, unknown>;
  const volume = typeof raw.volume === "number" && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : DEFAULT_SOUNDBOARD_PREFS.volume;
  return { volume, muted: raw.muted === true };
}

export function readSoundboardPrefs(): SoundboardPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_SOUNDBOARD_PREFS };
  try { return normalizeSoundboardPrefs(JSON.parse(localStorage.getItem(SOUNDBOARD_PREFS_KEY) ?? "null")); } catch { return { ...DEFAULT_SOUNDBOARD_PREFS }; }
}

export function writeSoundboardPrefs(prefs: SoundboardPrefs) {
  try { localStorage.setItem(SOUNDBOARD_PREFS_KEY, JSON.stringify(prefs)); } catch { /* armazenamento indisponível: vale só nesta sessão */ }
}

// Mistura de sons do soundboard (MyInstants) no MESMO destino que já recebe a
// cadeia de supressão de ruído do microfone (ver VoiceSuppressorHandle em
// ./types) — o som sai pela mesma RTCRtpSender da voz, não por uma track
// separada. Fica fora do componente porque decodeAudioData/cache são lógica
// pura, testável sem DOM real.
import type { VoiceSuppressorHandle } from "./types";

export function createSoundboardCache(): Map<string, AudioBuffer> {
  return new Map();
}

/** AudioBuffer é dado decodificado bruto — não amarrado ao `context` que o
 * decodificou, então o cache sobrevive a troca de perfil/microfone (que
 * recria o AudioContext do zero). Nunca rebusca/redecodifica a mesma URL. */
export async function fetchAndDecodeSound(mp3Url: string, apiUrl: string, context: AudioContext, cache: Map<string, AudioBuffer>, fetchImpl: typeof fetch = fetch): Promise<AudioBuffer> {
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

/** `suppressor` é lido pelo chamador NO MOMENTO do clique (nunca cacheado) —
 * createVoiceSuppressor recria context/destination do zero a cada troca de
 * perfil/microfone/sala. `null` é o fallback nativo do navegador, sem grafo
 * Web Audio: não há como misturar no mic, então devolve false sem lançar. */
export function playSoundboardSound(buffer: AudioBuffer, suppressor: VoiceSuppressorHandle | null, volume = 0.7): boolean {
  if (!suppressor) return false;
  const ctx = suppressor.context;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = volume;
  source.connect(gain);
  gain.connect(suppressor.destination); // malha WebRTC — todo mundo na chamada ouve
  gain.connect(ctx.destination); // saída de hardware local — quem clicou também ouve
  source.onended = () => { gain.disconnect(); source.disconnect(); }; // AudioBufferSourceNode é de uso único
  source.start();
  return true;
}

/* Sons da interface (2026-11-12, refeitos): todos sintetizados aqui pelo Web Audio, nenhum arquivo de som. Uma família
   só — timbre de madeira/kalimba (seno ou triângulo, ataque curto, decaimento natural, filtro passa-baixa e um parcial
   suave por cima), notas da mesma escala de Ré maior pentatônica — para soar quente e discreto, sem bipe nem chiptune.
   Regra de silhueta: o que começa sobe (entrar, ativar, transmitir), o que termina desce (sair, mutar, parar); eventos
   dos outros são mais curtos e baixos que os meus; mensagem é leve, menção tem uma nota repetida para chamar atenção. */
export type UiSound =
  | "message" | "message-direct" | "mention"
  | "voice-enter" | "voice-leave" | "user-join" | "user-leave"
  | "mic-mute" | "mic-unmute" | "audio-mute" | "audio-unmute"
  | "stream-start" | "stream-stop" | "viewer-join" | "viewer-leave"
  | "call-connected" | "call-disconnected" | "call-ring" | "call-outgoing"
  | "bug-scurry" | "bug-squash" | "bug-unsquash";
/** [frequência em Hz, atraso em s, duração em s, ganho relativo opcional (1 = volume do perfil)] */
type UiTone = [frequency: number, delay: number, duration: number, gain?: number];
/** `partial`: múltiplo da fundamental tocado baixinho junto (2 = oitava, ~3 = brilho de madeira); `cutoff`: passa-baixa em Hz. */
export type UiSoundProfile = { tones: UiTone[]; wave: OscillatorType; volume: number; partial?: number; partialGain?: number; cutoff?: number };

// Ré maior pentatônica (Ré, Mi, Fá#, Lá, Si) em três oitavas: todos os sons combinam entre si quando se sobrepõem.
const D3 = 146.83, A3 = 220, B3 = 246.94;
const D4 = 293.66, E4 = 329.63, FS4 = 369.99, A4 = 440, B4 = 493.88;
const D5 = 587.33, E5 = 659.25, FS5 = 739.99, A5 = 880;

export const UI_SOUND_PROFILES: Record<UiSound, UiSoundProfile> = {
  // Mensagem num canal: duas notas leves em quarta, o som mais discreto do conjunto.
  "message": { tones: [[A4, 0, 0.16], [D5, 0.075, 0.24]], wave: "sine", volume: 0.05, partial: 3, partialGain: 0.12, cutoff: 2600 },
  // Mensagem direta: três notas, um pouco mais calorosa — é alguém falando só com você.
  "message-direct": { tones: [[FS4, 0, 0.14], [A4, 0.07, 0.14], [D5, 0.14, 0.3]], wave: "sine", volume: 0.055, partial: 3, partialGain: 0.14, cutoff: 2600 },
  // Menção: nota repetida e um salto, com brilho de sino — chama atenção sem ser alarme.
  "mention": { tones: [[E5, 0, 0.12], [E5, 0.11, 0.12, 0.8], [A5, 0.22, 0.36]], wave: "sine", volume: 0.05, partial: 2, partialGain: 0.18, cutoff: 3200 },
  // Eu entrei na voz: três notas subindo, claras. Eu saí: três descendo, mais graves e com cauda longa.
  "voice-enter": { tones: [[D4, 0, 0.12], [FS4, 0.07, 0.12], [A4, 0.14, 0.28]], wave: "sine", volume: 0.06, partial: 2, partialGain: 0.1, cutoff: 2200 },
  "voice-leave": { tones: [[A4, 0, 0.12], [FS4, 0.08, 0.14], [D4, 0.17, 0.4]], wave: "triangle", volume: 0.055, partial: 2, partialGain: 0.08, cutoff: 1500 },
  // Outra pessoa entrou/saiu: duas notas, mais curtas e baixas que as minhas.
  "user-join": { tones: [[A4, 0, 0.1], [E5, 0.065, 0.2]], wave: "sine", volume: 0.042, partial: 3, partialGain: 0.1, cutoff: 2200 },
  "user-leave": { tones: [[E5, 0, 0.1], [A4, 0.065, 0.26]], wave: "triangle", volume: 0.04, cutoff: 1500 },
  // Microfone: mutar desce, ativar sobe — um "toque" curto de madeira.
  "mic-mute": { tones: [[A4, 0, 0.07], [E4, 0.05, 0.14]], wave: "triangle", volume: 0.05, cutoff: 1600 },
  "mic-unmute": { tones: [[E4, 0, 0.07], [A4, 0.05, 0.14]], wave: "triangle", volume: 0.05, cutoff: 1800 },
  // Ensurdecer: o mesmo gesto do microfone, uma quinta mais grave e mais longo (afeta tudo o que você ouve).
  "audio-mute": { tones: [[D4, 0, 0.08], [A3, 0.06, 0.22]], wave: "triangle", volume: 0.055, cutoff: 1300 },
  "audio-unmute": { tones: [[A3, 0, 0.08], [D4, 0.06, 0.22]], wave: "triangle", volume: 0.055, cutoff: 1500 },
  // Transmissão: arpejo de quatro notas subindo ao começar, três descendo ao parar.
  "stream-start": { tones: [[D4, 0, 0.1], [A4, 0.065, 0.1], [D5, 0.13, 0.12], [FS5, 0.195, 0.34]], wave: "sine", volume: 0.048, partial: 2, partialGain: 0.12, cutoff: 2800 },
  "stream-stop": { tones: [[D5, 0, 0.1], [A4, 0.07, 0.12], [D4, 0.14, 0.34]], wave: "triangle", volume: 0.048, cutoff: 1600 },
  // Alguém começou/parou de assistir a sua tela: um "olá" curtinho e baixo, para não atrapalhar quem transmite.
  "viewer-join": { tones: [[B4, 0, 0.09], [FS5, 0.06, 0.22]], wave: "sine", volume: 0.036, partial: 2, partialGain: 0.1, cutoff: 2600 },
  "viewer-leave": { tones: [[FS5, 0, 0.09], [B4, 0.06, 0.22]], wave: "sine", volume: 0.032, cutoff: 2000 },
  // Chamada conectada: acorde que floresce (notas quase juntas). Caiu: queda lenta até o grave.
  "call-connected": { tones: [[D4, 0, 0.42], [FS4, 0.035, 0.42], [A4, 0.07, 0.5], [D5, 0.105, 0.56, 0.7]], wave: "sine", volume: 0.042, partial: 2, partialGain: 0.08, cutoff: 2200 },
  "call-disconnected": { tones: [[A4, 0, 0.16], [E4, 0.1, 0.18], [B3, 0.2, 0.22], [D3, 0.3, 0.5]], wave: "triangle", volume: 0.05, cutoff: 1200 },
  // Ligação recebida: dois acordes batidos de kalimba, repetidos pelo workspace a cada 3,2 s.
  "call-ring": { tones: [[D4, 0, 0.5], [A4, 0, 0.5, 0.8], [FS4, 0.32, 0.5], [D5, 0.32, 0.6, 0.8], [A4, 0.9, 0.5], [E5, 0.9, 0.7, 0.8]], wave: "triangle", volume: 0.05, partial: 3, partialGain: 0.12, cutoff: 2400 },
  // Quem liga ouve um pulso suave e abafado, diferente da campainha de quem recebe.
  "call-outgoing": { tones: [[A3, 0, 0.7], [E4, 0, 0.7, 0.7], [A3, 1.1, 0.7], [E4, 1.1, 0.7, 0.7]], wave: "sine", volume: 0.045, cutoff: 900 },
  // Easter egg do "Reportar bug" (app/bug-report.tsx): corridinha de pernas curtas, achatamento e volta — mesma família
  // (triângulo filtrado), só mais rápida e brincalhona.
  "bug-scurry": { tones: [[E5, 0, 0.04], [B4, 0.045, 0.04], [FS5, 0.09, 0.04], [A4, 0.135, 0.04], [E5, 0.18, 0.04], [B4, 0.225, 0.05]], wave: "triangle", volume: 0.04, cutoff: 2400 },
  "bug-squash": { tones: [[A5, 0, 0.07], [FS5, 0.045, 0.07], [D5, 0.09, 0.08], [A4, 0.14, 0.09], [FS4, 0.2, 0.12], [D4, 0.27, 0.2]], wave: "triangle", volume: 0.045, cutoff: 2000 },
  "bug-unsquash": { tones: [[D4, 0, 0.1], [FS4, 0.07, 0.09], [A4, 0.14, 0.08], [D5, 0.2, 0.07], [FS5, 0.25, 0.06], [A5, 0.3, 0.06], [D5 * 2, 0.34, 0.08]], wave: "triangle", volume: 0.042, partial: 2, partialGain: 0.1, cutoff: 3000 },
};

/** Duração total de um perfil (última nota terminando), em segundos. */
export function uiSoundLength(profile: UiSoundProfile): number {
  return Math.max(...profile.tones.map(([, delay, duration]) => delay + duration));
}

/** Som da mudança de fase da voz (VoicePhase de room-client/call-connection-state.ts). Caiu de verdade (estava conectada
 *  e foi para recuperando/offline) = "call-disconnected"; voltou de uma queda = "call-connected". A primeira conexão só
 *  toca na ligação privada (é o "atendeu"): na sala de voz o "voice-enter" já tocou no clique. "degraded" (um par com
 *  problema) não é queda: silêncio. */
export function callConnectionSound(previous: string, next: string, privateCall: boolean): UiSound | null {
  if (previous === next) return null;
  const dropped = next === "recovering" || next === "offline-retrying";
  if ((previous === "connected" || previous === "degraded") && dropped) return "call-disconnected";
  if (next === "connected" && (previous === "recovering" || previous === "offline-retrying")) return "call-connected";
  if (next === "connected" && previous === "connecting" && privateCall) return "call-connected";
  return null;
}

let sharedContext: AudioContext | null = null;
// Saída escolhida pelo usuário (app/audio-output.ts, ligado por configureUiSoundsOutput no workspace — injetado, não
// importado, para este módulo continuar executável sozinho no teste): os sons tocam no mesmo fone/alto-falante da chamada.
type UiSoundsOutput = { node: AudioNode; dispose(): void };
let routeOutput: ((context: AudioContext) => UiSoundsOutput) | null = null;
let sharedOutput: UiSoundsOutput | null = null;

export function configureUiSoundsOutput(route: (context: AudioContext) => UiSoundsOutput) {
  routeOutput = route;
  sharedOutput?.dispose();
  sharedOutput = sharedContext && sharedContext.state !== "closed" ? route(sharedContext) : null;
}

// Volume por som (Configurações → Notificações, app-preferences.ts), injetado pelo workspace pelo mesmo motivo da saída.
let soundGain: (sound: UiSound) => number = () => 1;
export function configureUiSoundsGain(gain: (sound: UiSound) => number) { soundGain = gain; }

export function primeUiSounds() {
  if (typeof window === "undefined") return null;
  try {
    if (!sharedContext || sharedContext.state === "closed") { sharedOutput?.dispose(); sharedContext = new AudioContext(); sharedOutput = routeOutput ? routeOutput(sharedContext) : null; }
    if (sharedContext.state === "suspended") void sharedContext.resume();
    return sharedContext;
  } catch {
    return null;
  }
}

/** Uma voz (oscilador → envelope) ligada ao filtro do som; some sozinha ao terminar. */
function strike(context: AudioContext, target: AudioNode, wave: OscillatorType, frequency: number, start: number, duration: number, peak: number) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const end = start + duration;
  oscillator.type = wave;
  oscillator.frequency.setValueAtTime(frequency, start);
  // ataque de 8 ms (sem clique) e decaimento exponencial até o fim: o "pluck" de madeira/kalimba
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  oscillator.connect(gain).connect(target);
  oscillator.start(start);
  oscillator.stop(end + 0.02);
  oscillator.addEventListener("ended", () => { oscillator.disconnect(); gain.disconnect(); }, { once: true });
}

export function playUiSound(sound: UiSound) {
  // Configurações → Notificações: som desligado não toca; o volume geral escala o pico de cada nota
  const level = soundGain(sound);
  if (level <= 0) return;
  const context = primeUiSounds();
  if (!context) return;

  const profile = UI_SOUND_PROFILES[sound];
  const startAt = context.currentTime + 0.015;
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = profile.cutoff ?? 2400;
  filter.Q.value = 0.5;
  filter.connect(sharedOutput?.node ?? context.destination);
  for (const [frequency, delay, duration, gain = 1] of profile.tones) {
    const peak = profile.volume * level * gain;
    strike(context, filter, profile.wave, frequency, startAt + delay, duration, peak);
    // parcial: mais baixo e com metade da duração, como o brilho de uma lâmina de kalimba que morre antes da nota
    if (profile.partial) strike(context, filter, "sine", frequency * profile.partial, startAt + delay, duration * 0.5, peak * (profile.partialGain ?? 0.1));
  }
  window.setTimeout(() => filter.disconnect(), (uiSoundLength(profile) + 0.2) * 1000);
}

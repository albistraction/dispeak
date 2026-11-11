export type UiSound = "voice-enter" | "voice-leave" | "stream-start" | "mic-mute" | "mic-unmute" | "audio-mute" | "audio-unmute" | "call-ring" | "call-outgoing" | "message" | "bug-scurry" | "bug-squash" | "bug-unsquash";
type UiTone = [frequency: number, delay: number, duration: number];
type UiSoundProfile = { tones: UiTone[]; wave: OscillatorType; volume: number };

export const UI_SOUND_PROFILES: Record<UiSound, UiSoundProfile> = {
  // Entrada: três notas curtas, claras e sempre ascendentes.
  "voice-enter": { tones: [[523.25, 0, 0.07], [659.25, 0.055, 0.085], [783.99, 0.12, 0.16]], wave: "sine", volume: 0.052 },
  // Saída: queda mais grave, triangular e com uma cauda longa. Não compartilha
  // a mesma silhueta sonora da entrada, então funciona mesmo sem olhar a tela.
  "voice-leave": { tones: [[392, 0, 0.08], [293.66, 0.075, 0.11], [196, 0.165, 0.2]], wave: "triangle", volume: 0.055 },
  "stream-start": { tones: [[329.63, 0, 0.07], [440, 0.065, 0.08], [659.25, 0.135, 0.16]], wave: "triangle", volume: 0.045 },
  "mic-mute": { tones: [[329.63, 0, 0.065], [220, 0.055, 0.1]], wave: "sine", volume: 0.045 },
  "mic-unmute": { tones: [[220, 0, 0.065], [329.63, 0.055, 0.1]], wave: "sine", volume: 0.045 },
  "audio-mute": { tones: [[246.94, 0, 0.07], [164.81, 0.06, 0.12]], wave: "sine", volume: 0.045 },
  "audio-unmute": { tones: [[164.81, 0, 0.07], [246.94, 0.06, 0.12]], wave: "sine", volume: 0.045 },
  // Mensagem: um toque curto e discreto, diferente dos eventos de voz.
  "message": { tones: [[587.33, 0, 0.055], [783.99, 0.052, 0.11]], wave: "sine", volume: 0.032 },
  // Campainha eletromecânica: duas frequências simultâneas, duas batidas.
  "call-ring": { tones: [[420, 0, 0.82], [500, 0, 0.82], [420, 1.05, 0.82], [500, 1.05, 0.82]], wave: "square", volume: 0.022 },
  // Retorno ouvido por quem ligou, mais abafado que a campainha recebida.
  "call-outgoing": { tones: [[440, 0, 0.72], [480, 0, 0.72], [440, 1.02, 0.72], [480, 1.02, 0.72]], wave: "sine", volume: 0.032 },
  // Easter egg do botão "Reportar bug" (app/bug-report.tsx): corridinha de
  // pernas curtas — vários blipes curtos e alternados, tocado nas fases 1 e 4
  // (ida e volta) da animação de fechamento do modal.
  "bug-scurry": { tones: [[920, 0, 0.035], [640, 0.045, 0.035], [980, 0.09, 0.035], [600, 0.135, 0.035], [940, 0.18, 0.035], [660, 0.225, 0.04]], wave: "square", volume: 0.026 },
  // Sweep descendente curto e seco — o "splat" do achatamento. Toca no
  // instante do impacto (ver animate-bug-squash em globals.css).
  "bug-squash": { tones: [[1200, 0, 0.07], [900, 0.045, 0.07], [650, 0.09, 0.08], [440, 0.14, 0.09], [280, 0.2, 0.12], [160, 0.27, 0.18]], wave: "sawtooth", volume: 0.03 },
  // Sweep ascendente com um "pop" final agudo — o inseto se desachatando e
  // voltando à forma, antes de correr de volta pro botão.
  "bug-unsquash": { tones: [[160, 0, 0.1], [280, 0.07, 0.09], [440, 0.14, 0.08], [650, 0.2, 0.07], [900, 0.25, 0.06], [1300, 0.3, 0.05], [1760, 0.34, 0.06]], wave: "sawtooth", volume: 0.03 },
};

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

export function playUiSound(sound: UiSound) {
  // Configurações → Notificações: grupo desligado não toca; o volume geral escala o pico de cada tom
  const level = soundGain(sound);
  if (level <= 0) return;
  const context = primeUiSounds();
  if (!context) return;

  const profile = UI_SOUND_PROFILES[sound];

  const startAt = context.currentTime + 0.015;
  for (const [frequency, delay, duration] of profile.tones) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const toneStart = startAt + delay;
    const toneEnd = toneStart + duration;

    oscillator.type = profile.wave;
    oscillator.frequency.setValueAtTime(frequency, toneStart);
    gain.gain.setValueAtTime(0.0001, toneStart);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, profile.volume * level), toneStart + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, toneEnd);
    oscillator.connect(gain).connect(sharedOutput?.node ?? context.destination);
    oscillator.start(toneStart);
    oscillator.stop(toneEnd + 0.01);
    oscillator.addEventListener("ended", () => { oscillator.disconnect(); gain.disconnect(); }, { once: true });
  }
}

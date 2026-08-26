export type UiSound = "voice-enter" | "voice-leave" | "stream-start" | "mic-mute" | "mic-unmute" | "audio-mute" | "audio-unmute";

let sharedContext: AudioContext | null = null;

export function primeUiSounds() {
  if (typeof window === "undefined") return null;
  try {
    if (!sharedContext || sharedContext.state === "closed") sharedContext = new AudioContext();
    if (sharedContext.state === "suspended") void sharedContext.resume();
    return sharedContext;
  } catch {
    return null;
  }
}

export function playUiSound(sound: UiSound) {
  const context = primeUiSounds();
  if (!context) return;

  const patterns: Record<UiSound, Array<[frequency: number, delay: number, duration: number]>> = {
    "voice-enter": [[392, 0, 0.09], [587.33, 0.075, 0.14]],
    "voice-leave": [[523.25, 0, 0.09], [329.63, 0.075, 0.15]],
    "stream-start": [[329.63, 0, 0.07], [440, 0.065, 0.08], [659.25, 0.135, 0.16]],
    "mic-mute": [[329.63, 0, 0.065], [220, 0.055, 0.1]],
    "mic-unmute": [[220, 0, 0.065], [329.63, 0.055, 0.1]],
    "audio-mute": [[246.94, 0, 0.07], [164.81, 0.06, 0.12]],
    "audio-unmute": [[164.81, 0, 0.07], [246.94, 0.06, 0.12]],
  };

  const startAt = context.currentTime + 0.015;
  for (const [frequency, delay, duration] of patterns[sound]) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const toneStart = startAt + delay;
    const toneEnd = toneStart + duration;

    oscillator.type = sound === "stream-start" ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(frequency, toneStart);
    gain.gain.setValueAtTime(0.0001, toneStart);
    gain.gain.exponentialRampToValueAtTime(0.045, toneStart + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, toneEnd);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(toneStart);
    oscillator.stop(toneEnd + 0.01);
    oscillator.addEventListener("ended", () => { oscillator.disconnect(); gain.disconnect(); }, { once: true });
  }
}

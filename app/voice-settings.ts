export type NoiseSuppressionProfile = "light" | "balanced" | "strong";
export type NoiseGateLevel = "gentle" | "medium" | "aggressive";

export type VoiceSettings = {
  noiseSuppression: NoiseSuppressionProfile;
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseGate: NoiseGateLevel;
};

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  noiseSuppression: "balanced",
  echoCancellation: true,
  autoGainControl: true,
  noiseGate: "medium",
};

export const STRONG_GATE_THRESHOLD_DB: Record<NoiseGateLevel, number> = {
  gentle: -55,
  medium: -48,
  aggressive: -42,
};

export function normalizeVoiceSettings(value: unknown): VoiceSettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_VOICE_SETTINGS };
  const raw = value as Partial<VoiceSettings>;
  const noiseSuppression = raw.noiseSuppression === "light" || raw.noiseSuppression === "balanced" || raw.noiseSuppression === "strong"
    ? raw.noiseSuppression
    : DEFAULT_VOICE_SETTINGS.noiseSuppression;
  const noiseGate = raw.noiseGate === "gentle" || raw.noiseGate === "medium" || raw.noiseGate === "aggressive"
    ? raw.noiseGate
    : DEFAULT_VOICE_SETTINGS.noiseGate;
  return {
    noiseSuppression,
    noiseGate,
    echoCancellation: typeof raw.echoCancellation === "boolean" ? raw.echoCancellation : DEFAULT_VOICE_SETTINGS.echoCancellation,
    autoGainControl: typeof raw.autoGainControl === "boolean" ? raw.autoGainControl : DEFAULT_VOICE_SETTINGS.autoGainControl,
  };
}

export function usesRnnoise(profile: NoiseSuppressionProfile) {
  return profile !== "light";
}

export function usesNativeNoiseSuppression(profile: NoiseSuppressionProfile) {
  return profile !== "balanced";
}

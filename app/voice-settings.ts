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

// Timbre do microfone, pensado para soar mais parecido com o processamento
// "cheio" do Discord/Krisp: corta rumble e o "boom" de proximidade (grave
// excessivo, sensação de voz colada na nuca) sem afinar a voz, e dá um pouco
// de nitidez. Roda para todos os perfis de supressão, não só o forte.
export const MIC_HIGHPASS_HZ = 90;
export const MIC_HIGHPASS_Q = 0.7;
export const MIC_PROXIMITY_CUT_HZ = 220;
export const MIC_PROXIMITY_CUT_DB = -3;
export const MIC_PROXIMITY_CUT_Q = 1;
export const MIC_PRESENCE_HZ = 4000;
export const MIC_PRESENCE_DB = 2.5;
export const MIC_PRESENCE_Q = 1;

// O padrão do navegador para Opus de voz mono fica bem abaixo disso e soa fino
// e comprimido perto do que o Discord entrega numa chamada normal.
export const MIC_MAX_BITRATE_BPS = 64000;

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

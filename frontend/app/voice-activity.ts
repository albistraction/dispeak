// Matemática do anel de quem está falando, do controle de sensibilidade e do
// reforço de volume de quem fala baixo (2026-10-30). Tudo puro, sem imports,
// testado em tests/voice-activity.test.mjs. Comportamento e constantes seguem
// a especificação do Fluxer (reimplementação própria, sem código de lá).
// A matemática do GATE do microfone (piso por percentil, limiar automático)
// mora com o processador dele, em room-client/voice-gate-worklet.ts.
//
// O ANEL é calculado em cada cliente a partir do áudio (AnalyserNode no track
// que sai do meu microfone e no track recebido de cada pessoa), não pelo nível
// que o remetente manda.

export const DEFAULT_SENSITIVITY = 50;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const clampSensitivity = (value: number) => clamp(Number.isFinite(value) ? value : DEFAULT_SENSITIVITY, 0, 100);

/** Controle de sensibilidade (0–100) → limiar LOCAL do gate (RMS). Até 50 é logarítmico (0,0003 → 0,008), acima é linear até 0,04. */
export function sensitivityToGateThreshold(value: number): number {
  const v = clampSensitivity(value);
  return v <= 50 ? 0.0003 * Math.pow(0.008 / 0.0003, v / 50) : 0.008 + (0.04 - 0.008) * ((v - 50) / 50);
}

/** Inversa de sensitivityToGateThreshold: põe o nível medido no mesmo eixo do controle (medidor da UI). */
export function gateThresholdToSensitivity(rms: number): number {
  if (!(rms > 0.0003)) return 0;
  if (rms <= 0.008) return (50 * Math.log(rms / 0.0003)) / Math.log(0.008 / 0.0003);
  return Math.min(100, 50 + (50 * (rms - 0.008)) / (0.04 - 0.008));
}

/** Mesmo controle → limiar do ANEL (RMS do AnalyserNode): até 50 linear de 0,002 a 0,006; acima, de 0,006 a 0,035. */
export function sensitivityToSpeakingThreshold(value: number): number {
  const v = clampSensitivity(value);
  return v <= 50 ? 0.002 + (0.006 - 0.002) * (v / 50) : 0.006 + (0.035 - 0.006) * ((v - 50) / 50);
}

/** Limiar do anel para as preferências: sensibilidade automática = posição padrão do controle. */
export function speakingThresholdFor(settings: { autoSensitivity: boolean; sensitivity: number }): number {
  return sensitivityToSpeakingThreshold(settings.autoSensitivity ? DEFAULT_SENSITIVITY : settings.sensitivity);
}


/** RMS no domínio do tempo (leitura do AnalyserNode). */
export function timeDomainRms(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let index = 0; index < samples.length; index++) sum += samples[index] * samples[index];
  return Math.sqrt(sum / samples.length);
}

// ————— anel de quem está falando —————

export const SPEAKING_ANALYSER = { fftSize: 512, smoothingTimeConstant: 0.2, pollMs: 50 } as const;
export const SPEAKING_START_MS = 30;
export const SPEAKING_STOP_MS = 220;

export type SpeakingState = { speaking: boolean; aboveMs: number; belowMs: number };
export const SPEAKING_IDLE: SpeakingState = { speaking: false, aboveMs: 0, belowMs: 0 };

/** Um passo da histerese do anel: acende depois de 30 ms seguidos ≥ limiar, apaga depois de 220 ms seguidos abaixo. */
export function stepSpeaking(state: SpeakingState, rms: number, threshold: number, elapsedMs: number): SpeakingState {
  if (rms >= threshold) {
    const aboveMs = state.aboveMs + elapsedMs;
    return { speaking: state.speaking || aboveMs >= SPEAKING_START_MS, aboveMs, belowMs: 0 };
  }
  const belowMs = state.belowMs + elapsedMs;
  return { speaking: state.speaking && belowMs < SPEAKING_STOP_MS, aboveMs: 0, belowMs };
}

// ————— reforço de quem fala baixo (lado de quem ouve) —————

export const PLAYBACK_BOOST = {
  minRms: 0.0025,
  targetRms: 0.09,
  max: 3,
  upCoefficient: 0.08,
  downCoefficient: 0.35,
  /** Só aplica se a mudança relativa passar de 3%. */
  applyRatio: 1.03,
  releaseAfterMs: 3000,
  releaseFactor: 0.99,
  snap: 0.01,
} as const;

export type PlaybackBoostState = { boost: number; applied: number; silentMs: number };
export const PLAYBACK_BOOST_IDLE: PlaybackBoostState = { boost: 1, applied: 1, silentMs: 0 };

/** Um passo do reforço automático: devolve o estado novo e o ganho a aplicar agora (null = nada muda). */
export function stepPlaybackBoost(state: PlaybackBoostState, input: { speaking: boolean; rms: number; threshold: number; elapsedMs: number }): { state: PlaybackBoostState; apply: number | null } {
  let { boost, silentMs } = state;
  if (input.speaking && input.rms >= PLAYBACK_BOOST.minRms && input.rms >= input.threshold) {
    const target = clamp(PLAYBACK_BOOST.targetRms / input.rms, 1, PLAYBACK_BOOST.max);
    boost += (target - boost) * (target > boost ? PLAYBACK_BOOST.upCoefficient : PLAYBACK_BOOST.downCoefficient);
    silentMs = 0;
  } else {
    silentMs += input.elapsedMs;
    if (silentMs >= PLAYBACK_BOOST.releaseAfterMs && boost !== 1) {
      boost = 1 + (boost - 1) * PLAYBACK_BOOST.releaseFactor;
      if (Math.abs(boost - 1) <= PLAYBACK_BOOST.snap) boost = 1;
    }
  }
  boost = clamp(boost, 1, PLAYBACK_BOOST.max);
  const ratio = boost >= state.applied ? boost / state.applied : state.applied / boost;
  if (ratio > PLAYBACK_BOOST.applyRatio || (boost === 1 && state.applied !== 1)) return { state: { boost, applied: boost, silentMs }, apply: boost };
  return { state: { boost, applied: state.applied, silentMs }, apply: null };
}

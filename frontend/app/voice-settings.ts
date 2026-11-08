import type { VoiceRnnoiseParams } from "./room-client/voice-rnnoise-worklet";

// Preferências de voz (v4, 2026-10-30). Comportamento do microfone igual ao
// do Fluxer, reimplementado no Concord (ver arquitetura.md, "Microfone e anel
// de fala"):
// - modo de processamento: Voz (padrão), Estúdio (nada de processamento,
//   para música) ou Personalizado (o usuário escolhe eco e AGC);
// - um supressor por vez: Desligado, Padrão do navegador, Gate, Speex,
//   RNNoise ou GTCRN (padrão) — os worklets rodam no navegador, nenhum áudio
//   vai ao servidor;
// - gate de atividade de voz próprio depois do supressor
//   (room-client/voice-gate-worklet.ts), com sensibilidade automática ou manual.
export type VoiceProcessingMode = "voice" | "studio" | "custom";
export type NoiseSuppressor = "off" | "browser" | "gate" | "speex" | "rnnoise" | "gtcrn";
export type WorkletSuppressor = Exclude<NoiseSuppressor, "off" | "browser">;

export type VoiceSettings = {
  processingMode: VoiceProcessingMode;
  suppressor: NoiseSuppressor;
  /** Só vale no Personalizado (Voz = sempre ligado; Estúdio = sempre desligado). */
  echoCancellation: boolean;
  /** Vale na Voz e no Personalizado (Estúdio = desligado). */
  autoGainControl: boolean;
  /** "Determinar sensibilidade automaticamente": limiar do gate pelo piso de ruído medido. */
  autoSensitivity: boolean;
  /** Controle de sensibilidade 0–100 (limiar manual do gate e limiar do anel de fala). */
  sensitivity: number;
  /** Versão do formato salvo em localStorage ("concord-voice-settings") — ver normalizeVoiceSettings. */
  version: number;
};

// v2 (2026-10-28): padrão de fábrica "Forte" → "Padrão". v3 (2026-10-30): o
// "Moderado" herdado migrou para o "Forte". v4 (2026-10-30): perfis viram
// modo de processamento + supressor escolhido. "Desligado" → Desligado;
// "Moderado"/"Forte" → RNNoise; eco e AGC salvos são preservados (eco
// desligado só existe no Personalizado, então quem tinha eco desligado vai
// para o Personalizado). v5 (2026-10-31): padrão RNNoise → GTCRN; quem
// estava no RNNoise (o padrão até aqui) migra para o GTCRN.
export const VOICE_SETTINGS_VERSION = 5;

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  processingMode: "voice",
  suppressor: "gtcrn",
  echoCancellation: true,
  autoGainControl: true,
  autoSensitivity: true,
  sensitivity: 50, // = DEFAULT_SENSITIVITY de voice-activity.ts (sem import: este arquivo é carregado direto pelos testes)
  version: VOICE_SETTINGS_VERSION,
};

export const VOICE_PROCESSING_MODE_ORDER: VoiceProcessingMode[] = ["voice", "studio", "custom"];
export const VOICE_PROCESSING_MODE_LABELS: Record<VoiceProcessingMode, string> = { voice: "Voz", studio: "Estúdio", custom: "Personalizado" };
export const VOICE_PROCESSING_MODE_DESCRIPTIONS: Record<VoiceProcessingMode, string> = {
  voice: "Para conversar: cancelamento de eco ligado, supressão de ruído e detecção de voz.",
  studio: "Para música ou microfone profissional: nenhum processamento, o som vai como sai do microfone.",
  custom: "Você escolhe o cancelamento de eco e o ganho automático; a supressão e a detecção de voz continuam valendo.",
};

export const NOISE_SUPPRESSOR_ORDER: NoiseSuppressor[] = ["off", "browser", "gate", "speex", "rnnoise", "gtcrn"];
export const NOISE_SUPPRESSOR_LABELS: Record<NoiseSuppressor, string> = { off: "Desligado", browser: "Padrão do navegador", gate: "Gate", speex: "Speex", rnnoise: "RNNoise", gtcrn: "GTCRN" };
/** Rótulo curto do menu rápido do microfone (o completo fica nas configurações). */
export const NOISE_SUPPRESSOR_SHORT_LABELS: Record<NoiseSuppressor, string> = { off: "Desligado", browser: "Navegador", gate: "Gate", speex: "Speex", rnnoise: "RNNoise", gtcrn: "GTCRN" };
export const NOISE_SUPPRESSOR_DESCRIPTIONS: Record<NoiseSuppressor, string> = {
  off: "Nenhuma supressão de ruído. A detecção de voz continua fechando o microfone entre as falas.",
  browser: "O filtro de ruído do próprio navegador.",
  gate: "Só um portão de volume: corta o que fica abaixo de um nível fixo, sem mexer na voz.",
  speex: "Supressor clássico e leve, bom para ruído constante como ventilador.",
  rnnoise: "Supressor neural no seu dispositivo, em banda cheia. Tira ventilador, teclado e ruído de rua.",
  gtcrn: "Supressor neural mais forte e mais pesado; trabalha a 16 kHz, então a voz perde um pouco do brilho. Recomendado.",
};

export function isWorkletSuppressor(kind: NoiseSuppressor): kind is WorkletSuppressor {
  return kind !== "off" && kind !== "browser";
}

export type SuppressorSupport = { audioWorklet: boolean; wasmSimd: boolean; sampleRate48k: boolean };

/** Supressores que este navegador consegue rodar: worklet exige AudioWorklet; GTCRN exige WASM SIMD; RNNoise exige 48 kHz. */
export function supportedSuppressors(support: SuppressorSupport): NoiseSuppressor[] {
  return NOISE_SUPPRESSOR_ORDER.filter((kind) => {
    if (!isWorkletSuppressor(kind)) return true;
    if (!support.audioWorklet) return false;
    if (kind === "gtcrn") return support.wasmSimd;
    if (kind === "rnnoise") return support.sampleRate48k;
    return true;
  });
}

// Menor módulo WASM com uma instrução SIMD (v128): validate() só aceita se o navegador tem WASM SIMD.
const WASM_SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

/** O que este navegador tem (lido uma vez pela UI). AudioContext de 48 kHz é o que a cadeia sempre cria. */
export function detectSuppressorSupport(): SuppressorSupport {
  const audioWorklet = typeof AudioWorkletNode !== "undefined" && typeof AudioContext !== "undefined";
  let wasmSimd = false;
  try { wasmSimd = typeof WebAssembly !== "undefined" && WebAssembly.validate(WASM_SIMD_PROBE); } catch { wasmSimd = false; }
  return { audioWorklet, wasmSimd, sampleRate48k: audioWorklet };
}

// Supressor "Gate" (o portão de volume do pacote, não o gate de atividade de voz).
export const NOISE_GATE_SUPPRESSOR = { openThresholdDb: -41.6, closeThresholdDb: -47.6, holdMs: 180 } as const;
/** Troca de supressor sem cortar a voz: crossfade linear entre o slot antigo e o novo. */
export const SUPPRESSOR_CROSSFADE_MS = 20;
/** Volume de entrada (em %, padrão 100) aplicado com setTargetAtTime. */
export const INPUT_VOLUME_TIME_CONSTANT_S = 0.01;

export type MicProcessing = {
  echoCancellation: boolean;
  autoGainControl: boolean;
  /** noiseSuppression do getUserMedia: só com o "Padrão do navegador" (ou no fallback de um worklet que falhou). */
  noiseSuppression: boolean;
  contentHint: "speech" | "music";
  /** Supressor efetivo da cadeia própria (Estúdio = nenhum). */
  suppressor: NoiseSuppressor;
  /** Gate de atividade de voz aplicado (fora do Estúdio). */
  gate: boolean;
};

// O que o getUserMedia pede ao navegador e o que a cadeia própria monta.
// Nunca dois supressores em série: com um worklet escolhido, o noiseSuppression
// nativo fica desligado. `nativeFallback` = o worklet escolhido falhou e o
// filtro do navegador entra no lugar.
export function micProcessing(settings: Pick<VoiceSettings, "processingMode" | "suppressor" | "echoCancellation" | "autoGainControl">, nativeFallback = false): MicProcessing {
  if (settings.processingMode === "studio") return { echoCancellation: false, autoGainControl: false, noiseSuppression: false, contentHint: "music", suppressor: "off", gate: false };
  const suppressor = nativeFallback && isWorkletSuppressor(settings.suppressor) ? "browser" : settings.suppressor;
  return {
    echoCancellation: settings.processingMode === "voice" ? true : settings.echoCancellation,
    autoGainControl: settings.autoGainControl,
    noiseSuppression: suppressor === "browser",
    contentHint: "speech",
    suppressor,
    gate: true,
  };
}

/** Mesmas restrições de captura (eco, AGC, modo)? Então a troca é ao vivo, sem reabrir o microfone. */
export function sameCaptureProcessing(a: VoiceSettings, b: VoiceSettings): boolean {
  const left = micProcessing(a), right = micProcessing(b);
  return a.processingMode === b.processingMode && left.echoCancellation === right.echoCancellation && left.autoGainControl === right.autoGainControl;
}

const NOISE_SUPPRESSORS = new Set<string>(NOISE_SUPPRESSOR_ORDER);
const PROCESSING_MODES = new Set<string>(VOICE_PROCESSING_MODE_ORDER);

export function normalizeVoiceSettings(value: unknown): VoiceSettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_VOICE_SETTINGS };
  const raw = value as Partial<VoiceSettings> & { noiseSuppression?: unknown };
  const echoCancellation = typeof raw.echoCancellation === "boolean" ? raw.echoCancellation : DEFAULT_VOICE_SETTINGS.echoCancellation;
  const autoGainControl = typeof raw.autoGainControl === "boolean" ? raw.autoGainControl : DEFAULT_VOICE_SETTINGS.autoGainControl;
  const sensitivity = typeof raw.sensitivity === "number" && Number.isFinite(raw.sensitivity) ? Math.min(100, Math.max(0, Math.round(raw.sensitivity))) : DEFAULT_VOICE_SETTINGS.sensitivity;
  const autoSensitivity = typeof raw.autoSensitivity === "boolean" ? raw.autoSensitivity : DEFAULT_VOICE_SETTINGS.autoSensitivity;
  // Migração única dos perfis Desligado/Moderado/Forte (antes da v4).
  if (typeof raw.version !== "number" || raw.version < 4) {
    const suppressor: NoiseSuppressor = raw.noiseSuppression === "light" ? "off" : "gtcrn";
    return { processingMode: echoCancellation ? "voice" : "custom", suppressor, echoCancellation, autoGainControl, autoSensitivity, sensitivity, version: VOICE_SETTINGS_VERSION };
  }
  return {
    processingMode: typeof raw.processingMode === "string" && PROCESSING_MODES.has(raw.processingMode) ? raw.processingMode : DEFAULT_VOICE_SETTINGS.processingMode,
    // v4 → v5: o RNNoise era o padrão e vira GTCRN.
    suppressor: raw.version < 5 && raw.suppressor === "rnnoise" ? "gtcrn" : typeof raw.suppressor === "string" && NOISE_SUPPRESSORS.has(raw.suppressor) ? raw.suppressor : DEFAULT_VOICE_SETTINGS.suppressor,
    echoCancellation, autoGainControl, autoSensitivity, sensitivity,
    version: VOICE_SETTINGS_VERSION,
  };
}

// ————— processador do RNNoise (voice-rnnoise-worklet.ts) —————
// Presets de afinação do NOSSO processador do RNNoise, medidos na bancada
// (scripts/voice-bench.mjs). Desde a v4 a cadeia usa o preset "strong"
// (limite de atenuação de 50 dB) SEM o gate por VAD interno: quem fecha o
// microfone entre as falas é o gate de atividade de voz (voice-gate-worklet.ts),
// igual para todos os supressores. O gate por VAD continua no processador
// (testado em tests/voice-rnnoise-worklet.test.mjs).
export type NoiseSuppressionProfile = "light" | "balanced" | "strong";
export type NoiseGateLevel = "gentle" | "medium" | "aggressive";

// Detector de voz do processador (VAD do RNNoise + energia acima do piso de
// ruído — ver VoiceActivityParams em voice-rnnoise-worklet.ts).
export const VOICE_ACTIVITY = {
  openProbability: 0.5,
  closeProbability: 0.2,
  holdMs: 300,
  softProbability: 0.01,
  softAboveFloorDb: 12,
  softConfirmFrames: 3,
  softHoldMs: 80,
};
export const VOICE_VAD_LOOKAHEAD_FRAMES = 1;
export const VOICE_VAD_ATTACK_MS = 5;
export const VOICE_VAD_RELEASE_MS = 150;
export const VOICE_VAD_FLOOR_DB: { balanced: number; strong: Record<NoiseGateLevel, number> } = {
  balanced: -10,
  strong: { gentle: -15, medium: -20, aggressive: -30 },
};

export type VoiceVadGate = { floor: number; attackMs: number; releaseMs: number };

export function voiceVadGateParams(profile: NoiseSuppressionProfile, level: NoiseGateLevel): VoiceVadGate | null {
  if (profile === "light") return null;
  const floorDb = profile === "balanced" ? VOICE_VAD_FLOOR_DB.balanced : VOICE_VAD_FLOOR_DB.strong[level];
  return { floor: Math.pow(10, floorDb / 20), attackMs: VOICE_VAD_ATTACK_MS, releaseMs: VOICE_VAD_RELEASE_MS };
}

// Limite de atenuação (mistura de seco alinhado): o RNNoise 100% "molhado"
// zera bandas inteiras quadro a quadro e soa robótico ("musical noise").
// Saída = molhado·(1 − g) + seco·g, g = 10^(−lim/20).
export const NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB: Record<NoiseSuppressionProfile, number | null> = {
  light: null,
  balanced: 18,
  strong: 50,
};

export function dryMixGain(profile: NoiseSuppressionProfile): number | null {
  const limitDb = NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB[profile];
  return limitDb === null ? null : Math.pow(10, -limitDb / 20);
}

/** Parâmetros do RNNoise na cadeia v4: limite de 50 dB, sem gate interno e sem lookahead (o gate de atividade de voz já atrasa 10 ms). */
export function chainRnnoiseParams(): VoiceRnnoiseParams {
  return { dryGain: dryMixGain("strong") ?? 0, vad: VOICE_ACTIVITY, gate: null, lookaheadFrames: 0 };
}

// ————— saída da cadeia e Opus —————

// Soft clip no fim da cadeia (WaveShaper): EXATAMENTE linear até
// MIC_LIMITER_THRESHOLD (−6 dBFS) e só acima disso uma curva tanh que encosta
// em 1 sem quinas — não toca na fala normal, só evita estourar com volume de
// entrada acima de 100%.
export const MIC_LIMITER_THRESHOLD = 0.5;

export function softLimiterCurve(length = 2049): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(length);
  const knee = MIC_LIMITER_THRESHOLD;
  for (let index = 0; index < length; index++) {
    const x = (index / (length - 1)) * 2 - 1;
    const magnitude = Math.abs(x);
    curve[index] = magnitude <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((magnitude - knee) / (1 - knee)));
  }
  return curve;
}

// Teto do encoder do microfone (RTCRtpSender.maxBitrate). Opus mono pra fala
// satura a qualidade perceptível bem antes disso.
export const MIC_MAX_BITRATE_BPS = 96000;
// Alvo de bitrate do Opus anunciado no SDP (`maxaveragebitrate`). Sem ele o
// Chrome codifica voz mono a 32 kbps, não importa o `maxBitrate` do sender.
export const MIC_OPUS_AVERAGE_BITRATE_BPS = 64000;

type CodecLike = { mimeType: string };

// RED (RFC 2198, `audio/red`) antes do Opus: cada pacote leva de carona a
// cópia do quadro anterior, então uma perda isolada não vira buraco na voz —
// o principal contra voz "picotada" com perda de pacote. O Chrome/Edge só
// manda RED se ele for o PRIMEIRO codec negociado; navegador sem RED segue no
// Opus (o RED some da lista e a ordem do resto fica igual).
export function orderVoiceCodecs<T extends CodecLike>(codecs: readonly T[]): T[] {
  const kind = (codec: T) => codec.mimeType.toLowerCase();
  const red = codecs.filter((codec) => kind(codec) === "audio/red");
  const opus = codecs.filter((codec) => kind(codec) === "audio/opus");
  if (opus.length === 0) return [...codecs];
  return [...red, ...opus, ...codecs.filter((codec) => kind(codec) !== "audio/red" && kind(codec) !== "audio/opus")];
}

// Ajusta os parâmetros do Opus na linha `a=fmtp` (não há API JS para isso;
// a única forma padrão é editar o SDP antes de setLocalDescription — o par
// remoto lê ESTES parâmetros para decidir como codificar o que manda pra cá):
// - `useinbandfec=1`: FEC embutida no Opus;
// - `maxaveragebitrate`: sem ele o Chrome manda voz a 32 kbps;
// - `stereo=0;sprop-stereo=0` (só se ausentes — o padrão, explícito);
// - `maxplaybackrate`/`sprop-maxcapturerate` abaixo de 48 kHz viram 48000
//   (limitariam o Opus a banda larga/estreita);
// - DTX (`usedtx=1`) vira `usedtx=0`: com supressor + gate, toda pausa vira
//   quase silêncio digital e o VAD do Opus engolia o começo da fala seguinte.
// Vale para TODO payload Opus do SDP. Função pura e defensiva: sem Opus (ou
// formato inesperado) devolve exatamente o que recebeu, sem lançar.
export function tuneOpusSdp(sdp: string): string {
  const payloadTypes = new Set([...sdp.matchAll(/^a=rtpmap:(\d+) opus\/48000[^\r\n]*/gim)].map((match) => match[1]));
  if (payloadTypes.size === 0) return sdp;
  const withFmtp = new Set([...sdp.matchAll(/^a=fmtp:(\d+) /gim)].map((match) => match[1]).filter((payloadType) => payloadTypes.has(payloadType)));
  const tuned = sdp.replace(/^a=fmtp:(\d+) ([^\r\n]+)/gim, (line, payloadType: string, params: string) => payloadTypes.has(payloadType) ? `a=fmtp:${payloadType} ${tuneOpusParams(params)}` : line);
  // Codec anunciado sem linha fmtp própria (raro, mas possível) — cria uma
  // logo depois da linha rtpmap INTEIRA (com o "/2" dos canais).
  return tuned.replace(/^a=rtpmap:(\d+) opus\/48000[^\r\n]*/gim, (line, payloadType: string) => withFmtp.has(payloadType) ? line : `${line}\r\na=fmtp:${payloadType} ${tuneOpusParams("")}`);
}

function tuneOpusParams(params: string): string {
  const entries = params.split(";").map((entry) => entry.trim()).filter(Boolean);
  const keyOf = (entry: string) => entry.split("=")[0].trim().toLowerCase();
  const has = (key: string) => entries.some((entry) => keyOf(entry) === key);
  const next = entries.map((entry) => {
    const key = keyOf(entry);
    const value = Number(entry.split("=")[1]);
    if ((key === "maxplaybackrate" || key === "sprop-maxcapturerate") && value < 48000) return `${key}=48000`;
    if (key === "usedtx" && value === 1) return "usedtx=0";
    if (key === "maxaveragebitrate" && value < MIC_OPUS_AVERAGE_BITRATE_BPS) return `maxaveragebitrate=${MIC_OPUS_AVERAGE_BITRATE_BPS}`;
    return entry;
  });
  if (!has("useinbandfec")) next.push("useinbandfec=1");
  if (!has("maxaveragebitrate")) next.push(`maxaveragebitrate=${MIC_OPUS_AVERAGE_BITRATE_BPS}`);
  if (!has("stereo")) next.push("stereo=0");
  if (!has("sprop-stereo")) next.push("sprop-stereo=0");
  return next.join(";");
}

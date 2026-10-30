import type { VoiceRnnoiseParams } from "./room-client/voice-rnnoise-worklet";

export type NoiseSuppressionProfile = "light" | "balanced" | "strong";
export type NoiseGateLevel = "gentle" | "medium" | "aggressive";

export type VoiceSettings = {
  noiseSuppression: NoiseSuppressionProfile;
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseGate: NoiseGateLevel;
  /** Versão do formato salvo em localStorage ("concord-voice-settings") — ver normalizeVoiceSettings. */
  version: number;
};

// v2 (2026-10-28): o padrão de fábrica passou de "Forte" para "Padrão". Quem
// tem a preferência salva SEM versão quase sempre só herdou o "Forte" antigo
// (GTCRN, voz abafada) — normalizeVoiceSettings migra esse caso uma vez.
// v3 (2026-10-30): com o "Forte" sendo o mesmo RNNoise de banda cheia (sem
// GTCRN nem DeepFilter), ele volta a ser o padrão de fábrica. Quem está no
// "Moderado" (o antigo padrão, quase sempre herdado) migra uma vez para o Forte.
export const VOICE_SETTINGS_VERSION = 3;

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  noiseSuppression: "strong",
  echoCancellation: true,
  autoGainControl: true,
  noiseGate: "aggressive",
  version: VOICE_SETTINGS_VERSION,
};

// Supressão de ruído — terceira rodada (2026-10-28), MEDIDA na bancada
// (scripts/voice-bench.mjs, `npm run voice-bench`: a mesma buildVoiceChain
// num OfflineAudioContext do Chromium, fala real do TTS + ventilador,
// teclado e TV). O que os números mostraram e o que mudou por causa deles:
// - o gate de ENERGIA depois do RNNoise era quem cortava a voz: 13 cortes /
//   1 s em 40 s de fala baixa com ventilador no "Forte"; com teclado e TV ele
//   abria e a redução era 0 dB. Saiu. No lugar, um gate guiado pelo VAD do
//   próprio RNNoise (probabilidade de voz por quadro de 10 ms), dentro do
//   worklet do supressor (app/room-client/voice-rnnoise-worklet.ts);
// - o compressor somava ~5 dB de "makeup" automático e o nivelador mais 6 dB
//   em TUDO, ruído incluso: no "Desligado" o ruído saía 9-10 dB MAIS alto
//   que entrou. O makeup agora é compensado (MIC_COMPRESSOR_MAKEUP_DB).
// Detector de voz do supressor (VAD do RNNoise + energia acima do piso de
// ruído — ver VoiceActivityParams em voice-rnnoise-worklet.ts). Sempre
// ligado nos perfis com supressor: o nivelador só ajusta o ganho com voz.
export const VOICE_ACTIVITY = {
  openProbability: 0.5,
  closeProbability: 0.2,
  holdMs: 300,
  softProbability: 0.01,
  softAboveFloorDb: 12,
  softConfirmFrames: 3,
  softHoldMs: 80,
};
// Atraso extra do áudio (quadros de 10 ms) para o gate abrir ANTES do começo
// da sílaba. A decisão já enxerga 1 quadro à frente (o RNNoise devolve o
// quadro anterior), então 1 aqui = 20 ms de antecedência.
export const VOICE_VAD_LOOKAHEAD_FRAMES = 1;
export const VOICE_VAD_ATTACK_MS = 5;
export const VOICE_VAD_RELEASE_MS = 150;
// Piso do gate por VAD, em dB (nunca mudo total: silêncio digital soa como
// corte). "Padrão": raso. "Forte": pela sensibilidade guardada (sem UI
// própria; escolher o "Forte" grava "aggressive").
export const VOICE_VAD_FLOOR_DB: { balanced: number; strong: Record<NoiseGateLevel, number> } = {
  balanced: -10,
  strong: { gentle: -15, medium: -20, aggressive: -30 },
};

export type VoiceVadGate = { floor: number; attackMs: number; releaseMs: number };

// "light" (Desligado) não tem supressor nem gate.
export function voiceVadGateParams(profile: NoiseSuppressionProfile, level: NoiseGateLevel): VoiceVadGate | null {
  if (profile === "light") return null;
  const floorDb = profile === "balanced" ? VOICE_VAD_FLOOR_DB.balanced : VOICE_VAD_FLOOR_DB.strong[level];
  return { floor: Math.pow(10, floorDb / 20), attackMs: VOICE_VAD_ATTACK_MS, releaseMs: VOICE_VAD_RELEASE_MS };
}

// Limite de atenuação (mistura de seco alinhado): o RNNoise a 100%
// "molhado" zera bandas inteiras quadro a quadro e isso soa robótico/metálico
// ("musical noise"). Misturando de volta o sinal seco, alinhado no tempo, a
// `10^(-lim/20)`, nenhuma banda cai mais que `lim` dB — o ruído ainda some, a
// voz não perde corpo. Saída = molhado·(1 − g) + seco·g: com fala passando
// inteira (molhado ≈ seco) o ganho é unitário. "light" não tem supressor.
// Forte 40 → 50 dB (2026-10-29, bancada): +2,3 dB de redução no ventilador
// com os MESMOS cortes; o resto testado (2 passadas do RNNoise em série,
// cauda do hold atenuada, hold/release mais curtos, piso do gate mais fundo,
// limite menor durante a fala, limiares do VAD) ou dobrava os cortes na fala
// normal ou não mudava nada — ver arquitetura.md, "Forte: o melhor RNNoise".
export const NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB: Record<NoiseSuppressionProfile, number | null> = {
  light: null,
  balanced: 18,
  strong: 50,
};

export function dryMixGain(profile: NoiseSuppressionProfile): number | null {
  const limitDb = NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB[profile];
  return limitDb === null ? null : Math.pow(10, -limitDb / 20);
}

// Parâmetros completos do processador do RNNoise para um perfil (a cadeia e a
// bancada montam o nó com isto). "light" nunca chega aqui.
export function voiceRnnoiseParams(settings: Pick<VoiceSettings, "noiseSuppression" | "noiseGate">): VoiceRnnoiseParams {
  return { dryGain: dryMixGain(settings.noiseSuppression) ?? 0, vad: VOICE_ACTIVITY, gate: voiceVadGateParams(settings.noiseSuppression, settings.noiseGate), lookaheadFrames: VOICE_VAD_LOOKAHEAD_FRAMES };
}

// Cadeia do microfone TRANSPARENTE (2026-10-28): só um passa-altas suave para
// rumble (Butterworth de 2ª ordem, 12 dB/oitava). Os cortes fixos que
// existiam aqui (proximidade em 220 Hz, dois "cortes de clique" em 1,7 e
// 3 kHz de −4/−6 dB, de-esser em 6,5 kHz, realce de presença em 4 kHz)
// tiravam justamente a faixa de inteligibilidade da voz e empilhavam com o
// supressor neural — eram boa parte do "abafado". Ruído de teclado é
// trabalho do supressor + gate, não de EQ estático.
export const MIC_HIGHPASS_HZ = 75;
export const MIC_HIGHPASS_Q = Math.SQRT1_2;

// Compressor suave (DynamicsCompressorNode): só segura os picos de quem
// aproxima a boca do microfone, não "achata" a fala.
export const MIC_COMPRESSOR = { thresholdDb: -24, kneeDb: 18, ratio: 2.5, attackS: 0.006, releaseS: 0.25 };
// O DynamicsCompressorNode aplica um ganho de "makeup" automático em TODO o
// sinal (não dá para desligar pela API), ruído incluso. Com MIC_COMPRESSOR ele
// é de +4,93 dB, medido no Chromium pela bancada (`npm run voice-bench`
// imprime o valor; Firefox usa o mesmo algoritmo do Blink). Um GainNode logo
// depois desfaz isso: o compressor só abaixa os picos, quem decide o volume
// é o nivelador (e só com voz).
export const MIC_COMPRESSOR_MAKEUP_DB = 4.93;

// Limitador no fim da cadeia: EXATAMENTE linear até MIC_LIMITER_THRESHOLD
// (−6 dBFS) e só acima disso uma curva tanh que encosta em 1 sem quinas.
// O tanh(x·k)/k antigo mexia em todo o sinal (−0,25 dB e distorção de 3ª
// harmônica já em −6 dBFS); este não toca na fala normal.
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

// O padrão do navegador para Opus de voz mono fica bem abaixo disso e soa fino
// e comprimido perto do que o Discord entrega numa chamada normal. Opus mono
// pra fala satura a qualidade perceptível bem antes disso — não é um teto
// artificial baixo, é a faixa onde esse codec já entrega o resultado cheio.
export const MIC_MAX_BITRATE_BPS = 96000;
// Alvo de bitrate do Opus anunciado no SDP (`maxaveragebitrate`). Sem ele o
// Chrome codifica voz mono a 32 kbps, não importa o `maxBitrate` do sender
// (que só é teto). 64 kbps = Opus em banda cheia (20 kHz) transparente pra fala.
export const MIC_OPUS_AVERAGE_BITRATE_BPS = 64000;

// Nivelador automático (leveler) — substitui o autoGainControl nativo do
// navegador, que é opaco, varia muito entre Chrome/Firefox/SO e reage rápido
// demais (pode "bombear" o volume durante a fala). Este roda devagar, olhando
// pro nível médio de VÁRIOS segundos, não sílaba a sílaba — o compressor já
// citado acima cuida do ataque rápido; o leveler só corrige o "alguém falando
// muito baixo/muito perto do microfone" ao longo do tempo, como um fader que
// um engenheiro de áudio vai ajustando aos poucos. Só existe com o supressor
// ("Padrão"/"Forte") e só mede enquanto o VAD do RNNoise diz que há voz —
// nunca persegue o ruído das pausas. No "Desligado" quem cuida disso é o
// autoGainControl nativo, se o usuário deixou ligado (nativeMicProcessing).
export const MIC_LEVELER_TARGET_DB = -18;
export const MIC_LEVELER_MAX_BOOST_DB = 10;
// Abaixo disto (dBFS RMS) o quadro medido é tratado como silêncio.
export const MIC_LEVELER_SILENCE_DB = -56;
export const MIC_LEVELER_MAX_CUT_DB = 9;
// Constante de tempo do ajuste de ganho (setTargetAtTime) — grande de propósito:
// alto o bastante pra nunca soar como o volume "respirando" durante uma frase.
export const MIC_LEVELER_TIME_CONSTANT_S = 2.5;
// Suavização (EMA) do nível medido antes de virar decisão de ganho — evita
// que uma sílaba isolada mais alta/baixa dispare uma correção desnecessária.
export const MIC_LEVELER_SMOOTHING = 0.05;
export const MIC_LEVELER_POLL_MS = 300;

export function normalizeVoiceSettings(value: unknown): VoiceSettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_VOICE_SETTINGS };
  const raw = value as Partial<VoiceSettings>;
  const stored = raw.noiseSuppression === "light" || raw.noiseSuppression === "balanced" || raw.noiseSuppression === "strong"
    ? raw.noiseSuppression
    : DEFAULT_VOICE_SETTINGS.noiseSuppression;
  // Migração única → v3: o "Moderado" salvo antes da v3 era o padrão herdado
  // e vira "Forte". Depois de salvo com version 3, um "Moderado" escolhido de
  // propósito é respeitado; "Desligado" nunca é mexido.
  const noiseSuppression = stored === "balanced" && raw.version !== VOICE_SETTINGS_VERSION ? "strong" : stored;
  const noiseGate = raw.noiseGate === "gentle" || raw.noiseGate === "medium" || raw.noiseGate === "aggressive"
    ? raw.noiseGate
    : DEFAULT_VOICE_SETTINGS.noiseGate;
  return {
    noiseSuppression,
    noiseGate,
    echoCancellation: typeof raw.echoCancellation === "boolean" ? raw.echoCancellation : DEFAULT_VOICE_SETTINGS.echoCancellation,
    autoGainControl: typeof raw.autoGainControl === "boolean" ? raw.autoGainControl : DEFAULT_VOICE_SETTINGS.autoGainControl,
    version: VOICE_SETTINGS_VERSION,
  };
}

// Rótulos e ordem dos três modos expostos na UI (menu rápido + configurações).
// "light" = Desligado (só o filtro nativo do navegador — ver nativeMicProcessing),
// "balanced" = Moderado (RNNoise com limite de 18 dB + gate por VAD raso),
// "strong" = Forte — o padrão (RNNoise com limite de 50 dB + gate por VAD na
// sensibilidade guardada). Exatamente UM supressor por vez: com o neural ligado o
// noiseSuppression nativo fica desligado (dois supressores em série deixam a
// voz robótica e picotada).
export const NOISE_SUPPRESSION_ORDER: NoiseSuppressionProfile[] = ["light", "balanced", "strong"];
export const NOISE_SUPPRESSION_LABELS: Record<NoiseSuppressionProfile, string> = {
  light: "Desligado",
  balanced: "Moderado",
  strong: "Forte",
};
// O "Forte" roda inteiro no navegador — nenhum áudio vai para o servidor.
// Desde a v2 o "Forte" não usa mais o GTCRN (16 kHz por dentro, voz abafada): é o mesmo
// RNNoise de banda cheia, com mais atenuação e gate mais firme.
export const NOISE_SUPPRESSION_DESCRIPTIONS: Record<NoiseSuppressionProfile, string> = {
  light: "Só o filtro de ruído nativo do navegador. Sua voz não passa pelo supressor neural.",
  balanced: "Supressor neural RNNoise no seu dispositivo, com a voz em banda cheia e natural, atenuando menos o ruído.",
  strong: "O mesmo supressor no seu dispositivo, com atenuação maior e gate mais firme: tira mais ventilador, teclado e ruído de rua sem tirar a banda da voz. Nada sai do seu computador antes de ir para a chamada. Recomendado.",
};

// Supressor neural de cada perfil ("light" não usa nenhum). O GTCRN saiu na
// v2: roda a 16 kHz por dentro e cortava tudo acima de 8 kHz.
export type NeuralSuppressor = "rnnoise";
export function neuralSuppressorFor(profile: NoiseSuppressionProfile): NeuralSuppressor | null {
  return profile === "light" ? null : "rnnoise";
}

export function usesRnnoise(profile: NoiseSuppressionProfile) {
  return profile !== "light";
}

// O que o getUserMedia pede ao processamento NATIVO do navegador.
// - Nunca dois supressores em série: com o RNNoise ligado o nativo fica
//   desligado, e o AGC nativo também (o nivelador próprio faz isso).
// - "Desligado" = só o filtro nativo do navegador (o supressor dele é o único
//   da cadeia) + o AGC nativo, se o usuário deixou "Ganho automático" ligado
//   (a cadeia própria do "Desligado" não tem nivelador). Medido na bancada
//   (`npm run voice-bench -- --native`, ventilador, fala a −24 dBFS de pico):
//   o noiseSuppression nativo do Chromium tira 15 dB de ruído em relação à
//   fala com 1 corte de 30 ms em 44 s — não é ele que corta a voz.
// - fallback = a cadeia própria não montou (RNNoise não carregou): mesma
//   coisa, o supressor e o AGC nativos entram no lugar.
export function nativeMicProcessing(settings: Pick<VoiceSettings, "noiseSuppression" | "autoGainControl">, fallback = false): { noiseSuppression: boolean; autoGainControl: boolean } {
  if (fallback || settings.noiseSuppression === "light") return { noiseSuppression: true, autoGainControl: settings.autoGainControl };
  return { noiseSuppression: false, autoGainControl: false };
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

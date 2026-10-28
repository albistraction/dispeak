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
export const VOICE_SETTINGS_VERSION = 2;

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  noiseSuppression: "balanced",
  echoCancellation: true,
  autoGainControl: true,
  noiseGate: "aggressive",
  version: VOICE_SETTINGS_VERSION,
};

// Gate de voz (AudioWorklet, app/room-client/voice-gate-worklet.ts) que roda
// DEPOIS do supressor neural nos perfis "Padrão" (sempre "gentle") e "Forte"
// (nível escolhido, "aggressive" por padrão). Reescrito em 2026-10-28: o gate
// antigo media 5 ms de áudio a cada 40 ms na thread principal, fechava na hora
// sem hold e exigia 70 ms contínuos acima do limiar para reabrir — comia o
// começo de toda frase e o fim de toda palavra ("voz cortando").
// Limiar de ABERTURA, em dBFS RMS medido depois do compressor. Fala normal
// sai do compressor/nivelador por volta de -18 dBFS e fala baixa perto de
// -35; o fechamento (abertura - histerese) fica bem abaixo disso nos três.
export const VOICE_GATE_OPEN_DB: Record<NoiseGateLevel, number> = {
  gentle: -56,
  medium: -52,
  aggressive: -48,
};

// Histerese: só fecha quando o nível cai este tanto ABAIXO do limiar de
// abertura — fim de palavra e consoante surda (bem mais baixos que a vogal)
// não derrubam o gate no meio da frase.
export const VOICE_GATE_HYSTERESIS_DB = 6;

// Piso do gate fechado: nunca 0 (mudo total soa como corte abrupto e, sem
// ruído nenhum, o codec trata a pausa como silêncio digital). O supressor
// neural + o limite de atenuação já derrubaram o ruído; o piso só limpa o
// resíduo. O "gentle" (sempre o do "Padrão") é raso de propósito: −12 dB.
export const VOICE_GATE_FLOOR: Record<NoiseGateLevel, number> = {
  gentle: 0.25, // ≈ -12dB
  medium: 0.1, // ≈ -20dB
  aggressive: 0.05, // ≈ -26dB
};

// Tempo contínuo acima do limiar antes de abrir — rejeita clique de teclado
// (pico de poucos ms) sem comer o início da fala, porque o áudio passa por um
// lookahead (atraso) maior que confirmação + ataque: quando o gate decide
// abrir, o começo da sílaba ainda não saiu.
export const VOICE_GATE_CONFIRM_MS: Record<NoiseGateLevel, number> = {
  gentle: 0,
  medium: 5,
  aggressive: 10,
};
export const VOICE_GATE_LOOKAHEAD_MS = 20;
export const VOICE_GATE_ATTACK_MS = 5;
// Hold depois que o nível cai abaixo do limiar de fechamento: pausa entre
// palavras (100-250 ms) não fecha o gate.
export const VOICE_GATE_HOLD_MS = 250;
export const VOICE_GATE_RELEASE_MS = 150;

export type VoiceGateParams = {
  openDb: number;
  closeDb: number;
  floor: number;
  confirmMs: number;
  lookaheadMs: number;
  attackMs: number;
  holdMs: number;
  releaseMs: number;
};

// "light" não tem gate (só o filtro nativo do navegador); "balanced" usa
// sempre o gate suave, independente da sensibilidade guardada; "strong" usa
// a sensibilidade escolhida.
export function voiceGateParams(profile: NoiseSuppressionProfile, level: NoiseGateLevel): VoiceGateParams | null {
  if (profile === "light") return null;
  const effective: NoiseGateLevel = profile === "balanced" ? "gentle" : level;
  const openDb = VOICE_GATE_OPEN_DB[effective];
  return { openDb, closeDb: openDb - VOICE_GATE_HYSTERESIS_DB, floor: VOICE_GATE_FLOOR[effective], confirmMs: VOICE_GATE_CONFIRM_MS[effective], lookaheadMs: VOICE_GATE_LOOKAHEAD_MS, attackMs: VOICE_GATE_ATTACK_MS, holdMs: VOICE_GATE_HOLD_MS, releaseMs: VOICE_GATE_RELEASE_MS };
}

// Limite de atenuação (o `atten_lim_db` do DeepFilterNet): o RNNoise a 100%
// "molhado" zera bandas inteiras quadro a quadro e isso soa robótico/metálico
// ("musical noise"). Misturando de volta o sinal seco, alinhado no tempo, a
// `10^(-lim/20)`, nenhuma banda cai mais que `lim` dB — o ruído ainda some, a
// voz não perde corpo. Saída = molhado·(1 − g) + seco·g: com fala passando
// inteira (molhado ≈ seco) o ganho é unitário. "light" não tem supressor.
export const NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB: Record<NoiseSuppressionProfile, number | null> = {
  light: null,
  balanced: 18,
  strong: 30,
};

export function dryMixGain(profile: NoiseSuppressionProfile): number | null {
  const limitDb = NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB[profile];
  return limitDb === null ? null : Math.pow(10, -limitDb / 20);
}

// Latência do RnnoiseWorkletNode do @sapphi-red/web-noise-suppressor 0.4.1,
// medida rodando o worklet real com o WASM do pacote (correlação cruzada,
// tests/voice-dry-mix-worklet.test.mjs): 512 amostras do buffer circular do
// pacote (`delay = 5·128` lido logo depois de escrever o bloco atual) + 480
// do próprio RNNoise (janela com sobreposição de meio quadro: a saída de um
// quadro é a entrada do quadro anterior). 992 amostras = 20,7 ms a 48 kHz.
// Não são 480: com o seco atrasado só 10 ms a mistura vira filtro pente.
export const RNNOISE_LATENCY_SAMPLES = 992;
// O RNNoise passa a entrada por um passa-altas de DC (biquad do denoise.c,
// b = [1, -2, 1], a = [1, -1.99599, 0.996]) antes de analisar. O caminho
// seco aplica o MESMO filtro: sem ele sobra diferença de fase nos graves
// (resíduo seco×molhado em fala: −23 dB; com ele: −36 dB).
export const RNNOISE_DC_FILTER = { b1: -2, b2: 1, a1: -1.99599, a2: 0.996 };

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
// um engenheiro de áudio vai ajustando aos poucos. Reforço máximo de 6 dB:
// mais que isso sobe junto o resíduo do supressor e os artefatos.
export const MIC_LEVELER_TARGET_DB = -18;
export const MIC_LEVELER_MAX_BOOST_DB = 6;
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
  // Migração única v1 → v2: "Forte" salvo sem versão era o padrão antigo
  // (GTCRN) e vira "Padrão". Depois de salvo com version 2, um "Forte"
  // escolhido de propósito é respeitado.
  const noiseSuppression = stored === "strong" && raw.version !== VOICE_SETTINGS_VERSION ? "balanced" : stored;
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
// "light" = Desligado (só filtro nativo do navegador, sem supressor neural/gate),
// "balanced" = Padrão (RNNoise com limite de 18 dB + gate suave — o padrão),
// "strong" = Forte (RNNoise com limite de 30 dB + gate na sensibilidade
// escolhida). Exatamente UM supressor por vez: com o neural ligado o
// noiseSuppression nativo fica desligado (dois supressores em série deixam a
// voz robótica e picotada).
export const NOISE_SUPPRESSION_ORDER: NoiseSuppressionProfile[] = ["light", "balanced", "strong"];
export const NOISE_SUPPRESSION_LABELS: Record<NoiseSuppressionProfile, string> = {
  light: "Desligado",
  balanced: "Padrão",
  strong: "Forte",
};
// O "Forte" roda inteiro no navegador — o round-trip pro servidor
// (DeepFilterNet3, exceção documentada em CLAUDE.md) continua no código, mas
// desligado em room-client.tsx (CLOUD_VOICE_ENHANCE_ENABLED). Desde a v2 o
// "Forte" não usa mais o GTCRN (16 kHz por dentro, voz abafada): é o mesmo
// RNNoise de banda cheia, com mais atenuação e gate mais firme.
export const NOISE_SUPPRESSION_DESCRIPTIONS: Record<NoiseSuppressionProfile, string> = {
  light: "Só o filtro de ruído nativo do navegador. Sua voz não passa pelo supressor neural.",
  balanced: "Supressor neural RNNoise no seu dispositivo, com a voz em banda cheia e natural. Recomendado.",
  strong: "O mesmo supressor no seu dispositivo, com atenuação maior e gate mais firme: tira mais ventilador, teclado e ruído de rua sem tirar a banda da voz. Nada sai do seu computador antes de ir para a chamada.",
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

// Nunca dois supressores em série: o nativo só entra quando não há neural.
export function usesNativeNoiseSuppression(profile: NoiseSuppressionProfile) {
  return profile === "light";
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

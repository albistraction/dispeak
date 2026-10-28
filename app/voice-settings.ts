export type NoiseSuppressionProfile = "light" | "balanced" | "strong";
export type NoiseGateLevel = "gentle" | "medium" | "aggressive";

export type VoiceSettings = {
  noiseSuppression: NoiseSuppressionProfile;
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseGate: NoiseGateLevel;
};

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  noiseSuppression: "strong",
  echoCancellation: true,
  autoGainControl: true,
  noiseGate: "aggressive",
};

// Gate de voz (AudioWorklet, app/room-client/voice-gate-worklet.ts) que roda
// DEPOIS do supressor neural nos perfis "Padrão" (sempre "gentle") e "Forte"
// (nível escolhido, "aggressive" por padrão). Reescrito em 2026-10-28: o gate
// antigo media 5 ms de áudio a cada 40 ms na thread principal, fechava na hora
// sem hold e exigia 70 ms contínuos acima do limiar para reabrir — comia o
// começo de toda frase e o fim de toda palavra ("voz cortando").
// Limiar de ABERTURA, em dBFS RMS medido depois do compressor.
export const VOICE_GATE_OPEN_DB: Record<NoiseGateLevel, number> = {
  gentle: -56,
  medium: -50,
  aggressive: -45,
};

// Histerese: só fecha quando o nível cai este tanto ABAIXO do limiar de
// abertura — fim de palavra e consoante surda (bem mais baixos que a vogal)
// não derrubam o gate no meio da frase.
export const VOICE_GATE_HYSTERESIS_DB = 6;

// Piso do gate fechado: nunca 0 (mudo total soa como corte abrupto e, sem
// ruído nenhum, o codec trata a pausa como silêncio digital). O supressor
// neural já tirou quase todo o ruído; o piso só limpa o resíduo.
export const VOICE_GATE_FLOOR: Record<NoiseGateLevel, number> = {
  gentle: 0.2, // ≈ -14dB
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

// Cliques de teclado (mecânico ou de membrana) concentram energia numa faixa
// larga de médios-agudos, tipicamente ~2-6kHz — bem perto do realce de
// presença acima. Um corte antes do realce evita que o boost some energia
// justo onde o clique vive, sem tocar nos graves/médios da voz. Duas bandas
// (em vez de uma só) cobrem tanto o "click" mais agudo de switches lineares
// quanto o "thock" mais grave de switches táteis/membrana — RNNoise sozinho
// não dá conta de transientes curtos (é treinado pra ruído contínuo, não
// picos de poucos ms), então esse corte estático continua fazendo parte do
// trabalho mesmo com a supressão neural ligada.
export const MIC_CLICK_CUT_HZ = 3000;
export const MIC_CLICK_CUT_DB = -6;
export const MIC_CLICK_CUT_Q = 1.1;
export const MIC_CLICK_CUT2_HZ = 1700;
export const MIC_CLICK_CUT2_DB = -4;
export const MIC_CLICK_CUT2_Q = 1.3;

// De-esser: sibilância ("s"/"ch") vive por volta de 5-8kHz, bem onde o realce
// de presença acima também mexe — sem esse corte, o boost de nitidez deixa a
// voz com "s" agressivo. Krisp/Discord sempre cortam isso; aqui é um corte
// estático (mesmo estilo dos outros filtros desta cadeia), não dinâmico, mas
// já evita o excesso mais comum.
export const MIC_DEESS_HZ = 6500;
export const MIC_DEESS_DB = -3.5;
export const MIC_DEESS_Q = 1.6;

// Limitador suave no fim da cadeia (depois do compressor/gate, antes de virar
// saída): o realce de presença + o compressor já empurram o nível pra cima,
// e sem isso um pico ocasional pode espetar e cortar (clipping) — o que soa
// muito pior do que qualquer ruído de fundo. Curva soft-clip (tanh(x·k)/k),
// não um limitador "duro": com k baixo a fala normal (a maior parte do
// tempo bem abaixo do topo da escala) atravessa quase sem coloração, e só
// os picos perto de 0dBFS são suavizados em vez de cortados.
export const MIC_LIMITER_DRIVE = 0.6;

// O padrão do navegador para Opus de voz mono fica bem abaixo disso e soa fino
// e comprimido perto do que o Discord entrega numa chamada normal. Opus mono
// pra fala satura a qualidade perceptível bem antes disso — não é um teto
// artificial baixo, é a faixa onde esse codec já entrega o resultado cheio.
export const MIC_MAX_BITRATE_BPS = 96000;

// Nivelador automático (leveler) — substitui o autoGainControl nativo do
// navegador, que é opaco, varia muito entre Chrome/Firefox/SO e reage rápido
// demais (pode "bombear" o volume durante a fala). Este roda devagar, olhando
// pro nível médio de VÁRIOS segundos, não sílaba a sílaba — o compressor já
// citado acima cuida do ataque rápido; o leveler só corrige o "alguém falando
// muito baixo/muito perto do microfone" ao longo do tempo, como um fader que
// um engenheiro de áudio vai ajustando aos poucos.
export const MIC_LEVELER_TARGET_DB = -18;
export const MIC_LEVELER_MAX_BOOST_DB = 9;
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

// Rótulos e ordem dos três modos expostos na UI (menu rápido + configurações).
// "light" = Desligado (só filtro nativo do navegador, sem supressor neural/gate),
// "balanced" = Padrão (RNNoise + gate suave — prioriza naturalidade),
// "strong" = Forte (GTCRN + gate na sensibilidade escolhida; RNNoise se o GTCRN
// não carregar). Exatamente UM supressor por vez: com o neural ligado o
// noiseSuppression nativo fica desligado (dois supressores em série deixam a
// voz robótica e picotada).
export const NOISE_SUPPRESSION_ORDER: NoiseSuppressionProfile[] = ["light", "balanced", "strong"];
export const NOISE_SUPPRESSION_LABELS: Record<NoiseSuppressionProfile, string> = {
  light: "Desligado",
  balanced: "Padrão",
  strong: "Forte",
};
// Desde 2026-10-28 o "Forte" roda inteiro no navegador (GTCRN em
// AudioWorklet) — o round-trip pro servidor (DeepFilterNet3, exceção
// documentada em CLAUDE.md) continua no código, mas desligado por padrão em
// room-client.tsx (CLOUD_VOICE_ENHANCE_ENABLED): numa chamada P2P ele só
// somava latência e buracos de jitter. Ver arquitetura.md, "Supressão de
// ruído no cliente".
export const NOISE_SUPPRESSION_DESCRIPTIONS: Record<NoiseSuppressionProfile, string> = {
  light: "Só o filtro de ruído nativo do navegador. Sua voz não passa pelo supressor neural.",
  balanced: "Supressor neural RNNoise no seu dispositivo + gate suave. Prioriza a naturalidade da voz.",
  strong: "Supressor neural GTCRN no seu dispositivo + gate mais firme: tira bem mais ventilador, teclado e ruído de rua, com a voz um pouco mais abafada. Nada sai do seu computador antes de ir para a chamada.",
};

// Supressor neural que cada perfil tenta primeiro ("light" não usa nenhum).
// O "Forte" cai pro RNNoise se o GTCRN (WASM com SIMD) não carregar.
export type NeuralSuppressor = "rnnoise" | "gtcrn";
export function neuralSuppressorFor(profile: NoiseSuppressionProfile): NeuralSuppressor | null {
  return profile === "strong" ? "gtcrn" : profile === "balanced" ? "rnnoise" : null;
}

export function usesRnnoise(profile: NoiseSuppressionProfile) {
  return profile !== "light";
}

// Nunca dois supressores em série: o nativo só entra quando não há neural.
export function usesNativeNoiseSuppression(profile: NoiseSuppressionProfile) {
  return profile === "light";
}

// FEC (correção de erro antecipada embutida no próprio Opus) não tem API JS
// própria; a única forma padrão de pedir é ajustar a linha `a=fmtp` do
// payload do Opus na descrição SDP antes de setLocalDescription. DTX
// (`usedtx=1`) foi retirado em 2026-10-28: com supressor neural + gate, toda
// pausa vira quase silêncio digital, o VAD interno do Opus para de mandar
// pacote e o começo da fala seguinte (sílaba baixa) é classificado como
// silêncio — somava ao "voz cortando". O navegador não liga DTX sozinho.
// Função pura e defensiva: se o SDP não tiver Opus (ou vier num formato
// inesperado), devolve exatamente o que recebeu, sem lançar — nunca pode ser
// a causa de uma negociação quebrar.
export function enableOpusFec(sdp: string): string {
  // A linha rtpmap INTEIRA (com o "/2" dos canais): casar só até "48000"
  // fazia a linha fmtp nova ser inserida no meio dela.
  const rtpmapMatch = sdp.match(/^a=rtpmap:(\d+) opus\/48000[^\r\n]*/im);
  if (!rtpmapMatch) return sdp;
  const payloadType = rtpmapMatch[1];
  const fmtpPattern = new RegExp(`^a=fmtp:${payloadType} (.+)$`, "im");
  const fmtpMatch = sdp.match(fmtpPattern);
  if (!fmtpMatch) {
    // Codec anunciado sem linha fmtp própria (raro, mas possível) — cria uma.
    return sdp.replace(rtpmapMatch[0], `${rtpmapMatch[0]}\r\na=fmtp:${payloadType} useinbandfec=1`);
  }
  let params = fmtpMatch[1];
  if (!/useinbandfec=/i.test(params)) params += ";useinbandfec=1";
  return sdp.replace(fmtpMatch[0], `a=fmtp:${payloadType} ${params}`);
}

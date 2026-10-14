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

export const STRONG_GATE_THRESHOLD_DB: Record<NoiseGateLevel, number> = {
  gentle: -55,
  medium: -48,
  aggressive: -42,
};

// Piso de ganho do gate fechado (silêncio): nunca foi 0 de propósito — um mudo
// total soa como um corte abrupto/artificial toda vez que alguém para de
// falar. Mas o piso precisa variar com o nível escolhido: "agressivo" é pra
// quem quer o ambiente (teclado, ventilador, rua) o mais inaudível possível
// no silêncio, então fecha bem mais do que "gentle".
export const STRONG_GATE_FLOOR: Record<NoiseGateLevel, number> = {
  gentle: 0.12, // ≈ -18dB
  medium: 0.05, // ≈ -26dB
  aggressive: 0.02, // ≈ -34dB
};

// Cliques de teclado são picos curtos (poucos ms) que podem cruzar o threshold
// do gate por um instante sem serem fala de verdade. Exigir esse tempo mínimo
// contínuo acima do threshold antes de abrir o gate distingue "clique" de
// "início de frase" — fechar continua imediato (não tem hold time).
export const STRONG_GATE_HOLD_MS = 70;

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
// "light" = Desligado (só filtro nativo do navegador, sem RNNoise/gate),
// "balanced" = Padrão (RNNoise, sem gate — prioriza naturalidade),
// "strong" = Forte (RNNoise + gate — mais agressivo contra ruído contínuo).
export const NOISE_SUPPRESSION_ORDER: NoiseSuppressionProfile[] = ["light", "balanced", "strong"];
export const NOISE_SUPPRESSION_LABELS: Record<NoiseSuppressionProfile, string> = {
  light: "Desligado",
  balanced: "Padrão",
  strong: "Forte",
};
// "strong" é a única exceção ao princípio "o backend nunca vê mídia" (ver
// CLAUDE.md e .claude/docs/arquitetura.md, seção "Aprimoramento de voz no
// backend"): o áudio do microfone passa por um round-trip 1:1 com o
// servidor (DeepFilterNet3 + VAD), nunca gravado, logado nem repassado a
// terceiros, e cai automaticamente pro processamento local (RNNoise + gate)
// se o servidor não responder a tempo ou a conexão degradar no meio da
// chamada. Religado em 2026-10-14 depois de corrigir o desempenho do
// backend (FFT própria com setup precomputado + ONNX single-threaded, ver
// arquitetura.md) — tinha sido desligado temporariamente por cortar a voz.
export const NOISE_SUPPRESSION_DESCRIPTIONS: Record<NoiseSuppressionProfile, string> = {
  light: "Mantém só o cancelamento de eco nativo do navegador. Sua voz não passa pelo supressor neural.",
  balanced: "Cancelamento de eco nativo + RNNoise equilibrado. Prioriza naturalidade da voz.",
  strong: "Sua voz passa por um aprimoramento neural no servidor (nunca gravado ou guardado) antes de ir pros outros participantes — reduz ventilador, teclado e ruído contínuo bem mais que o processamento local. Se o servidor não responder a tempo, cai automaticamente pro processamento local (RNNoise + gate).",
};

export function usesRnnoise(profile: NoiseSuppressionProfile) {
  return profile !== "light";
}

export function usesNativeNoiseSuppression(profile: NoiseSuppressionProfile) {
  return profile !== "balanced";
}

// FEC (correção de erro antecipada embutida no próprio Opus) e DTX
// (silêncio confortável — quase não manda pacote enquanto ninguém fala) não
// têm nenhuma API JS própria; a única forma padrão de pedir os dois é ajustar
// a linha `a=fmtp` do payload do Opus na descrição SDP antes de
// setLocalDescription. Função pura e defensiva: se o SDP não tiver Opus (ou
// vier num formato inesperado), devolve exatamente o que recebeu, sem lançar
// — nunca pode ser a causa de uma negociação quebrar.
export function enableOpusFecAndDtx(sdp: string): string {
  const rtpmapMatch = sdp.match(/^a=rtpmap:(\d+) opus\/48000/im);
  if (!rtpmapMatch) return sdp;
  const payloadType = rtpmapMatch[1];
  const fmtpPattern = new RegExp(`^a=fmtp:${payloadType} (.+)$`, "im");
  const fmtpMatch = sdp.match(fmtpPattern);
  if (!fmtpMatch) {
    // Codec anunciado sem linha fmtp própria (raro, mas possível) — cria uma.
    return sdp.replace(rtpmapMatch[0], `${rtpmapMatch[0]}\r\na=fmtp:${payloadType} useinbandfec=1;usedtx=1`);
  }
  let params = fmtpMatch[1];
  if (!/useinbandfec=/i.test(params)) params += ";useinbandfec=1";
  if (!/usedtx=/i.test(params)) params += ";usedtx=1";
  return sdp.replace(fmtpMatch[0], `a=fmtp:${payloadType} ${params}`);
}

// Regras de qualidade da transmissão de tela na malha P2P.
// Ficam fora do componente para poderem ser testadas sem navegador: é aritmética
// pura, e é ela que decide quanto upload cada participante custa a quem transmite.

// O Concord é usado por grupos pequenos e prioriza uma imagem 1080p legível.
// Cada par pode receber até 8 Mbps; com quatro espectadores o transmissor usa
// até 32 Mbps de upload. O piso evita que uma entrada nova derrube todo mundo
// para um vídeo borrado, mas a malha P2P ainda depende do upload real do host.
export const SCREEN_UPLOAD_BUDGET_KBPS = 32000;
export const SCREEN_MIN_KBPS = 3000;
export const SCREEN_MAX_KBPS = 8000;
export const SCREEN_LOSS_THRESHOLD = 0.08;
export const SCREEN_LOSS_PENALTY = 0.8;
// Mais curto que antes (era 1500) pra reagir mais rápido tanto ao warm-up
// (WARMUP_MS) quanto a mudanças reais de perda de pacote — não é o que
// resolve a demora do controle de congestionamento do WebRTC em si, mas
// evita que a NOSSA própria reação a ele vire um atraso extra.
export const SCREEN_TUNE_INTERVAL_MS = 700;

export const GAME_UPLOAD_BUDGET_KBPS = 16000;
export const GAME_MIN_KBPS = 1500;
export const GAME_MAX_KBPS = 4500;
export const GAME_LOSS_THRESHOLD = 0.04;
export const GAME_LOSS_PENALTY = 0.65;
export const GAME_DOWNSCALE_BELOW_KBPS = 4000;

// O controle de congestionamento do WebRTC (padrão em todo navegador) começa
// com uma estimativa de banda conservadora e sobe aos poucos — é assim em
// Discord/Zoom/Meet também, não dá pra "pular" via maxBitrate (é só um teto).
// O que dá pra evitar é a PARTE RUIM disso: pedir a resolução plena desde o
// primeiro quadro, que o encoder cumpre comprimindo pesado (quadriculado,
// borrado) enquanto a banda real ainda não chegou lá. Reduzir a resolução só
// nos primeiros segundos faz o mesmo bitrate baixo produzir uma imagem limpa
// e nítida (só que menor) em vez de uma imagem do tamanho certo mas horrível
// — e a primeira impressão de quem entra bate isso.
export const WARMUP_MS = 6000;

/** Fator adicional de redução de resolução durante o "aquecimento" da conexão
 * (primeiros `WARMUP_MS` da transmissão). 1 = resolução plena, sem redução. */
export function warmupScaleFor(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return 1;
  if (elapsedMs < WARMUP_MS * 0.4) return 2.25; // primeiros ~2,4s: ~854x480 a partir de 1080p
  if (elapsedMs < WARMUP_MS) return 1.5; // até 6s: ~1280x720
  return 1; // depois disso, resolução plena — o teto de bitrate já teve tempo de valer
}

/** Identidade da codificação pedida a um sender — o reajuste periódico só chama setParameters quando ela muda. */
export function screenEncodingKey(encoding: RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }, degradationPreference?: string): string {
  return [encoding.maxBitrate, encoding.maxFramerate, encoding.scaleResolutionDownBy, encoding.priority, encoding.networkPriority, degradationPreference].join("|");
}

export type ScreenQualityProfile = "clarity" | "game";
export type ScreenEncoding = {
  maxBitrate: number;
  maxFramerate: number;
  scaleResolutionDownBy: number;
  degradationPreference: RTCDegradationPreference;
};

// `peerCount` e `fractionLost` vêm de getStats e da malha, então podem chegar
// ausentes ou absurdos enquanto a conexão sobe; qualquer entrada inválida cai no
// caso conservador de um par sem perda.
export function screenEncodingFor(peerCount: number, fractionLost: number, profile: ScreenQualityProfile = "clarity", targetFps: number = 30): ScreenEncoding {
  const peers = Number.isFinite(peerCount) && peerCount > 0 ? Math.floor(peerCount) : 1;
  const loss = Number.isFinite(fractionLost) && fractionLost > 0 ? fractionLost : 0;
  const game = profile === "game";
  const budget = game ? GAME_UPLOAD_BUDGET_KBPS : SCREEN_UPLOAD_BUDGET_KBPS;
  const min = game ? GAME_MIN_KBPS : SCREEN_MIN_KBPS;
  const max = game ? GAME_MAX_KBPS : SCREEN_MAX_KBPS;
  const lossThreshold = game ? GAME_LOSS_THRESHOLD : SCREEN_LOSS_THRESHOLD;
  const lossPenalty = game ? GAME_LOSS_PENALTY : SCREEN_LOSS_PENALTY;
  const share = Math.round(budget / peers);
  const target = Math.min(max, Math.max(min, share));
  const kbps = loss > lossThreshold ? Math.max(min, Math.round(target * lossPenalty)) : target;
  // maxFramerate era fixo em 30 sempre — o seletor de 60fps do Concord Desktop
  // (e qualquer captura de origem com mais de 30fps) nunca tinha efeito
  // nenhum na transmissão de verdade: o encoder do WebRTC descartava tudo
  // acima de 30 aqui, mesmo recebendo quadros a 60fps de verdade da captura.
  const fps = Number.isFinite(targetFps) && targetFps > 0 ? Math.round(targetFps) : 30;
  return {
    maxBitrate: kbps * 1000,
    maxFramerate: fps,
    // Uma única codificação de gameplay em 1080p30 ainda é viável. A partir do
    // segundo espectador, a malha exige outra codificação simultânea; 720p30
    // evita saturar encoder/upload e é muito mais estável que quadros congelados.
    scaleResolutionDownBy: game && (peers > 1 || kbps < GAME_DOWNSCALE_BELOW_KBPS) ? 1.5 : 1,
    degradationPreference: game ? "maintain-framerate" : "maintain-resolution",
  };
}

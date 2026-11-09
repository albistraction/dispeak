// Regras de qualidade da transmissão de tela na malha P2P.
// Ficam fora do componente para poderem ser testadas sem navegador: é aritmética
// pura, e é ela que decide quanto upload cada participante custa a quem transmite.

// Simulcast no SFU (ADR 0003). A camada cheia é exatamente a codificação de sempre; a camada pequena (metade da
// resolução, ¼ dos pixels) existe só para o espectador cujo download não aguenta a cheia, e o SFU escolhe por
// espectador. 1 = sem simulcast (reversão).
export const SFU_SIMULCAST_LAYERS = 2;
// A camada pequena recebe ¼ do teto da cheia (proporcional aos pixels), sem passar de 2,5 Mbps (720p já cabe) e
// sem cair abaixo de 300 kbps (abaixo disso o encoder entrega borrão).
export const SIMULCAST_LOW_SHARE = 0.25;
export const SIMULCAST_LOW_MIN_KBPS = 300;
export const SIMULCAST_LOW_MAX_KBPS = 2500;

/** Teto da camada pequena para um teto da cheia; null com o simulcast desligado. */
export function simulcastLowBitrate(fullBitrateBps: number, layers: number = SFU_SIMULCAST_LAYERS): number | null {
  if (layers < 2 || !Number.isFinite(fullBitrateBps) || fullBitrateBps <= 0) return null;
  const kbps = Math.round(Math.min(SIMULCAST_LOW_MAX_KBPS, Math.max(SIMULCAST_LOW_MIN_KBPS, (fullBitrateBps / 1000) * SIMULCAST_LOW_SHARE)));
  return Math.min(kbps * 1000, fullBitrateBps);
}

// Webcam: 720p30, o mesmo teto que o Chromium já usa por padrão para 720p (2,5 Mbps). Antes nada era fixado e a
// prioridade ficava a padrão; agora a voz (prioridade alta) passa na frente da webcam (média) quando falta banda.
export const CAMERA_MAX_BITRATE_BPS = 2_500_000;
export const CAMERA_MAX_FRAMERATE = 30;

// O Concord é usado por grupos pequenos e prioriza uma imagem 1080p legível.
// Cada par pode receber até 8 Mbps; com quatro espectadores o transmissor usa
// até 32 Mbps de upload. O piso evita que uma entrada nova derrube todo mundo
// para um vídeo borrado, mas a malha P2P ainda depende do upload real do host.
export const SCREEN_UPLOAD_BUDGET_KBPS = 32000;
export const SCREEN_MIN_KBPS = 3000;
export const SCREEN_MAX_KBPS = 8000;
// A 60 fps cada quadro recebe metade dos bits de 30 fps; 8 Mbps deixava texto e movimento borrados. Com 1 ou 2
// espectadores (ou pelo SFU, que é um fluxo só) a Nitidez a 60 fps sobe até 15 Mbps; com mais gente o orçamento divide.
export const SCREEN_MAX_60FPS_KBPS = 15000;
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

// Quando falta banda ou CPU, o que o encoder sacrifica. "Nitidez" segura a
// resolução (Full HD) e deixa a cadência cair — inclusive a 60 fps: antes os
// 60 fps forçavam maintain-framerate e a imagem encolhia (1280×688 vindo de
// 1920×1032). "Jogo" e a captura de jogo do Concord Desktop seguram a cadência.
export function screenDegradationPreference(profile: ScreenQualityProfile, desktopGameCapture = false): RTCDegradationPreference {
  return desktopGameCapture || profile === "game" ? "maintain-framerate" : "maintain-resolution";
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
  const fps = Number.isFinite(targetFps) && targetFps > 0 ? Math.round(targetFps) : 30;
  const max = game ? GAME_MAX_KBPS : fps > 30 ? SCREEN_MAX_60FPS_KBPS : SCREEN_MAX_KBPS;
  const lossThreshold = game ? GAME_LOSS_THRESHOLD : SCREEN_LOSS_THRESHOLD;
  const lossPenalty = game ? GAME_LOSS_PENALTY : SCREEN_LOSS_PENALTY;
  const share = Math.round(budget / peers);
  const target = Math.min(max, Math.max(min, share));
  const kbps = loss > lossThreshold ? Math.max(min, Math.round(target * lossPenalty)) : target;
  // maxFramerate era fixo em 30 sempre — o seletor de 60fps do Concord Desktop
  // (e qualquer captura de origem com mais de 30fps) nunca tinha efeito
  // nenhum na transmissão de verdade: o encoder do WebRTC descartava tudo
  // acima de 30 aqui, mesmo recebendo quadros a 60fps de verdade da captura.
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

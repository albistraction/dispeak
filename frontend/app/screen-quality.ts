// Regras de qualidade da transmissão de tela na malha P2P.
// Ficam fora do componente para poderem ser testadas sem navegador: é aritmética
// pura, e é ela que decide quanto upload cada participante custa a quem transmite.

// Simulcast no SFU (ADR 0003). A camada cheia ("f") é exatamente a codificação de sempre; a de reserva ("h") existe
// só para o espectador cujo download não aguenta a cheia, e o SFU escolhe por espectador. 1 = sem simulcast.
export const SFU_SIMULCAST_LAYERS = 2;

// A reserva depende do conteúdo (revisão de 2026-11-09, com base em quem mede compartilhamento de tela):
// - TEXTO (perfil Nitidez): resolução cheia e cadência baixa. Texto em metade da resolução fica ilegível; menos
//   quadros na resolução cheia continuam legíveis (o mesmo raciocínio do maintain-resolution que o Chromium usa
//   para tela). Medido no banco de testes: o Chromium codifica as duas camadas H.264 na mesma resolução.
// - MOVIMENTO (Jogo, captura nativa, webcam): metade da resolução e a mesma cadência (maintain-framerate).
// A reserva é barata de propósito: o WebRTC enche primeiro as camadas de baixo, então uma reserva cara roubaria
// upload da camada cheia quando a banda aperta (medido: com a banda subindo, "h" já tinha o teto enquanto "f" não).
export const SIMULCAST_TEXT_FPS = 8;
export const SIMULCAST_TEXT_SHARE = 0.2;
export const SIMULCAST_TEXT_MIN_KBPS = 500;
export const SIMULCAST_TEXT_MAX_KBPS = 1500;
export const SIMULCAST_MOTION_SHARE = 0.25;
export const SIMULCAST_MOTION_MIN_KBPS = 300;
export const SIMULCAST_MOTION_MAX_KBPS = 2500;

export type SimulcastLowLayer = { maxBitrate: number; maxFramerate: number; scaleResolutionDownBy: number };

/** A camada de reserva para uma camada cheia; null com o simulcast desligado ou entrada inválida. */
export function simulcastLowLayer(fullBitrateBps: number, fullFramerate: number, motion: boolean, fullScale = 1, layers: number = SFU_SIMULCAST_LAYERS): SimulcastLowLayer | null {
  if (layers < 2 || !Number.isFinite(fullBitrateBps) || fullBitrateBps <= 0) return null;
  const fps = Number.isFinite(fullFramerate) && fullFramerate > 0 ? Math.round(fullFramerate) : 30;
  const scale = Number.isFinite(fullScale) && fullScale >= 1 ? fullScale : 1;
  const [share, min, max] = motion ? [SIMULCAST_MOTION_SHARE, SIMULCAST_MOTION_MIN_KBPS, SIMULCAST_MOTION_MAX_KBPS] : [SIMULCAST_TEXT_SHARE, SIMULCAST_TEXT_MIN_KBPS, SIMULCAST_TEXT_MAX_KBPS];
  const kbps = Math.round(Math.min(max, Math.max(min, (fullBitrateBps / 1000) * share)));
  return {
    maxBitrate: Math.min(kbps * 1000, fullBitrateBps),
    maxFramerate: motion ? fps : Math.min(SIMULCAST_TEXT_FPS, fps),
    scaleResolutionDownBy: motion ? scale * 2 : scale,
  };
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
// Teto da Nitidez a 60 fps = o mesmo de 30 fps (decisão do dono, 2026-11-10). Antes subia a 15 Mbps; medido no log da
// transmissão: pelo SFU, quem assistia não segurava 15 Mbps estável, o SFU alternava entre a camada cheia (~15 Mbps) e
// a reserva (~1,5 Mbps) a cada poucos segundos, e cada troca congelava 1–4,6 s esperando quadro-chave. A 8 Mbps a mesma
// transmissão chegava estável. Conteúdo a 24 fps (filme) não usa os bits extras; a 60 fps com movimento rápido a imagem
// fica um pouco mais suave que a 15 Mbps. Não é remendo de desempenho: é o teto escolhido para a transmissão.
export const SCREEN_MAX_60FPS_KBPS = SCREEN_MAX_KBPS;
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

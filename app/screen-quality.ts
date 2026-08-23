// Regras de qualidade da transmissão de tela na malha P2P.
// Ficam fora do componente para poderem ser testadas sem navegador: é aritmética
// pura, e é ela que decide quanto upload cada participante custa a quem transmite.

// O orçamento é dividido entre os pares, mas o piso por fluxo vence quando os
// dois conflitam: acima de SCREEN_UPLOAD_BUDGET_KBPS / SCREEN_MIN_KBPS pares
// (hoje 10) o upload total passa do orçamento de propósito, porque dividir mais
// só produziria vídeo inassistível para todo mundo.
export const SCREEN_UPLOAD_BUDGET_KBPS = 6000;
export const SCREEN_MIN_KBPS = 600;
export const SCREEN_MAX_KBPS = 2500;
export const SCREEN_LOSS_THRESHOLD = 0.05;
export const SCREEN_LOSS_PENALTY = 0.6;
export const SCREEN_HALF_RESOLUTION_BELOW_KBPS = 1200;
export const SCREEN_TUNE_INTERVAL_MS = 4000;

export type ScreenEncoding = { maxBitrate: number; scaleResolutionDownBy: number };

// `peerCount` e `fractionLost` vêm de getStats e da malha, então podem chegar
// ausentes ou absurdos enquanto a conexão sobe; qualquer entrada inválida cai no
// caso conservador de um par sem perda.
export function screenEncodingFor(peerCount: number, fractionLost: number): ScreenEncoding {
  const peers = Number.isFinite(peerCount) && peerCount > 0 ? Math.floor(peerCount) : 1;
  const loss = Number.isFinite(fractionLost) && fractionLost > 0 ? fractionLost : 0;
  const share = Math.round(SCREEN_UPLOAD_BUDGET_KBPS / peers);
  const target = Math.min(SCREEN_MAX_KBPS, Math.max(SCREEN_MIN_KBPS, share));
  const kbps = loss > SCREEN_LOSS_THRESHOLD ? Math.max(SCREEN_MIN_KBPS, Math.round(target * SCREEN_LOSS_PENALTY)) : target;
  return { maxBitrate: kbps * 1000, scaleResolutionDownBy: kbps < SCREEN_HALF_RESOLUTION_BELOW_KBPS ? 2 : 1 };
}

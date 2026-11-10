// Resgate de quadro-chave de quem assiste pelo SFU (2026-11-10). Medido no log da transmissão: um pacote perdido que o
// SFU não retransmite (NACK pedido 8–9 vezes por segundo, nada chega) deixa todos os quadros seguintes sem completar;
// o Chrome só desiste e pede quadro-chave (PLI) depois de ~2,5 s, e a imagem fica parada esse tempo todo. Aqui o
// padrão é reconhecido em ~0,6 s — bytes chegando, retransmissão pedida, nenhum quadro completo — e o quadro-chave é
// pedido na hora (RTCRtpScriptTransformer.sendKeyFrameRequest, no worker de E2EE). Puro: tests/keyframe-rescue.test.mjs.

export const KEYFRAME_RESCUE_POLL_MS = 300;
/** Tempo sem quadro completo, com bytes chegando e NACK pendente, para pedir o quadro-chave. */
export const KEYFRAME_RESCUE_STALL_MS = 600;
/** Sem NACK: todos os pacotes chegaram, mas nenhum quadro completa (ex.: um quadro descartado na decifragem depois de
 *  uma troca de camada, medido em 2026-11-10 — 3 s parado). Espera mais, para não confundir com um quadro-chave grande. */
export const KEYFRAME_RESCUE_SILENT_STALL_MS = 1_200;
/** Intervalo mínimo entre dois pedidos para a mesma faixa (o quadro-chave grande leva um tempo para chegar). */
export const KEYFRAME_RESCUE_COOLDOWN_MS = 1_500;

export type KeyframeRescueProbe = { framesReceived: number; bytesReceived: number; nackCount: number };
export type KeyframeRescueState = { frames: number; bytes: number; nackAtAdvance: number; advancedAt: number; requestedAt: number };

export function stepKeyframeRescue(previous: KeyframeRescueState | undefined, probe: KeyframeRescueProbe, now: number): { state: KeyframeRescueState; request: boolean } {
  const requestedAt = previous?.requestedAt ?? Number.NEGATIVE_INFINITY;
  if (!previous || probe.framesReceived > previous.frames || probe.bytesReceived < previous.bytes) {
    return { state: { frames: probe.framesReceived, bytes: probe.bytesReceived, nackAtAdvance: probe.nackCount, advancedAt: now, requestedAt }, request: false };
  }
  // Sem byte novo é tela parada (nenhum quadro sendo mandado) ou transporte caído: não é este caso.
  const bytesFlowing = probe.bytesReceived > previous.bytes;
  // Sem NACK novo desde o último quadro, pode ser só um quadro-chave grande ainda chegando inteiro: espera mais.
  const waitingRetransmission = probe.nackCount > previous.nackAtAdvance;
  const stalledFor = now - previous.advancedAt;
  const stalled = waitingRetransmission ? stalledFor >= KEYFRAME_RESCUE_STALL_MS : stalledFor >= KEYFRAME_RESCUE_SILENT_STALL_MS;
  const request = bytesFlowing && stalled && now - requestedAt >= KEYFRAME_RESCUE_COOLDOWN_MS;
  return { state: { ...previous, bytes: probe.bytesReceived, requestedAt: request ? now : requestedAt }, request };
}

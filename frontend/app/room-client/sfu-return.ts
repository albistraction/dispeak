// Volta ao SFU depois da reserva P2P (2026-11-10). Antes, quem assistia e caía no P2P (sessão SFU que não abriu,
// assinatura que falhou) nunca mais tentava o SFU, e quem transmitia nunca desfazia o pedido: a tela seguia
// direto, com o upload dela multiplicado por espectador e rajadas de perda (medido: 900 pacotes perdidos de uma
// vez, 3,4 s congelado). Agora quem assiste tenta o SFU de novo em segundo plano e, quando consegue, pede a
// quem transmite que solte a cópia P2P (release_mesh_fallback). Puro, testado em tests/sfu-return.test.mjs.

/** 5 s, 10 s, 20 s, 40 s e depois a cada 60 s (com variação), enquanto a pessoa estiver assistindo pelo P2P. */
export const SFU_RETURN_BACKOFF = { baseMs: 5_000, capMs: 60_000 } as const;

/** Mesma conta de computeBackoffDelayMs (connection-recovery.ts): dobra a cada tentativa, teto, variação de ±20 %. */
export function sfuReturnDelayMs(attempt: number, random: () => number = Math.random): number {
  const capped = Math.min(SFU_RETURN_BACKOFF.baseMs * 2 ** Math.max(0, attempt), SFU_RETURN_BACKOFF.capMs);
  return Math.max(0, Math.round(capped + capped * 0.2 * (random() * 2 - 1)));
}

/** Nas primeiras tentativas (5 + 10 + 20 s) a volta não exige a transmissão já na tela: medido em 2026-11-10, o SFU
 *  falhou, o pedido de P2P saiu e a imagem por P2P só chegou 33 s depois — a volta via "ninguém assistindo" e desistia,
 *  deixando a pessoa 20 min no P2P. */
export const SFU_RETURN_GRACE_ATTEMPTS = 3;

/** A volta ao SFU continua valendo? Para quando a transmissão acaba, deixa de ser anunciada no SFU ou a pessoa para de assistir. */
export function sfuReturnStillWanted(state: { announced: boolean; stopped: boolean; watching: boolean; attempt: number }): boolean {
  if (!state.announced || state.stopped) return false;
  return state.watching || state.attempt <= SFU_RETURN_GRACE_ATTEMPTS;
}

/** Uma faixa de vídeo que está de fato trazendo imagem (viva e sem "muted", que é como o navegador marca a falta de pacotes). */
export function videoReceiving(tracks: readonly Pick<MediaStreamTrack, "readyState" | "muted">[]): boolean {
  return tracks.some((track) => track.readyState === "live" && !track.muted);
}

/**
 * Chegou a cópia P2P de uma transmissão que já está tocando pelo SFU (o pedido de P2P saiu na primeira falha e a
 * tentativa seguinte no SFU deu certo antes de o P2P chegar): mantém o SFU e solta o P2P. Se o SFU não está
 * trazendo imagem (a publicação de quem transmite caiu e ele abriu a ponte P2P), o P2P assume como sempre.
 */
export function keepSfuOverMesh(state: { subscribedOnSfu: boolean; waitingToReturn: boolean; sfuVideoReceiving: boolean }): boolean {
  return state.subscribedOnSfu && !state.waitingToReturn && state.sfuVideoReceiving;
}

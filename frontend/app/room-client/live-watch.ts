// Pedido de "Assistir" uma transmissão (botão Ao vivo da sidebar, seletor da
// sala). A mídia quase nunca está pronta no clique: quem vem de fora ainda
// precisa entrar na voz, abrir a malha, receber o anúncio e assinar a faixa no
// SFU (ou pedir o fallback P2P). O player abre NA HORA em "Conectando…" e esta
// máquina decide o resto: abrir quando a fonte chegar, repetir o pedido uma vez
// se demorar e, se nunca chegar, mostrar um erro claro com "Tentar de novo".
// Pura (sem DOM nem React) para o teste executar (tests/live-watch.test.mjs).
export type LiveWatchKind = "screen" | "camera" | "sync";
export type LiveWatchRequest = { userId: string; kind: LiveWatchKind };
export type LiveWatchState =
  | { phase: "idle" }
  | { phase: "connecting"; request: LiveWatchRequest; startedAt: number; attempt: number }
  | { phase: "failed"; request: LiveWatchRequest; attempt: number };

export const LIVE_WATCH_IDLE: LiveWatchState = { phase: "idle" };
/** Espera por tentativa — cobre entrar na voz, ICE e a assinatura no SFU com folga. */
export const LIVE_WATCH_ATTEMPT_MS = 12_000;
/** Tentativas automáticas antes de mostrar o erro (a segunda repete o pedido da mídia). */
export const LIVE_WATCH_MAX_ATTEMPTS = 2;

export function startLiveWatch(request: LiveWatchRequest, now: number): LiveWatchState {
  return { phase: "connecting", request, startedAt: now, attempt: 1 };
}

export type LiveWatchTimeout = { next: LiveWatchState; action: "retry" | "fail" | "none" };

/** O tempo da tentativa acabou: repete o pedido (action "retry") ou desiste com erro ("fail"). */
export function liveWatchTimedOut(state: LiveWatchState, now: number): LiveWatchTimeout {
  if (state.phase !== "connecting") return { next: state, action: "none" };
  if (state.attempt >= LIVE_WATCH_MAX_ATTEMPTS) return { next: { phase: "failed", request: state.request, attempt: state.attempt }, action: "fail" };
  return { next: { phase: "connecting", request: state.request, startedAt: now, attempt: state.attempt + 1 }, action: "retry" };
}

/** "Tentar de novo" depois do erro recomeça a contagem do zero. */
export function retryLiveWatch(state: LiveWatchState, now: number): LiveWatchState {
  return state.phase === "idle" ? state : startLiveWatch(state.request, now);
}

export type LiveWatchSources = {
  localUserId: string;
  remote: readonly { id: string; userId: string; kind: "screen" | "camera" }[];
  localScreen: boolean;
  localCamera: boolean;
  sync: boolean;
};

export type LiveWatchMatch = { type: "remote"; id: string } | { type: "local"; kind: "screen" | "camera" } | { type: "sync" } | null;

/** Qual fonte atende ao pedido agora (null = ainda não chegou). */
export function matchLiveWatch(request: LiveWatchRequest, sources: LiveWatchSources): LiveWatchMatch {
  if (request.kind === "sync") return sources.sync ? { type: "sync" } : null;
  if (request.userId === sources.localUserId) return (request.kind === "screen" ? sources.localScreen : sources.localCamera) ? { type: "local", kind: request.kind } : null;
  const remote = sources.remote.find((item) => item.userId === request.userId && item.kind === request.kind);
  return remote ? { type: "remote", id: remote.id } : null;
}

export function liveWatchTitle(state: LiveWatchState): string {
  if (state.phase === "idle") return "";
  const what = state.request.kind === "sync" ? "a sessão sincronizada" : state.request.kind === "camera" ? "a webcam" : "a transmissão";
  if (state.phase === "failed") return `Não foi possível abrir ${what}`;
  return state.request.kind === "sync" ? "Conectando à sessão sincronizada…" : state.request.kind === "camera" ? "Conectando à webcam…" : "Conectando à transmissão…";
}

export function liveWatchDescription(state: LiveWatchState, displayName: string): string {
  if (state.phase === "failed") return `${displayName ? `A mídia de ${displayName}` : "A mídia"} não chegou. Talvez a transmissão tenha acabado ou a conexão esteja instável.`;
  if (state.phase === "connecting") return state.attempt > 1 ? "Está demorando mais que o normal. Pedindo a mídia de novo…" : displayName ? `Abrindo o que ${displayName} está mostrando.` : "Abrindo a mídia ao vivo.";
  return "";
}

// Máquina de estados da conexão da chamada, em camadas (2026-11-01). Pura —
// sem DOM, sem React — para o teste executar (tests/call-connection-state.test.mjs).
//
// Bug real corrigido: "conectado" era só a INTENÇÃO local
// (`isConnectedToVoice = Boolean(activeVoiceChannelId)`). A pessoa sumia da
// sala para os outros (lease perdido, revisão do roster descartada) e o próprio
// cliente seguia "Voz conectada", com o dock de desconectar e assistindo a
// transmissão. Ninguém sai da chamada em silêncio, mas a UI só
// diz "conectada" quando é verdade; senão avisa e continua tentando.
//
// Camadas (cada uma com a própria fonte de verdade em room-client.tsx):
//  - voz: a sinalização (signal_ready confirmado) + a malha P2P agregada;
//  - presença: o servidor confirmou que a sessão está no roster global
//    (signal_ready e heartbeat_ack com rosterActive);
//  - SFU: a sessão do Cloudflare Realtime usada pela tela;
//  - tela: a minha transmissão (ao vivo, recuperando, ponte P2P, falhou).
import type { CallStatus, SignalingPhase } from "./connection-recovery";

export type VoicePhase = "idle" | "connecting" | "connected" | "degraded" | "recovering" | "offline-retrying";
export type SfuPhase = "idle" | "connecting" | "connected" | "recovering" | "failed";
// "waiting": a tela está pronta mas ainda não há quem a receba (sozinho na DM antes de o par conectar, ou sem SFU no deploy e sem pares).
export type ScreenPhase = "idle" | "starting" | "live" | "waiting" | "recovering" | "mesh-fallback" | "stopped";

export type CallConnectionState = {
  /** `flapping`: a sessão foi perdida (4012) mais de uma vez em pouco tempo — aviso que fica até a janela passar. */
  voice: { phase: VoicePhase; nextRetryAt: number | null; flapping: boolean };
  presence: "confirmed" | "unconfirmed";
  sfu: SfuPhase;
  screen: { phase: ScreenPhase; error: string | null };
};

export const CALL_CONNECTION_IDLE: CallConnectionState = { voice: { phase: "idle", nextRetryAt: null, flapping: false }, presence: "unconfirmed", sfu: "idle", screen: { phase: "idle", error: null } };

/** Backoff da reconexão da voz: 1 s → 8 s, com jitter, SEM limite de tentativas (computeBackoffDelayMs em connection-recovery.ts). */
export const VOICE_RECONNECT_BACKOFF = { baseMs: 1000, capMs: 8000 } as const;
/** Backoff da recuperação da tela pelo SFU: 1 s → 30 s, com jitter, enquanto a tela estiver ligada. */
export const SCREEN_RECOVERY_BACKOFF = { baseMs: 1000, capMs: 30_000 } as const;
/** Tentativas rápidas no SFU antes de abrir a ponte P2P (a recuperação continua no SFU em paralelo). */
export const SCREEN_MESH_BRIDGE_AFTER_ATTEMPTS = 2;
/** Sem SFU e sem ponte P2P entregando por este tempo, desiste de vez: para a tela e avisa (nunca "ao vivo" mentindo). */
export const SCREEN_RECOVERY_GIVE_UP_MS = 3 * 60_000;

export type CallConnectionInputs = {
  /** Há uma sala de voz ativa (a intenção do usuário). */
  inVoice: boolean;
  signaling: SignalingPhase;
  /** aggregateCallStatus(peers, signaling). */
  callStatus: CallStatus;
  /** A sinalização ficou fora além da janela de 60 s: a malha foi desmontada, mas a chamada segue tentando voltar. */
  offlineRetrying: boolean;
  /** Alguma sessão já foi confirmada neste episódio de voz (distingue "Conectando…" de "Reconectando…"). */
  everConfirmed: boolean;
  nextRetryAt: number | null;
  /** Dois 4012 (lease perdido) em menos de SESSION_LOST_REPEAT_WINDOW_MS. */
  sessionFlapping?: boolean;
  /** O servidor confirmou a presença no roster global (signal_ready; heartbeat_ack.rosterActive). */
  presenceConfirmed: boolean;
  sfu: { phase: "connecting" | "connected" | "recovering" | "failed" | "closed" | null; recovering: boolean };
  screen: { sharing: boolean; starting: boolean; viaSfu: boolean; viaMesh: boolean; meshIsBridge: boolean; recovering: boolean; error: string | null; sfuAvailable?: boolean; peers?: number };
};

export function deriveVoicePhase(input: Pick<CallConnectionInputs, "inVoice" | "signaling" | "callStatus" | "offlineRetrying" | "everConfirmed">): VoicePhase {
  if (!input.inVoice) return "idle";
  if (input.offlineRetrying || input.signaling === "failed") return "offline-retrying";
  if (input.signaling === "connected") return input.callStatus === "degraded" || input.callStatus === "failed" ? "degraded" : "connected";
  if (input.signaling === "recovering") return "recovering";
  return input.everConfirmed ? "recovering" : "connecting";
}

export function deriveCallConnectionState(input: CallConnectionInputs): CallConnectionState {
  const voicePhase = deriveVoicePhase(input);
  if (voicePhase === "idle") return CALL_CONNECTION_IDLE;
  const presence = input.presenceConfirmed && input.signaling === "connected" ? "confirmed" : "unconfirmed";
  const sfu: SfuPhase = input.sfu.recovering ? "recovering"
    : input.sfu.phase === "connected" ? "connected"
      : input.sfu.phase === "connecting" ? "connecting"
        : input.sfu.phase === "recovering" ? "recovering"
          : input.sfu.phase === "failed" ? "failed"
            : "idle";
  const { screen } = input;
  let screenPhase: ScreenPhase;
  if (!screen.sharing) screenPhase = screen.error ? "stopped" : "idle";
  else if (screen.starting) screenPhase = "starting";
  else if (screen.recovering) screenPhase = screen.viaMesh && screen.meshIsBridge ? "mesh-fallback" : "recovering";
  else if (screen.viaSfu) screenPhase = sfu === "connected" || sfu === "connecting" ? "live" : "recovering";
  else if (screen.viaMesh) screenPhase = screen.meshIsBridge ? "mesh-fallback" : "live";
  // Sem transporte nenhum só é "recuperando" se havia para onde mandar: sem SFU no deploy e sem pares
  // (ou sozinho na DM antes de o par conectar), a tela só está esperando quem a receba.
  else screenPhase = screen.sfuAvailable === false || screen.peers === 0 ? "waiting" : "recovering";
  return {
    voice: { phase: voicePhase, nextRetryAt: voicePhase === "connected" || voicePhase === "degraded" ? null : input.nextRetryAt, flapping: Boolean(input.sessionFlapping) },
    presence,
    sfu,
    screen: { phase: screenPhase, error: screenPhase === "stopped" ? screen.error : null },
  };
}

export function sameCallConnectionState(left: CallConnectionState, right: CallConnectionState): boolean {
  return left.voice.phase === right.voice.phase && left.voice.nextRetryAt === right.voice.nextRetryAt && left.voice.flapping === right.voice.flapping && left.presence === right.presence
    && left.sfu === right.sfu && left.screen.phase === right.screen.phase && left.screen.error === right.screen.error;
}

export type ConnectionTone = "good" | "warning" | "danger";

/** Rótulo do dock de voz. "Voz conectada" só com a voz conectada E a presença confirmada pelo servidor. */
export function dockVoiceLabel(state: CallConnectionState): { text: string; tone: ConnectionTone } {
  const { phase } = state.voice;
  if (phase === "connected") return state.presence === "confirmed" && !state.voice.flapping ? { text: "Voz conectada", tone: "good" } : { text: "Conexão instável", tone: "warning" };
  if (state.voice.flapping && (phase === "recovering" || phase === "connecting")) return { text: "Sem conexão — tentando de novo", tone: "danger" };
  if (phase === "degraded") return { text: "Conexão instável", tone: "warning" };
  if (phase === "recovering") return { text: "Reconectando…", tone: "warning" };
  if (phase === "connecting") return { text: "Conectando…", tone: "warning" };
  if (phase === "offline-retrying") return { text: "Sem conexão — tentando de novo", tone: "danger" };
  // "idle" com o dock à vista (ele só aparece com uma sala de voz ativa) é o instante entre o clique em entrar e a sala
  // começar a conectar: antes saía "Voz desconectada" em vermelho por um momento a cada entrada.
  return { text: "Conectando…", tone: "warning" };
}

export type DockQuality = "good" | "fair" | "poor";
type DockPingSample = { status?: string | null; quality: DockQuality };

/** Cor do rótulo do dock. Fora de "Voz conectada", manda o tom do estado. Conectada, vale o ping, mas só de uma amostra
 *  medida COM a voz conectada: a primeira amostra sai no clique em entrar, com a malha ainda "offline", e pintava
 *  "Voz conectada" de vermelho até a amostra seguinte (5 s depois). */
export function dockVoiceQuality(tone: ConnectionTone, sample: DockPingSample | undefined): DockQuality {
  if (tone === "warning") return "fair";
  if (tone === "danger") return "poor";
  if (!sample || (sample.status !== "connected" && sample.status !== "degraded")) return "good";
  return sample.quality;
}

/** Selo da minha transmissão; null sem transmissão (nem falha recente). */
export function screenBadge(state: CallConnectionState): { text: string; tone: "live" | "warning" | "failed"; title: string } | null {
  switch (state.screen.phase) {
    case "live": return { text: "Ao vivo", tone: "live", title: "Sua transmissão está chegando a quem assiste." };
    case "waiting": return { text: "Ao vivo", tone: "live", title: "Ninguém está recebendo ainda: a transmissão vai para quem entrar na chamada." };
    case "starting": return { text: "Iniciando", tone: "warning", title: "Abrindo a transmissão…" };
    case "recovering": return { text: "Recuperando", tone: "warning", title: "A transmissão caiu; tentando de novo sozinha." };
    case "mesh-fallback": return { text: "Ao vivo · P2P", tone: "warning", title: "A transmissão está indo direto para cada pessoa enquanto o servidor de transmissão não volta." };
    case "stopped": return { text: "Falhou", tone: "failed", title: state.screen.error ?? "A transmissão parou." };
    default: return null;
  }
}

// M1: o 4012 (lease perdido) faz o cliente entrar de novo como sessão nova. Se
// ele se repete em menos de SESSION_LOST_REPEAT_WINDOW_MS, algo impede a sessão
// de viver (timers estrangulados, Redis fora): em vez de "sai e entra" em laço,
// o segundo 4012 espera SESSION_LOST_LONG_RETRY_MS e mostra um aviso que fica.
// O primeiro usa um jitter largo (1–6 s) para uma queda do Redis que derruba
// todo mundo de uma vez não virar uma avalanche de reentradas no mesmo instante.
export const SESSION_LOST_REPEAT_WINDOW_MS = 5 * 60_000;
export const SESSION_LOST_LONG_RETRY_MS = 60_000;
export function sessionLostRetry(previousLostAt: number | null, now: number, random: () => number = Math.random): { repeated: boolean; delayMs: number } {
  const repeated = previousLostAt !== null && now - previousLostAt < SESSION_LOST_REPEAT_WINDOW_MS;
  return repeated ? { repeated, delayMs: SESSION_LOST_LONG_RETRY_MS + Math.round(random() * 15_000) } : { repeated, delayMs: 1000 + Math.round(random() * 5000) };
}

// Republicação contínua da MINHA tela (revisão de 2026-11-01, A2): roda sobre
// uma sessão já resolvida, por tentativas espaçadas (SCREEN_RECOVERY_BACKOFF),
// e nunca segura a promise de sessão que as assinaturas esperam — a
// recuperação da SESSÃO tem teto curto (SfuRecoveryController, 3 tentativas).
export type ScreenRepublishAction = "stop" | "fail" | "wait" | "publish";
export function screenRepublishStep(input: { wantsSfu: boolean; published: boolean; sessionRecovering: boolean; expired: boolean }): ScreenRepublishAction {
  if (!input.wantsSfu || input.published) return "stop";
  if (input.expired) return "fail";
  // Uma recuperação de sessão em voo já republica; esta tentativa espera a próxima janela em vez de publicar em paralelo.
  return input.sessionRecovering ? "wait" : "publish";
}

// A3/M4: toda tentativa de publicar a tela (publicação inicial, nova tentativa,
// recuperação, republicação depois de sessão nova) ganha uma época. Depois de
// CADA await ela confere se ainda é a vigente — senão desiste (e desfaz o que
// publicou), em vez de produzir uma segunda publicação concorrente.
export function screenPublishStillCurrent(input: { attemptEpoch: number; currentEpoch: number; sameStream: boolean; sessionStillCurrent: boolean; sessionRecovering: boolean; ownedByRecovery: boolean }): boolean {
  return input.attemptEpoch === input.currentEpoch && input.sameStream && input.sessionStillCurrent && (input.ownedByRecovery || !input.sessionRecovering);
}

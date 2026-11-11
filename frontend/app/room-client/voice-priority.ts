// Prioridade da voz sobre a transmissão de tela (2026-10-31). Numa chamada
// real o ping da voz foi a 469 ms enquanto alguém transmitia: a tela enchia o
// upload de quem transmitia e a fila no roteador (bufferbloat) atrasava a voz
// de todo mundo. O controle de congestionamento do WebRTC só enxerga a própria
// conexão (a do SFU), não os pares de voz que dividem o mesmo upload.
//
// Duas decisões, só sobre o teto de bitrate da tela (nunca resolução/fps):
// - stepVoicePriority: o ping da voz (ou do envio da tela) passou da linha de
//   base por um tempo, ou o envio está perdendo pacote → baixa o teto em
//   degraus; estável por um bom tempo → sobe devagar.
// - stepUploadCeiling: o upload estimado (availableOutgoingBitrate do
//   GoogCC) do PeerConnection de publicação no SFU define um teto com folga.
// O menor teto vence (effectiveScreenKbps). Histerese forte e intervalo
// mínimo entre mudanças: cada setParameters reconfigura o encoder, e repetir
// isso travava a transmissão (commit 4dc4c32). Puro — sem DOM — para o teste
// executar (tests/voice-priority.test.mjs).

/** Ping acima da linha de base que conta como congestionamento… */
export const PRIORITY_RTT_EXCESS_MS = 150;
/** …e abaixo do qual a rede volta a contar como calma (a faixa entre os dois segura o teto onde está). */
export const PRIORITY_CALM_EXCESS_MS = 60;
export const PRIORITY_LOSS = 0.05;
export const PRIORITY_CALM_LOSS = 0.02;
/** Congestionamento seguido por este tempo antes de cada degrau para baixo. */
export const PRIORITY_SUSTAIN_MS = 4000;
/** Nunca duas mudanças de teto mais perto que isto. */
export const PRIORITY_MIN_CHANGE_MS = 5000;
/** Calma seguida por este tempo antes de cada degrau para cima. */
export const PRIORITY_RECOVER_MS = 10_000;
export const PRIORITY_STEP_DOWN = 0.7;
export const PRIORITY_STEP_UP = 1.1;
/** Piso do teto da tela: abaixo disso a imagem desaba (mesmo piso do SFU em sfu-sdp.ts). */
export const PRIORITY_FLOOR_KBPS = 1500;
/** Janela da linha de base: o menor ping visto nos últimos 3 minutos. */
export const RTT_BASELINE_WINDOW_MS = 180_000;
/** Intervalo entre leituras do controle (o reajuste da tela roda a cada 700 ms; a leitura da malha é mais cara). */
export const PRIORITY_SAMPLE_MS = 1000;

export type PriorityReason = "voice-rtt" | "send-rtt" | "loss";
export type CeilingReason = PriorityReason | "upload";
export const CEILING_REASON_LABELS: Record<CeilingReason, string> = { "voice-rtt": "ping da voz subiu", "send-rtt": "ping do envio subiu", loss: "perda no envio", upload: "upload estimado" };

type RttPoint = { at: number; rttMs: number };

/** Mínimo deslizante (fila monotônica): cada ponto novo descarta os mais velhos que a janela e os maiores que ele. */
export function pushRttBaseline(points: RttPoint[], at: number, rttMs: number, windowMs = RTT_BASELINE_WINDOW_MS): RttPoint[] {
  return [...points.filter((point) => at - point.at <= windowMs && point.rttMs < rttMs), { at, rttMs }];
}

export type VoicePriorityState = { factor: number; reason: PriorityReason | null; voiceBase: RttPoint[]; sendBase: RttPoint[]; congestedSince: number | null; calmSince: number | null; changedAt: number | null; excessMs: number };
export const VOICE_PRIORITY_IDLE: VoicePriorityState = { factor: 1, reason: null, voiceBase: [], sendBase: [], congestedSince: null, calmSince: null, changedAt: null, excessMs: 0 };

/** `voiceRttMs`: o MENOR ping entre os pares da malha — só sobe junto quando a causa é a ponta em comum (o seu upload).
 *  `sendRttMs`/`lossFraction`: do sender da tela no SFU (null na malha). */
export type PrioritySample = { at: number; voiceRttMs: number | null; sendRttMs: number | null; lossFraction: number | null };

const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** Um passo do controle. `nominalKbps` é o teto que a qualidade escolhida pediria sem ele (o piso nunca passa dele). */
export function stepVoicePriority(state: VoicePriorityState, sample: PrioritySample, nominalKbps: number, floorKbps = PRIORITY_FLOOR_KBPS): { state: VoicePriorityState; changed: boolean } {
  const { at } = sample;
  const voiceBase = sample.voiceRttMs === null ? state.voiceBase : pushRttBaseline(state.voiceBase, at, sample.voiceRttMs);
  const sendBase = sample.sendRttMs === null ? state.sendBase : pushRttBaseline(state.sendBase, at, sample.sendRttMs);
  const voiceExcess = sample.voiceRttMs === null ? 0 : sample.voiceRttMs - voiceBase[0].rttMs;
  const sendExcess = sample.sendRttMs === null ? 0 : sample.sendRttMs - sendBase[0].rttMs;
  const loss = sample.lossFraction ?? 0;
  const cause: PriorityReason | null = voiceExcess > PRIORITY_RTT_EXCESS_MS ? "voice-rtt" : sendExcess > PRIORITY_RTT_EXCESS_MS ? "send-rtt" : loss > PRIORITY_LOSS ? "loss" : null;
  const calm = voiceExcess < PRIORITY_CALM_EXCESS_MS && sendExcess < PRIORITY_CALM_EXCESS_MS && loss < PRIORITY_CALM_LOSS;
  const next: VoicePriorityState = { ...state, voiceBase, sendBase, congestedSince: cause ? state.congestedSince ?? at : null, calmSince: calm ? state.calmSince ?? at : null, excessMs: Math.max(voiceExcess, sendExcess) };
  const sinceChange = next.changedAt === null ? Infinity : at - next.changedAt;
  const minFactor = nominalKbps > floorKbps ? floorKbps / nominalKbps : 1;
  if (cause && at - (next.congestedSince as number) >= PRIORITY_SUSTAIN_MS && sinceChange >= PRIORITY_MIN_CHANGE_MS && next.factor > minFactor + 0.001) {
    // o próximo degrau exige outros 4 s de congestionamento já com o teto novo
    return { state: { ...next, factor: round3(Math.max(minFactor, next.factor * PRIORITY_STEP_DOWN)), reason: cause, changedAt: at, congestedSince: at }, changed: true };
  }
  if (next.factor < 1 && calm && at - (next.calmSince as number) >= PRIORITY_RECOVER_MS && sinceChange >= PRIORITY_RECOVER_MS) {
    const factor = round3(Math.min(1, next.factor * PRIORITY_STEP_UP));
    return { state: { ...next, factor: factor >= 0.999 ? 1 : factor, reason: factor >= 0.999 ? null : next.reason, changedAt: at, calmSince: at }, changed: true };
  }
  return { state: next, changed: false };
}

/** Ping da voz alto enquanto transmite: o aviso "Sua transmissão pode estar saturando seu upload". */
export function uploadSaturationSuspected(state: VoicePriorityState): boolean {
  return state.congestedSince !== null || state.reason !== null;
}

/** Parte do upload estimado que a tela pode usar (a folga é da voz). */
export const UPLOAD_CEILING_SHARE = 0.75;
/** Enviando pelo menos isto da estimativa, ela é um limite de verdade do link (e não só "1,5× o que está indo"). */
export const UPLOAD_TRUST_SEND_RATIO = 0.8;
/**
 * Enviando pelo menos isto do teto em vigor, quem segura o envio é o próprio teto,
 * não o link: a amostra não serve para baixar mais. Sem isto o teto se
 * realimentava — o corte fazia o WebRTC reduzir a resolução e marcar
 * qualityLimitationReason = "bandwidth", a estimativa parava de subir (não há o
 * que mandar) e cada amostra "confiável" descia o teto mais um degrau até o piso.
 * Medido em 2026-11-01: 1080p60 de CS2 preso em ~2,25 Mbps com ping estável e 0% de perda.
 */
export const UPLOAD_APP_LIMITED_RATIO = 0.85;
/** Teto pelo upload abaixo desta fração do pedido = avisar quem transmite (uma vez). */
export const UPLOAD_LOW_RATIO = 0.6;

export type UploadCeilingState = { ceilingKbps: number | null; changedAt: number | null; availableKbps: number | null };
export const UPLOAD_CEILING_IDLE: UploadCeilingState = { ceilingKbps: null, changedAt: null, availableKbps: null };
/** `sentKbps`: o envio de vídeo somando TODAS as camadas do simulcast — é o que se compara com a estimativa, que cobre o
 *  envio inteiro (antes era só a camada maior e, com a reserva "h", o controle decidia pelo número errado).
 *  `topLayerKbps`: só a camada cheia ("f"), a única que o teto limita direto; ausente = sem simulcast, vale `sentKbps`. */
export type UploadSample = { at: number; availableKbps: number | null; sentKbps: number | null; topLayerKbps?: number | null; limitation: string | null };

const roundDown50 = (kbps: number) => Math.floor(kbps / 50) * 50;

/** O GoogCC não sobe a estimativa muito acima do que está sendo confirmado, então ela só vale como teto quando o envio
 *  encosta nela (ou o encoder diz que o limite é a banda). Folga clara entre o envio e a estimativa = tenta subir o teto. */
export function stepUploadCeiling(state: UploadCeilingState, sample: UploadSample, nominalKbps: number, floorKbps = PRIORITY_FLOOR_KBPS): { state: UploadCeilingState; changed: boolean } {
  const { at, availableKbps, sentKbps } = sample;
  if (availableKbps === null || !(availableKbps > 0) || sentKbps === null) return { state: { ...state, availableKbps: availableKbps ?? state.availableKbps }, changed: false };
  const base = { ...state, availableKbps };
  const sinceChange = state.changedAt === null ? Infinity : at - state.changedAt;
  const current = Math.min(state.ceilingKbps ?? nominalKbps, nominalKbps);
  // "bandwidth" do WebRTC não prova nada aqui: o nosso próprio teto também o produz.
  // O teto é o maxBitrate da camada cheia: quem encosta nele é ela, não a soma com a reserva.
  const limitedByOwnCeiling = state.ceilingKbps !== null && (sample.topLayerKbps ?? sentKbps) >= state.ceilingKbps * UPLOAD_APP_LIMITED_RATIO;
  const trusted = !limitedByOwnCeiling && sentKbps >= availableKbps * UPLOAD_TRUST_SEND_RATIO;
  const target = Math.max(Math.min(floorKbps, nominalKbps), roundDown50(availableKbps * UPLOAD_CEILING_SHARE));
  if (trusted && target < current * 0.9 && sinceChange >= PRIORITY_MIN_CHANGE_MS) return { state: { ...base, ceilingKbps: target, changedAt: at }, changed: true };
  if (!trusted && state.ceilingKbps !== null && sinceChange >= PRIORITY_RECOVER_MS) {
    const raised = roundDown50(state.ceilingKbps * PRIORITY_STEP_UP);
    return { state: { ...base, ceilingKbps: raised >= nominalKbps ? null : raised, changedAt: at }, changed: true };
  }
  return { state: base, changed: false };
}

/** Teto efetivo (kbps): o menor entre o pedido, o da prioridade da voz e o do upload, nunca abaixo do piso (nem acima do pedido). */
export function effectiveScreenKbps(nominalKbps: number, factor: number, uploadCeilingKbps: number | null, floorKbps = PRIORITY_FLOOR_KBPS): number {
  const floor = Math.min(floorKbps, nominalKbps);
  const capped = Math.min(nominalKbps, factor < 1 ? nominalKbps * factor : nominalKbps, uploadCeilingKbps ?? nominalKbps);
  return capped >= nominalKbps ? nominalKbps : Math.max(floor, roundDown50(capped));
}

/** Motivo do teto em vigor (o que mais aperta), para o painel de depuração e o popover; null = sem teto. */
export function screenCeilingReason(nominalKbps: number, priority: VoicePriorityState, upload: UploadCeilingState): CeilingReason | null {
  const byPriority = priority.factor < 1 ? nominalKbps * priority.factor : Infinity;
  const byUpload = upload.ceilingKbps ?? Infinity;
  if (byPriority === Infinity && byUpload === Infinity) return null;
  return byUpload < byPriority ? "upload" : priority.reason ?? "voice-rtt";
}

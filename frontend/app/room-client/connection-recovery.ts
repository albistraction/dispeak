// Matemática pura de recuperação de conexão (sinalização WS, malha ICE e
// agregação de status). Nada aqui toca `window`, `WebSocket` ou
// `RTCPeerConnection` — é testável em Node puro (ver
// tests/connection-recovery.test.mjs), no mesmo espírito de
// app/playback-sync.ts e app/screen-quality.ts.

export type SignalingPhase = "idle" | "connecting" | "connected" | "recovering" | "failed";
export type CallStatus = "offline" | "waiting" | "connecting" | "recovering" | "connected" | "degraded" | "failed";

export type PeerConnectionSnapshot = {
  connection: RTCPeerConnectionState;
  ice?: RTCIceConnectionState;
};

/**
 * Decide quem cede numa colisão de ofertas (glare) do "perfect negotiation".
 * A escolha precisa ser determinística e simétrica: os dois lados comparam os
 * mesmos dois `sessionId` e têm que chegar a papéis opostos. O par "educado"
 * (`polite`) aceita a oferta recebida e descarta a própria (rollback); o
 * "não educado" ignora a oferta recebida e mantém a própria em voo.
 *
 * Mantém a mesma ordenação já usada para decidir quem reinicia o ICE primeiro
 * (`localeCompare` entre os dois `sessionId`), só invertendo o sentido: o
 * mesmo lado que já "age primeiro" no restart (id menor) também é o
 * "impolite" aqui, para não introduzir uma segunda regra de desempate.
 */
export function isPolitePeer(localSessionId: string, remoteSessionId: string): boolean {
  return localSessionId.localeCompare(remoteSessionId) > 0;
}

export type OfferCollisionInput = {
  polite: boolean;
  /** Uma oferta local já está em voo (entre `createOffer()` e `setLocalDescription` resolver — signalingState ainda não mudou nesse intervalo). */
  makingOffer: boolean;
  /** Estamos no meio de `setRemoteDescription(answer)` — janela extra de instabilidade em alguns navegadores. */
  isSettingRemoteAnswerPending: boolean;
  signalingState: RTCSignalingState;
};
export type OfferCollisionDecision = {
  /** Chegou uma oferta enquanto este lado também estava negociando. */
  collision: boolean;
  /** Este lado deve descartar a oferta recebida e manter a própria (glare, lado "não educado"). */
  ignoreOffer: boolean;
  /** Este lado deve fazer rollback da própria oferta antes de aceitar a recebida (glare, lado "educado"). */
  shouldRollback: boolean;
};

/**
 * Decisão central do "perfect negotiation" ao receber uma oferta. Aplicar
 * uma resposta remota é uma janela em que uma oferta nova já pode ser
 * aceita; portanto `isSettingRemoteAnswerPending` torna o peer pronto, não
 * cria uma colisão artificial.
 */
export function decideOfferCollision(input: OfferCollisionInput): OfferCollisionDecision {
  const readyForOffer = !input.makingOffer && (input.signalingState === "stable" || input.isSettingRemoteAnswerPending);
  const collision = !readyForOffer;
  const ignoreOffer = collision && !input.polite;
  return { collision, ignoreOffer, shouldRollback: collision && !ignoreOffer && input.signalingState !== "stable" };
}

export type BackoffOptions = { baseMs: number; capMs: number; jitterRatio?: number };

/**
 * Backoff exponencial com jitter simétrico (±jitterRatio) em torno do valor
 * já limitado pelo teto. `random` é injetável para testes determinísticos.
 */
export function computeBackoffDelayMs(attempt: number, options: BackoffOptions, random: () => number = Math.random): number {
  const exponential = options.baseMs * 2 ** Math.max(0, attempt);
  const capped = Math.min(exponential, options.capMs);
  const jitterRatio = options.jitterRatio ?? 0.2;
  const jitter = capped * jitterRatio * (random() * 2 - 1);
  return Math.max(0, Math.round(capped + jitter));
}

/**
 * Uma rota ICE só é considerada "recuperada" (e o contador de tentativas de
 * restart pode zerar) depois de ficar `connected`/`completed` por pelo menos
 * `stabilityWindowMs` seguidos. Sem isso, uma rota direta que oscila entre
 * `connected` e `disconnected` a cada poucos segundos nunca acumula tentativas
 * suficientes para acionar o fallback para relay (`shouldForceRelay`) — ela
 * "reseta" o contador a cada vez que toca `connected`, mesmo que caia de novo
 * um segundo depois.
 */
export function iceRouteIsStable(stableSinceMs: number | null, nowMs: number, stabilityWindowMs: number): boolean {
  return stableSinceMs !== null && nowMs - stableSinceMs >= stabilityWindowMs;
}

export function shouldForceRelay(attempts: number, threshold: number): boolean {
  return attempts > threshold;
}

/**
 * Só derruba peers/mídia local depois que a sinalização passa
 * `graceMs` sem conseguir reabrir o WebSocket. Antes disso a chamada
 * continua com os `RTCPeerConnection` que já existem — a sinalização é só o
 * canal de controle para entrar/sair, o áudio/vídeo já estabelecido não
 * depende dela para continuar fluindo.
 */
export function shouldTeardownAfterSignalingLoss(disconnectedAtMs: number, nowMs: number, graceMs: number): boolean {
  return nowMs - disconnectedAtMs >= graceMs;
}

/**
 * Candidatos trickle ICE podem chegar depois que um ICE restart já instalou
 * outra remoteDescription. Aplicar um candidato da geração anterior provoca
 * `Unknown ufrag` e, pior, pode alimentar o watchdog que recria o peer em
 * loop. Quando ambos os lados expõem o usernameFragment, só aceitamos o
 * candidato se ele pertencer a uma das credenciais ICE do SDP remoto atual.
 * Navegadores antigos que omitem o campo continuam compatíveis.
 */
export function iceCandidateMatchesRemoteDescription(candidate: RTCIceCandidateInit, description: RTCSessionDescriptionInit | null): boolean {
  // Alguns navegadores não preenchem `usernameFragment`, embora mantenham o
  // atributo `ufrag` no texto do candidato. Aproveita esse fallback para não
  // deixar passar justamente o candidato obsoleto visto nos logs do Firefox.
  const candidateUfrag = candidate.usernameFragment?.trim()
    || candidate.candidate.match(/(?:^|\s)ufrag\s+([^\s]+)/i)?.[1]?.trim();
  const sdp = description?.sdp;
  if (!candidateUfrag || !sdp) return true;
  const remoteUfrags = new Set(
    [...sdp.matchAll(/^a=ice-ufrag:([^\r\n]+)$/gm)]
      .map((match) => match[1]?.trim())
      .filter((value): value is string => Boolean(value)),
  );
  return remoteUfrags.size === 0 || remoteUfrags.has(candidateUfrag);
}

/**
 * Estado visível ao usuário. Corrige o problema de tratar "um peer conectado"
 * como "a chamada inteira está bem": com `degraded` a UI pode continuar
 * mostrando "conectado" no geral mas sinalizar problema pontual por
 * participante (ver `perPeerStatus`).
 */
export function aggregateCallStatus(peers: PeerConnectionSnapshot[], signaling: SignalingPhase): CallStatus {
  if (signaling === "failed" && peers.length === 0) return "failed";
  if (peers.length === 0) {
    if (signaling === "connected") return "waiting";
    if (signaling === "recovering") return "recovering";
    if (signaling === "connecting") return "connecting";
    return "offline";
  }
  const anyConnected = peers.some((peer) => peer.connection === "connected");
  const anyTroubled = peers.some((peer) => peer.connection === "failed" || peer.connection === "disconnected" || peer.ice === "failed" || peer.ice === "disconnected");
  const allConnected = peers.every((peer) => peer.connection === "connected");
  const allFailed = peers.every((peer) => peer.connection === "failed");
  if (signaling === "recovering") return "recovering";
  if (allFailed) return "failed";
  if (allConnected) return "connected";
  if (anyConnected && anyTroubled) return "degraded";
  if (anyConnected) return "connecting";
  return "connecting";
}

/**
 * Decide se um `signal_ready` representa a retomada da MESMA sessão ou uma
 * sessão genuinamente nova — comparando sempre contra o último `sessionId`
 * CONFIRMADO por um `signal_ready` anterior, nunca contra o `sessionId`
 * CANDIDATO devolvido pelo ticket desta própria tentativa (ver
 * app/room-client/voice-signal-connection.ts e VoiceSignalConnection.onTicket).
 *
 * Bug real corrigido: a versão anterior gravava o `sessionId` do ticket numa
 * ref ANTES do WebSocket sequer abrir. Como o `sessionId` final do
 * `signal_ready` é sempre o mesmo que o ticket já prometeu (resumido ou não),
 * comparar "id do ticket desta tentativa" com "id do signal_ready desta
 * mesma tentativa" é uma comparação trivial que SEMPRE dá igual — nunca
 * detecta de verdade uma retomada que falhou (backend não conseguiu segurar a
 * vaga e emitiu um sessionId novo), preservando um RTCPeerConnection órfão
 * que os outros participantes já haviam fechado.
 */
export function decideSessionResumption(previousConfirmedSessionId: string, newSessionId: string): boolean {
  return previousConfirmedSessionId !== "" && previousConfirmedSessionId === newSessionId;
}

/** Status individual exibido por participante — nunca escondido atrás do agregado. */
export function perPeerStatus(peer: PeerConnectionSnapshot): "connecting" | "connected" | "recovering" | "failed" {
  if (peer.connection === "connected") return "connected";
  if (peer.connection === "failed" || peer.connection === "closed") return "failed";
  if (peer.connection === "disconnected" || peer.ice === "disconnected" || peer.ice === "failed") return "recovering";
  return "connecting";
}

const sdpAttributeValues = (sdp: string | null | undefined, attribute: string): Set<string> =>
  new Set([...(sdp ?? "").matchAll(new RegExp(`^a=${attribute}:([^\r\n]+)$`, "gm"))].map((match) => match[1].trim().toLowerCase()).filter(Boolean));

const shareNothing = (left: Set<string>, right: Set<string>) => left.size > 0 && right.size > 0 && ![...right].some((value) => left.has(value));

/**
 * A oferta recebida veio de um RTCPeerConnection NOVO do outro lado (ele
 * recriou a conexão do zero — watchdog, recarregou a malha): o certificado
 * DTLS (`a=fingerprint`) não tem nada em comum com o da descrição remota que
 * já tínhamos. A conexão antiga daqui ficou órfã; responder por ela falhava
 * (ou deixava a mídia muda) e só o watchdog de 15 s desfazia o nó — e então
 * era a vez de este lado recriar e o outro falhar. Quem recebe recria a
 * própria conexão na hora e responde pela nova: converge numa ida e volta.
 * Sem fingerprint em algum dos lados, não conclui nada (false).
 */
export function offerComesFromNewConnection(currentRemoteSdp: string | null | undefined, offerSdp: string | null | undefined): boolean {
  return shareNothing(sdpAttributeValues(currentRemoteSdp, "fingerprint"), sdpAttributeValues(offerSdp, "fingerprint"));
}

/**
 * A oferta recebida reinicia o ICE (credenciais `a=ice-ufrag` todas novas em
 * relação à descrição remota atual). Quando o outro lado já está refazendo a
 * rota, este lado adia o próprio reinício: dois reinícios cruzados, um logo
 * depois do outro, só recomeçam a coleta de candidatos e atrasam a volta do áudio.
 */
export function offerRestartsIce(currentRemoteSdp: string | null | undefined, offerSdp: string | null | undefined): boolean {
  return shareNothing(sdpAttributeValues(currentRemoteSdp, "ice-ufrag"), sdpAttributeValues(offerSdp, "ice-ufrag"));
}

/**
 * Oferta sem resposta: o backend só entrega sinalização a um socket aberto,
 * então uma oferta (ou a resposta dela) enviada enquanto o outro lado
 * reconectava o WebSocket se perde. Sem reenviar, a conexão ficava em
 * `have-local-offer` para sempre: tela/webcam nunca chegavam àquele par, o
 * reinício de ICE desistia (exige `stable`) e o lado "não educado" passava a
 * ignorar toda oferta recebida. Espera 4 s, 8 s e depois 15 s entre reenvios.
 */
export function offerResendDelayMs(resends: number): number {
  return Math.min(15_000, 4_000 * 2 ** Math.max(0, resends));
}

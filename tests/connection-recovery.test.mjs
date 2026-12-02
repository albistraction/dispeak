import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateCallStatus,
  computeBackoffDelayMs,
  decideOfferCollision,
  decideSessionResumption,
  iceCandidateMatchesRemoteDescription,
  iceRouteIsStable,
  isPolitePeer,
  offerComesFromNewConnection,
  offerResendDelayMs,
  offerRestartsIce,
  perPeerStatus,
  shouldForceRelay,
  shouldTeardownAfterSignalingLoss,
  classifyTicketFailure,
  closeCodeForcesFreshSession,
  resumeSessionIdFor,
  shouldHardResetVoice,
  HARD_RESET_COOLDOWN_MS,
} from "../frontend/app/room-client/connection-recovery.ts";

test("isPolitePeer é determinístico e simétrico entre os dois lados", () => {
  assert.equal(isPolitePeer("aaa", "bbb"), false);
  assert.equal(isPolitePeer("bbb", "aaa"), true);
  // Os dois lados, olhando o mesmo par de sessionId, nunca podem concordar em
  // ser educados (ou os dois cedem e a oferta se perde) nem os dois serem
  // grosseiros (glare nunca resolve).
  assert.notEqual(isPolitePeer("session-1", "session-2"), isPolitePeer("session-2", "session-1"));
});

test("computeBackoffDelayMs cresce exponencialmente até o teto e aplica jitter limitado", () => {
  const noJitter = () => 0.5; // random()*2-1 = 0 -> sem desvio
  assert.equal(computeBackoffDelayMs(0, { baseMs: 1000, capMs: 8000 }, noJitter), 1000);
  assert.equal(computeBackoffDelayMs(1, { baseMs: 1000, capMs: 8000 }, noJitter), 2000);
  assert.equal(computeBackoffDelayMs(2, { baseMs: 1000, capMs: 8000 }, noJitter), 4000);
  assert.equal(computeBackoffDelayMs(10, { baseMs: 1000, capMs: 8000 }, noJitter), 8000);

  for (const attempt of [0, 1, 2, 3, 8]) {
    const withMaxJitter = computeBackoffDelayMs(attempt, { baseMs: 1000, capMs: 8000, jitterRatio: 0.3 }, () => 1);
    const withMinJitter = computeBackoffDelayMs(attempt, { baseMs: 1000, capMs: 8000, jitterRatio: 0.3 }, () => 0);
    assert.ok(withMaxJitter >= withMinJitter);
    assert.ok(withMaxJitter <= 8000 * 1.3);
    assert.ok(withMinJitter >= 0);
  }
});

test("iceRouteIsStable exige a janela inteira de estabilidade antes de considerar recuperado", () => {
  assert.equal(iceRouteIsStable(null, 100_000, 30_000), false);
  assert.equal(iceRouteIsStable(100_000, 110_000, 30_000), false);
  assert.equal(iceRouteIsStable(100_000, 130_000, 30_000), true);
  assert.equal(iceRouteIsStable(100_000, 129_999, 30_000), false);
});

test("shouldForceRelay só depois de ultrapassar o limite de tentativas", () => {
  assert.equal(shouldForceRelay(1, 2), false);
  assert.equal(shouldForceRelay(2, 2), false);
  assert.equal(shouldForceRelay(3, 2), true);
});

test("shouldTeardownAfterSignalingLoss respeita a janela de tolerância", () => {
  assert.equal(shouldTeardownAfterSignalingLoss(0, 30_000, 60_000), false);
  assert.equal(shouldTeardownAfterSignalingLoss(0, 60_000, 60_000), true);
  assert.equal(shouldTeardownAfterSignalingLoss(0, 90_000, 60_000), true);
});

test("descarta candidato ICE de uma negociação antiga pelo ufrag", () => {
  const currentDescription = {
    type: "offer",
    sdp: "v=0\r\na=group:BUNDLE 0\r\na=ice-ufrag:geracao-atual\r\n",
  };
  assert.equal(iceCandidateMatchesRemoteDescription({ candidate: "candidate:1 1 udp 1 127.0.0.1 9 typ host", usernameFragment: "geracao-atual" }, currentDescription), true);
  assert.equal(iceCandidateMatchesRemoteDescription({ candidate: "candidate:2 1 udp 1 127.0.0.1 9 typ host", usernameFragment: "geracao-antiga" }, currentDescription), false);
  assert.equal(iceCandidateMatchesRemoteDescription({ candidate: "candidate:3 1 udp 1 127.0.0.1 9 typ host ufrag geracao-antiga" }, currentDescription), false, "também lê o ufrag do texto do candidato no Firefox");
  assert.equal(iceCandidateMatchesRemoteDescription({ candidate: "candidate:4 1 udp 1 127.0.0.1 9 typ host" }, currentDescription), true, "mantém compatibilidade com navegadores que não informam ufrag");
});

test("aggregateCallStatus nunca reporta 'connected' se algum par está com problema", () => {
  assert.equal(aggregateCallStatus([{ connection: "connected" }], "connected"), "connected");
  assert.equal(
    aggregateCallStatus([{ connection: "connected" }, { connection: "disconnected" }], "connected"),
    "degraded",
  );
  assert.equal(aggregateCallStatus([{ connection: "failed" }, { connection: "failed" }], "connected"), "failed");
  assert.equal(aggregateCallStatus([], "recovering"), "recovering");
  assert.equal(aggregateCallStatus([{ connection: "connected" }], "recovering"), "recovering");
  assert.equal(aggregateCallStatus([], "connected"), "waiting");
  assert.equal(aggregateCallStatus([], "idle"), "offline");
  assert.equal(aggregateCallStatus([{ connection: "new" }], "connecting"), "connecting");
});

test("perPeerStatus expõe o problema por participante mesmo com o agregado bom", () => {
  assert.equal(perPeerStatus({ connection: "connected" }), "connected");
  assert.equal(perPeerStatus({ connection: "disconnected" }), "recovering");
  assert.equal(perPeerStatus({ connection: "connecting", ice: "failed" }), "recovering");
  assert.equal(perPeerStatus({ connection: "failed" }), "failed");
  assert.equal(perPeerStatus({ connection: "closed" }), "failed");
  assert.equal(perPeerStatus({ connection: "new" }), "connecting");
});

test("decideOfferCollision: sem colisão, aceita a oferta normalmente", () => {
  const decision = decideOfferCollision({ polite: false, makingOffer: false, isSettingRemoteAnswerPending: false, signalingState: "stable" });
  assert.deepEqual(decision, { collision: false, ignoreOffer: false, shouldRollback: false });
});

test("decideOfferCollision: colisão com o lado educado faz rollback e aceita a oferta recebida", () => {
  const decision = decideOfferCollision({ polite: true, makingOffer: true, isSettingRemoteAnswerPending: false, signalingState: "have-local-offer" });
  assert.deepEqual(decision, { collision: true, ignoreOffer: false, shouldRollback: true });
});

test("decideOfferCollision: colisão com o lado não educado ignora a oferta recebida sem rollback", () => {
  const decision = decideOfferCollision({ polite: false, makingOffer: true, isSettingRemoteAnswerPending: false, signalingState: "have-local-offer" });
  assert.deepEqual(decision, { collision: true, ignoreOffer: true, shouldRollback: false });
});

test("decideOfferCollision: makingOffer sozinho já conta como colisão mesmo com signalingState ainda 'stable'", () => {
  // Janela entre createOffer() e setLocalDescription resolver: o navegador
  // ainda não mudou o signalingState, mas já há uma oferta local em voo.
  const decision = decideOfferCollision({ polite: false, makingOffer: true, isSettingRemoteAnswerPending: false, signalingState: "stable" });
  assert.equal(decision.collision, true);
  assert.equal(decision.ignoreOffer, true);
});

test("decideOfferCollision: uma resposta remota pendente mantém o peer pronto para uma nova oferta", () => {
  const decision = decideOfferCollision({ polite: true, makingOffer: false, isSettingRemoteAnswerPending: true, signalingState: "stable" });
  assert.deepEqual(decision, { collision: false, ignoreOffer: false, shouldRollback: false });
});

test("decideOfferCollision: qualquer signalingState fora de stable conta como colisão, não só have-local-offer", () => {
  for (const signalingState of ["have-remote-offer", "have-local-pranswer", "have-remote-pranswer", "closed"]) {
    const decision = decideOfferCollision({ polite: false, makingOffer: false, isSettingRemoteAnswerPending: false, signalingState });
    assert.equal(decision.collision, true, `signalingState ${signalingState} deveria contar como colisão`);
  }
});

test("decideSessionResumption: mesmo id do último signal_ready CONFIRMADO é retomada", () => {
  assert.equal(decideSessionResumption("session-1", "session-1"), true);
});

test("decideSessionResumption: id diferente do confirmado é sessão nova", () => {
  assert.equal(decideSessionResumption("session-1", "session-2"), false);
});

test("decideSessionResumption: primeira conexão da montagem (sem confirmado anterior) nunca é retomada", () => {
  assert.equal(decideSessionResumption("", "session-1"), false);
});

test("decideSessionResumption: nunca compara contra o candidato do ticket desta MESMA tentativa (regressão do bug real)", () => {
  // Cenário do bug: o código antigo gravava o id do ticket na ref ANTES do
  // signal_ready confirmar, então "id anterior" e "id novo" eram sempre o
  // mesmo valor lido da MESMA tentativa — a comparação nunca podia detectar
  // uma retomada que falhou de verdade. Aqui simulamos a sequência CORRETA:
  // o "anterior" vem de uma tentativa passada, current vem da tentativa atual.
  const confirmedFromPreviousAttempt = "session-old";
  const ticketPromisedForThisAttempt = "session-old"; // backend conseguiu segurar a vaga
  assert.equal(decideSessionResumption(confirmedFromPreviousAttempt, ticketPromisedForThisAttempt), true);
  const ticketPromisedAfterVagaExpirou = "session-new";
  assert.equal(decideSessionResumption(confirmedFromPreviousAttempt, ticketPromisedAfterVagaExpirou), false);
});

const sdpWith = (fingerprint, ufrag) => [
  "v=0",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111",
  `a=ice-ufrag:${ufrag}`,
  `a=fingerprint:sha-256 ${fingerprint}`,
  "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
  `a=ice-ufrag:${ufrag}`,
  `a=fingerprint:sha-256 ${fingerprint}`,
  "",
].join("\r\n");

test("offerComesFromNewConnection: certificado DTLS trocado = o par recriou a conexão", () => {
  assert.equal(offerComesFromNewConnection(sdpWith("AA:BB", "u1"), sdpWith("CC:DD", "u2")), true);
});

test("offerComesFromNewConnection: renegociação e reinício de ICE da mesma conexão não contam", () => {
  assert.equal(offerComesFromNewConnection(sdpWith("AA:BB", "u1"), sdpWith("AA:BB", "u1")), false);
  assert.equal(offerComesFromNewConnection(sdpWith("AA:BB", "u1"), sdpWith("aa:bb", "u2")), false);
});

test("offerComesFromNewConnection: sem descrição anterior ou sem fingerprint não conclui nada", () => {
  assert.equal(offerComesFromNewConnection(null, sdpWith("AA:BB", "u1")), false);
  assert.equal(offerComesFromNewConnection(undefined, sdpWith("AA:BB", "u1")), false);
  assert.equal(offerComesFromNewConnection(sdpWith("AA:BB", "u1"), "v=0\r\n"), false);
  assert.equal(offerComesFromNewConnection(sdpWith("AA:BB", "u1"), undefined), false);
});

test("offerRestartsIce: só credenciais ICE todas novas contam como reinício", () => {
  assert.equal(offerRestartsIce(sdpWith("AA:BB", "u1"), sdpWith("AA:BB", "u2")), true);
  assert.equal(offerRestartsIce(sdpWith("AA:BB", "u1"), sdpWith("AA:BB", "u1")), false);
  assert.equal(offerRestartsIce(null, sdpWith("AA:BB", "u1")), false);
});

test("offerResendDelayMs: 4 s, 8 s e teto de 15 s, nunca abaixo do primeiro passo", () => {
  assert.deepEqual([0, 1, 2, 3, 10].map(offerResendDelayMs), [4000, 8000, 15000, 15000, 15000]);
  assert.equal(offerResendDelayMs(-3), 4000);
});

// ── Persistência da conexão (2026-12-02, "preso em Reconectando") ─────────────────────────────────────────────────────
test("classifyTicketFailure: cada status vira a ação certa (tabela)", () => {
  const cases = [
    [{ status: 401, resuming: true, sinceDropMs: 5_000 }, { action: "login" }],
    [{ status: 403, resuming: false, sinceDropMs: null }, { action: "leave" }],
    [{ status: 404, resuming: true, sinceDropMs: 5_000 }, { action: "leave" }],
    [{ status: 409, retryAfterMs: 1_000, resuming: true, sinceDropMs: 10_000 }, { action: "retry", delayMs: 1_000 }],
    [{ status: 409, resuming: true, sinceDropMs: 10_000 }, { action: "retry", delayMs: 1_000 }],
    [{ status: 409, retryAfterMs: 2_500, resuming: true, sinceDropMs: 80_000 }, { action: "fresh", delayMs: 2_500 }],
    [{ status: 409, resuming: false, sinceDropMs: 80_000 }, { action: "retry", delayMs: 1_000 }],
    [{ status: 429, retryAfterMs: 7_000, resuming: false, sinceDropMs: null }, { action: "retry", delayMs: 7_000 }],
    [{ status: 429, resuming: false, sinceDropMs: null }, { action: "retry", delayMs: 5_000 }],
    [{ status: 429, retryAfterMs: 600_000, resuming: false, sinceDropMs: null }, { action: "retry", delayMs: 60_000 }],
    [{ status: 502, resuming: true, sinceDropMs: 1_000 }, { action: "retry" }],
    [{ status: null, resuming: true, sinceDropMs: 1_000 }, { action: "retry" }],
  ];
  for (const [input, expected] of cases) assert.deepEqual(classifyTicketFailure(input), expected, JSON.stringify(input));
});

test("4010 (retomada expirada) e 4012 forçam sessão nova; o resto mantém a retomada", () => {
  assert.equal(closeCodeForcesFreshSession(4010), true);
  assert.equal(closeCodeForcesFreshSession(4012), true);
  for (const code of [1000, 1006, 4009, 4900, 4901]) assert.equal(closeCodeForcesFreshSession(code), false, String(code));
  assert.equal(resumeSessionIdFor({ signalingPhase: "recovering", forceFreshSession: false, confirmedSessionId: "s-1" }), "s-1");
  assert.equal(resumeSessionIdFor({ signalingPhase: "recovering", forceFreshSession: true, confirmedSessionId: "s-1" }), "");
  assert.equal(resumeSessionIdFor({ signalingPhase: "connecting", forceFreshSession: false, confirmedSessionId: "s-1" }), "");
});

test("shouldHardResetVoice: tabela de quando o vigia refaz a conexão", () => {
  const base = { now: 1_000_000, inVoice: true, online: true, signalingPhase: "recovering", notConnectedSince: null, attemptPhase: "idle", attemptPhaseSince: null, unconfirmedSince: null, lastResetAt: null };
  const cases = [
    ["fora da chamada", { inVoice: false, notConnectedSince: 0 }, null],
    ["sem rede", { online: false, notConnectedSince: 0 }, null],
    ["queda curta (dentro do linger)", { notConnectedSince: 1_000_000 - 70_000 }, null],
    ["fora de connected há mais de 90 s", { notConnectedSince: 1_000_000 - 91_000 }, { reason: "not-connected", fresh: true }],
    ["fase failed também conta", { signalingPhase: "failed", notConnectedSince: 1_000_000 - 120_000 }, { reason: "not-connected", fresh: true }],
    ["tentativa presa há 31 s, ainda dentro do linger", { notConnectedSince: 1_000_000 - 40_000, attemptPhase: "fetching-ticket", attemptPhaseSince: 1_000_000 - 31_000 }, { reason: "stuck-attempt", fresh: false }],
    ["tentativa presa depois do linger", { notConnectedSince: 1_000_000 - 80_000, attemptPhase: "awaiting-signal-ready", attemptPhaseSince: 1_000_000 - 31_000 }, { reason: "stuck-attempt", fresh: true }],
    ["tentativa andando (fase recente)", { notConnectedSince: 1_000_000 - 40_000, attemptPhase: "opening-socket", attemptPhaseSince: 1_000_000 - 5_000 }, null],
    ["esperando o backoff (idle) não é tentativa presa", { notConnectedSince: 1_000_000 - 40_000, attemptPhase: "idle", attemptPhaseSince: 1_000_000 - 60_000 }, null],
    ["conectada sem presença há 61 s", { signalingPhase: "connected", attemptPhase: "ready", unconfirmedSince: 1_000_000 - 61_000 }, { reason: "unconfirmed", fresh: true }],
    ["conectada sem presença há 30 s", { signalingPhase: "connected", attemptPhase: "ready", unconfirmedSince: 1_000_000 - 30_000 }, null],
    ["conectada e confirmada", { signalingPhase: "connected", attemptPhase: "ready" }, null],
    ["logo depois de outro reinício", { notConnectedSince: 0, lastResetAt: 1_000_000 - HARD_RESET_COOLDOWN_MS + 1 }, null],
    ["passado o intervalo mínimo", { notConnectedSince: 0, lastResetAt: 1_000_000 - HARD_RESET_COOLDOWN_MS }, { reason: "not-connected", fresh: true }],
  ];
  for (const [label, overrides, expected] of cases) assert.deepEqual(shouldHardResetVoice({ ...base, ...overrides }), expected, label);
});

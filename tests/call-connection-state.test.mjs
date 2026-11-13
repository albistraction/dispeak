import assert from "node:assert/strict";
import test from "node:test";
import { CALL_CONNECTION_IDLE, SCREEN_RECOVERY_BACKOFF, SESSION_LOST_LONG_RETRY_MS, SESSION_LOST_REPEAT_WINDOW_MS, VOICE_RECONNECT_BACKOFF, deriveCallConnectionState, deriveVoicePhase, dockVoiceLabel, dockVoiceQuality, sameCallConnectionState, screenBadge, screenPublishStillCurrent, screenRepublishStep, sessionLostRetry } from "../frontend/app/room-client/call-connection-state.ts";
import { computeBackoffDelayMs } from "../frontend/app/room-client/connection-recovery.ts";

function inputs(overrides = {}) {
  return {
    inVoice: true,
    signaling: "connected",
    callStatus: "connected",
    offlineRetrying: false,
    everConfirmed: true,
    nextRetryAt: null,
    presenceConfirmed: true,
    sfu: { phase: null, recovering: false },
    screen: { sharing: false, starting: false, viaSfu: false, viaMesh: false, meshIsBridge: false, recovering: false, error: null },
    ...overrides,
    ...(overrides.screen ? { screen: { sharing: false, starting: false, viaSfu: false, viaMesh: false, meshIsBridge: false, recovering: false, error: null, sfuAvailable: true, peers: 2, ...overrides.screen } } : {}),
  };
}

test("fora da voz o estado é o ocioso, sem rótulo de conectado", () => {
  assert.deepEqual(deriveCallConnectionState(inputs({ inVoice: false })), CALL_CONNECTION_IDLE);
});

// Regressão do sintoma "some da lista para os outros, mas segue 'Voz conectada'":
// a intenção local (activeVoiceChannelId) não basta para o dock dizer conectada.
test("'Voz conectada' só com a voz conectada E a presença confirmada pelo servidor", () => {
  assert.equal(dockVoiceLabel(deriveCallConnectionState(inputs())).text, "Voz conectada");
  const unconfirmed = deriveCallConnectionState(inputs({ presenceConfirmed: false }));
  assert.equal(unconfirmed.presence, "unconfirmed");
  assert.equal(dockVoiceLabel(unconfirmed).text, "Conexão instável");
  assert.notEqual(dockVoiceLabel(deriveCallConnectionState(inputs({ signaling: "recovering", presenceConfirmed: true }))).text, "Voz conectada");
});

test("cada fase da voz tem um rótulo em pt-BR, sem tirar a pessoa da chamada", () => {
  assert.equal(dockVoiceLabel(deriveCallConnectionState(inputs({ signaling: "recovering" }))).text, "Reconectando…");
  assert.equal(dockVoiceLabel(deriveCallConnectionState(inputs({ callStatus: "degraded" }))).text, "Conexão instável");
  assert.equal(dockVoiceLabel(deriveCallConnectionState(inputs({ signaling: "connecting", everConfirmed: false }))).text, "Conectando…");
  assert.equal(dockVoiceLabel(deriveCallConnectionState(inputs({ signaling: "connecting", everConfirmed: true }))).text, "Reconectando…");
  const offline = deriveCallConnectionState(inputs({ signaling: "connecting", offlineRetrying: true, nextRetryAt: 1234 }));
  assert.equal(offline.voice.phase, "offline-retrying");
  assert.equal(offline.voice.nextRetryAt, 1234);
  assert.equal(dockVoiceLabel(offline).text, "Sem conexão — tentando de novo");
  assert.equal(dockVoiceLabel(offline).tone, "danger");
});

// Regressão: ao entrar na chamada o dock aparece antes de a sala começar a conectar (estado "idle") e piscava
// "Voz desconectada" em vermelho até ficar verde.
test("entrando na chamada (ainda idle) o dock diz Conectando… em amarelo, nunca vermelho", () => {
  assert.deepEqual(dockVoiceLabel(CALL_CONNECTION_IDLE), { text: "Conectando…", tone: "warning" });
});

// Depois do teardown de 60 s a voz fica em offline-retrying — nunca num
// "failed" silencioso que só um clique manual tiraria.
test("sinalização 'failed' (teardown) vira offline-retrying, não falha definitiva", () => {
  assert.equal(deriveVoicePhase({ inVoice: true, signaling: "failed", callStatus: "failed", offlineRetrying: false, everConfirmed: true }), "offline-retrying");
});

test("a reconexão da voz não tem teto de tentativas e fica entre 1 e 8 s", () => {
  for (let attempt = 0; attempt < 200; attempt++) {
    for (const random of [0, 0.5, 0.999]) {
      const delay = computeBackoffDelayMs(attempt, VOICE_RECONNECT_BACKOFF, () => random);
      assert.ok(delay >= VOICE_RECONNECT_BACKOFF.baseMs * 0.8 && delay <= VOICE_RECONNECT_BACKOFF.capMs * 1.2, `tentativa ${attempt}: ${delay}`);
    }
  }
  assert.ok(computeBackoffDelayMs(30, SCREEN_RECOVERY_BACKOFF, () => 0.5) === SCREEN_RECOVERY_BACKOFF.capMs, "a tela tenta de novo até a cada 30 s");
});

test("selo da transmissão: ao vivo, recuperando, ponte P2P e falhou", () => {
  const live = deriveCallConnectionState(inputs({ sfu: { phase: "connected", recovering: false }, screen: { sharing: true, viaSfu: true } }));
  assert.equal(live.screen.phase, "live");
  assert.equal(screenBadge(live).text, "Ao vivo");

  // Sintoma "ao vivo sem imagem": SFU com erro nunca mostra "Ao vivo".
  const sfuFailed = deriveCallConnectionState(inputs({ sfu: { phase: "failed", recovering: false }, screen: { sharing: true, viaSfu: true } }));
  assert.equal(sfuFailed.screen.phase, "recovering");
  assert.notEqual(screenBadge(sfuFailed).text, "Ao vivo");

  const recovering = deriveCallConnectionState(inputs({ sfu: { phase: null, recovering: true }, screen: { sharing: true, recovering: true } }));
  assert.equal(recovering.sfu, "recovering");
  assert.equal(screenBadge(recovering).text, "Recuperando");

  const bridge = deriveCallConnectionState(inputs({ screen: { sharing: true, recovering: true, viaMesh: true, meshIsBridge: true } }));
  assert.equal(bridge.screen.phase, "mesh-fallback");
  assert.equal(screenBadge(bridge).text, "Ao vivo · P2P");

  const meshOnly = deriveCallConnectionState(inputs({ screen: { sharing: true, viaMesh: true } }));
  assert.equal(meshOnly.screen.phase, "live", "sem SFU no deploy, a malha é o transporte normal");

  const failed = deriveCallConnectionState(inputs({ screen: { sharing: false, error: "O servidor de transmissão não respondeu." } }));
  assert.equal(failed.screen.phase, "stopped");
  assert.equal(screenBadge(failed).text, "Falhou");
  assert.equal(screenBadge(failed).title, "O servidor de transmissão não respondeu.");

  assert.equal(screenBadge(deriveCallConnectionState(inputs())), null);
});

test("sameCallConnectionState só muda quando algo visível muda", () => {
  const a = deriveCallConnectionState(inputs());
  assert.equal(sameCallConnectionState(a, deriveCallConnectionState(inputs())), true);
  assert.equal(sameCallConnectionState(a, deriveCallConnectionState(inputs({ presenceConfirmed: false }))), false);
});

// Regressão M2: sem SFU no deploy, ou sozinho na DM antes de o par conectar, a tela não tem
// para onde ir — isso não é "Recuperando".
test("sem SFU e sem pares (ou sozinho na DM) o selo não mente 'Recuperando'", () => {
  const noSfuAlone = deriveCallConnectionState(inputs({ screen: { sharing: true, sfuAvailable: false, peers: 0 } }));
  assert.equal(noSfuAlone.screen.phase, "waiting");
  assert.equal(screenBadge(noSfuAlone).text, "Ao vivo");
  assert.match(screenBadge(noSfuAlone).title, /Ninguém está recebendo ainda/);
  const dmAlone = deriveCallConnectionState(inputs({ screen: { sharing: true, sfuAvailable: true, peers: 0 } }));
  assert.equal(dmAlone.screen.phase, "waiting");
  const reallyRecovering = deriveCallConnectionState(inputs({ screen: { sharing: true, sfuAvailable: true, peers: 2 } }));
  assert.equal(reallyRecovering.screen.phase, "recovering", "com pares e SFU, sem transporte nenhum, é recuperação de verdade");
});

// Regressão M1 (cliente): dois 4012 em menos de 5 min não viram laço de reentrada.
test("4012 repetido em menos de 5 min espera ~1 min e mantém o aviso no dock", () => {
  const first = sessionLostRetry(null, 0, () => 0.5);
  assert.equal(first.repeated, false);
  assert.ok(first.delayMs >= 1000 && first.delayMs <= 6000, "primeiro: jitter largo de 1–6 s");
  const second = sessionLostRetry(0, SESSION_LOST_REPEAT_WINDOW_MS - 1, () => 0);
  assert.equal(second.repeated, true);
  assert.ok(second.delayMs >= SESSION_LOST_LONG_RETRY_MS, "segundo: backoff longo");
  assert.equal(sessionLostRetry(0, SESSION_LOST_REPEAT_WINDOW_MS + 1).repeated, false, "fora da janela volta ao normal");

  const flapping = deriveCallConnectionState(inputs({ sessionFlapping: true }));
  assert.equal(dockVoiceLabel(flapping).text, "Conexão instável", "conectado, mas caindo seguido: nunca 'Voz conectada'");
  assert.equal(dockVoiceLabel(deriveCallConnectionState(inputs({ sessionFlapping: true, signaling: "recovering" }))).text, "Sem conexão — tentando de novo");
});

// Regressão A2: o retry contínuo da minha tela nunca publica em paralelo a uma recuperação de sessão.
test("republicação contínua: espera a recuperação de sessão, para quando publicou e desiste ao expirar", () => {
  assert.equal(screenRepublishStep({ wantsSfu: true, published: false, sessionRecovering: true, expired: false }), "wait");
  assert.equal(screenRepublishStep({ wantsSfu: true, published: false, sessionRecovering: false, expired: false }), "publish");
  assert.equal(screenRepublishStep({ wantsSfu: true, published: true, sessionRecovering: false, expired: false }), "stop");
  assert.equal(screenRepublishStep({ wantsSfu: false, published: false, sessionRecovering: false, expired: false }), "stop");
  assert.equal(screenRepublishStep({ wantsSfu: true, published: false, sessionRecovering: false, expired: true }), "fail");
});

// Regressão A3/M4: uma tentativa de publicar que ficou obsoleta no meio de um await desiste.
test("tentativa de publicar a tela só vale se continuar a vigente depois de cada await", () => {
  const ok = { attemptEpoch: 3, currentEpoch: 3, sameStream: true, sessionStillCurrent: true, sessionRecovering: false, ownedByRecovery: false };
  assert.equal(screenPublishStillCurrent(ok), true);
  assert.equal(screenPublishStillCurrent({ ...ok, currentEpoch: 4 }), false, "outra tentativa (ou a parada) assumiu");
  assert.equal(screenPublishStillCurrent({ ...ok, sessionRecovering: true }), false, "a recuperação de sessão começou: só ela publica");
  assert.equal(screenPublishStillCurrent({ ...ok, sessionRecovering: true, ownedByRecovery: true }), true);
  assert.equal(screenPublishStillCurrent({ ...ok, sessionStillCurrent: false }), false, "a sessão trocou no meio");
  assert.equal(screenPublishStillCurrent({ ...ok, sameStream: false }), false, "a tela parou ou é outra captura");
});

// Regressão: a primeira amostra de ping sai no clique em entrar, com a malha ainda "offline"; quando a voz conectava,
// "Voz conectada" ficava vermelho até a amostra seguinte (5 s depois) e só então verde.
test("Voz conectada não fica vermelho por uma amostra de ping medida antes de conectar", () => {
  assert.equal(dockVoiceQuality("good", { status: "offline", quality: "poor" }), "good");
  assert.equal(dockVoiceQuality("good", { status: "connecting", quality: "fair" }), "good");
  assert.equal(dockVoiceQuality("good", { status: null, quality: "good" }), "good");
  assert.equal(dockVoiceQuality("good", undefined), "good");
  // medida já conectada: o ping ruim de verdade continua aparecendo
  assert.equal(dockVoiceQuality("good", { status: "connected", quality: "poor" }), "poor");
  assert.equal(dockVoiceQuality("good", { status: "degraded", quality: "fair" }), "fair");
  // fora de conectada, manda o tom do estado
  assert.equal(dockVoiceQuality("warning", { status: "connected", quality: "good" }), "fair");
  assert.equal(dockVoiceQuality("danger", { status: "connected", quality: "good" }), "poor");
});

import assert from "node:assert/strict";
import test from "node:test";
import { OUTBOUND_RECOVERY_GATE_IDLE, OUTBOUND_RECOVERY_MAX_GAP_MS, OUTBOUND_RECOVERY_MIN_GAP_MS, OUTBOUND_STALL_MS, evaluateOutboundStall, readOutboundProbe, stepOutboundRecoveryGate } from "../frontend/app/room-client/stream-health.ts";
import { SfuProxyError, classifySfuProxyError, classifyTransportState, sfuProxyFailureOf } from "../frontend/app/room-client/sfu-recovery.ts";
import { SfuRecoveryController } from "../frontend/app/room-client/sfu-recovery-controller.ts";

// Persistência da transmissão (2026-11-01): quem transmite fica sabendo quando a
// própria publicação para de chegar ao SFU, os 400 do proxy viram sinal tipado e
// a recuperação não vira laço nem segura quem quer assistir outra transmissão.

function run(probes, threshold = OUTBOUND_STALL_MS) {
  let state = null;
  const fired = [];
  for (const probe of probes) {
    const step = evaluateOutboundStall(state, probe, threshold);
    state = step.state;
    if (step.stalled) fired.push(probe.at);
  }
  return fired;
}
const seconds = (count, probe) => Array.from({ length: count }, (_, index) => ({ at: index * 1000, sending: true, ...probe(index) }));

test("vigia do envio: pacotes saindo e o SFU sem confirmar nada por 10 s dispara uma vez", () => {
  const fired = run(seconds(14, (index) => ({ packetsSent: index * 100, remoteReports: 5 })));
  assert.deepEqual(fired, [10_000], "uma única vez por episódio");
});

// Regressão A1: PDF estático com contentHint "detail" (Chrome em zero-hertz), captura nativa
// pausada ou minimizada param os PACOTES de propósito. Isso nunca é falha.
test("vigia do envio: pacotes parados com os relatórios do SFU andando não dispara", () => {
  assert.deepEqual(run(seconds(30, (index) => ({ packetsSent: 100, remoteReports: index }))), []);
});

test("vigia do envio: pacotes e relatórios parados (tela estática, sem RTP) também não dispara — fica com o transporte", () => {
  assert.deepEqual(run(seconds(30, () => ({ packetsSent: 100, remoteReports: 5 }))), []);
});

test("vigia do envio: faixa pausada, mutada ou sem o campo no navegador nunca dispara", () => {
  assert.deepEqual(run(seconds(20, (index) => ({ packetsSent: index * 100, remoteReports: 5, sending: false }))), []);
  assert.deepEqual(run(seconds(20, (index) => ({ packetsSent: index * 100, remoteReports: null }))), []);
  assert.deepEqual(run(seconds(20, () => ({ packetsSent: null, remoteReports: 5 }))), []);
});

test("vigia do envio: o SFU voltou a confirmar e parou de novo = novo episódio", () => {
  const first = seconds(12, (index) => ({ packetsSent: index * 100, remoteReports: 5 }));
  const resumed = { at: 12_000, packetsSent: 1300, remoteReports: 6, sending: true };
  const second = seconds(12, (index) => ({ packetsSent: 1400 + index * 100, remoteReports: 6 })).map((probe) => ({ ...probe, at: probe.at + 13_000 }));
  assert.equal(run([...first, resumed, ...second]).length, 2);
});

// Regressão A1: mesmo com o sinal certo, recuperações seguidas pelo vigia têm de respeitar
// uma janela entre episódios (60 s, dobrando) — antes era uma a cada 10–15 s.
test("freio entre recuperações do vigia: no máximo uma por janela, que dobra até 16 min", () => {
  let gate = OUTBOUND_RECOVERY_GATE_IDLE;
  const allowedAt = [];
  for (let at = 0; at <= 20 * 60_000; at += 10_000) {
    const step = stepOutboundRecoveryGate(gate, at);
    gate = step.gate;
    if (step.allowed) allowedAt.push(at);
  }
  assert.deepEqual(allowedAt.slice(0, 4), [0, OUTBOUND_RECOVERY_MIN_GAP_MS, 3 * OUTBOUND_RECOVERY_MIN_GAP_MS, 7 * OUTBOUND_RECOVERY_MIN_GAP_MS]);
  for (let index = 1; index < allowedAt.length; index++) assert.ok(allowedAt[index] - allowedAt[index - 1] >= OUTBOUND_RECOVERY_MIN_GAP_MS);
  assert.equal(stepOutboundRecoveryGate({ nextAllowedAt: 0, gapMs: OUTBOUND_RECOVERY_MAX_GAP_MS }, 0).gate.gapMs, OUTBOUND_RECOVERY_MAX_GAP_MS, "o teto não cresce mais");
});

test("readOutboundProbe soma os contadores de vídeo do relatório e ignora áudio", () => {
  const probe = readOutboundProbe([
    { type: "outbound-rtp", kind: "video", packetsSent: 120 },
    { type: "outbound-rtp", kind: "audio", packetsSent: 900 },
    { type: "remote-inbound-rtp", kind: "video", roundTripTimeMeasurements: 7 },
  ], 42, true);
  assert.deepEqual(probe, { at: 42, packetsSent: 120, remoteReports: 7, sending: true });
  assert.deepEqual(readOutboundProbe([], 1, true), { at: 1, packetsSent: null, remoteReports: null, sending: true });
});

test("classifyTransportState avalia 'failed' antes de 'connected' (DTLS falhou com ICE ainda conectado)", () => {
  assert.equal(classifyTransportState("failed", "connected"), "failed");
  assert.equal(classifyTransportState("connected", "failed"), "failed");
  assert.equal(classifyTransportState("connected", "connected"), "connected");
});

test("400 do proxy SFU vira sinal tipado pelo code, com o texto pt-BR como rede de segurança", () => {
  assert.equal(classifySfuProxyError(400, "sfu_session_invalid", "qualquer"), "session-invalid");
  assert.equal(classifySfuProxyError(400, "sfu_track_unavailable", "qualquer"), "remote-track-unavailable");
  assert.equal(classifySfuProxyError(400, undefined, "Sessão SFU inválida."), "session-invalid");
  assert.equal(classifySfuProxyError(400, undefined, "Track remota indisponível nesta sala."), "remote-track-unavailable");
  assert.equal(classifySfuProxyError(400, "sfu_request_invalid", "Lista de tracks inválida."), null);
  assert.equal(classifySfuProxyError(502, undefined, "Sessão SFU inválida."), null, "só o 400 do registro conta");
  assert.equal(sfuProxyFailureOf(new SfuProxyError("x", "session-invalid")), "session-invalid");
  assert.equal(sfuProxyFailureOf(new Error("x")), null);
});

// Regressão A2: a recuperação da SESSÃO é o que as assinaturas esperam
// (sfuSessionPromiseRef). Ela tem de terminar num teto curto, mesmo que a
// republicação da minha tela continue falhando — essa vira o retry contínuo,
// fora do controller.
test("recuperação de sessão termina em no máximo 3 tentativas e libera quem esperava", async () => {
  let calls = 0;
  const controller = new SfuRecoveryController({ random: () => 0.5, wait: async () => undefined });
  let exhausted = false;
  await controller.begin({ id: "old" }, {
    closeSession() {},
    createSession: async () => ({ id: `s-${++calls}` }),
    restore: async () => { throw new Error("republicação falhou"); },
  }, { onExhausted: () => { exhausted = true; } });
  assert.equal(calls, 3, "teto curto, sem keepTrying");
  assert.equal(exhausted, true);
  assert.equal(controller.isRecovering, false, "quem espera a sessão é liberado");
});

test("sem sessão morta para fechar (failedSession nulo) a recuperação não fecha nada antes de tentar", async () => {
  const closed = [];
  const controller = new SfuRecoveryController({ wait: async () => undefined });
  await controller.begin(null, { closeSession: (session) => closed.push(session), createSession: async () => ({ id: "nova" }), restore: async () => undefined });
  assert.deepEqual(closed, []);
});

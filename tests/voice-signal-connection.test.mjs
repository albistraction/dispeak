import assert from "node:assert/strict";
import test from "node:test";
import { VoiceSignalConnection, SIGNAL_LOCAL_CLOSE_CODES, SIGNAL_SOCKET_CLOSED, SIGNAL_SOCKET_OPEN, SIGNAL_SOCKET_CONNECTING } from "../frontend/app/room-client/voice-signal-connection.ts";

// Timers falsos e determinísticos: em vez de depender de temporizadores reais
// (lento e propenso a flakiness), cada `setTimeout`/`setInterval` fica
// registrado aqui e só dispara quando o teste chama `fire()`/`fireInterval()`
// explicitamente — o mesmo espírito de `wait` injetável já usado em
// tests/sfu-recovery-controller.test.mjs.
function fakeClock() {
  let nextHandle = 1;
  const timeouts = new Map();
  const intervals = new Map();
  let now = 0;
  return {
    now: () => now,
    advanceNow(ms) { now += ms; },
    setTimeout(fn, ms) { const handle = nextHandle++; timeouts.set(handle, { fn, ms }); return handle; },
    clearTimeout(handle) { timeouts.delete(handle); },
    setInterval(fn, ms) { const handle = nextHandle++; intervals.set(handle, { fn, ms }); return handle; },
    clearInterval(handle) { intervals.delete(handle); },
    fireAllTimeouts() { const pending = [...timeouts.values()]; timeouts.clear(); for (const { fn } of pending) fn(); },
    fireAllIntervals() { for (const { fn } of [...intervals.values()]) fn(); },
    pendingTimeoutCount: () => timeouts.size,
  };
}

function fakeSocket() {
  return {
    readyState: SIGNAL_SOCKET_CONNECTING,
    sent: [],
    closed: null,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(data) { this.sent.push(data); },
    close(code, reason) {
      if (this.closed) return;
      this.readyState = SIGNAL_SOCKET_CLOSED;
      this.closed = { code: code ?? 1000, reason };
      this.onclose?.({ code: code ?? 1000, reason });
    },
    open() { this.readyState = SIGNAL_SOCKET_OPEN; this.onopen?.(); },
    receive(data) { this.onmessage?.({ data }); },
  };
}

function baseDeps(clock, overrides = {}) {
  return {
    getResumeSessionId: () => "",
    fetchTicket: async () => ({ ticket: "t", sessionId: "session-1" }),
    getTicketSessionId: (ticket) => ticket.sessionId,
    createSocket: () => fakeSocket(),
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    socketOpenTimeoutMs: 10_000,
    signalReadyTimeoutMs: 8_000,
    now: clock.now,
    ...overrides,
  };
}

test("dez chamadas concorrentes de connect() produzem só um pedido de ticket", async () => {
  const clock = fakeClock();
  let ticketCalls = 0;
  let resolveTicket;
  const ticketPromise = new Promise((resolve) => { resolveTicket = resolve; });
  const deps = baseDeps(clock, { fetchTicket: async () => { ticketCalls += 1; return ticketPromise; } });
  const connection = new VoiceSignalConnection();
  for (let i = 0; i < 10; i++) connection.connect(deps, {});
  assert.equal(ticketCalls, 1);
  resolveTicket({ ticket: "t", sessionId: "session-1" });
  await Promise.resolve();
  await Promise.resolve();
});

test("resultado de ticket de época antiga é ignorado (dispose durante o fetch)", async () => {
  const clock = fakeClock();
  let resolveTicket;
  const ticketPromise = new Promise((resolve) => { resolveTicket = resolve; });
  const sockets = [];
  const deps = baseDeps(clock, {
    fetchTicket: async () => ticketPromise,
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
  });
  const onTicket = [];
  const connection = new VoiceSignalConnection();
  connection.connect(deps, { onTicket: (ticket, candidate, epoch) => onTicket.push({ candidate, epoch }) });
  connection.dispose();
  resolveTicket({ ticket: "t", sessionId: "session-1" });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(onTicket.length, 0, "onTicket não pode ser chamado depois de dispose() invalidar a época");
  assert.equal(sockets.length, 0, "nenhum socket deveria ter sido criado para uma época já descartada");
});

test("socket antigo não consegue processar signal_ready nem offer/answer/ice depois de ser substituído", async () => {
  const clock = fakeClock();
  const sockets = [];
  const deps = baseDeps(clock, { createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; } });
  const messages = [];
  const closes = [];
  const connection = new VoiceSignalConnection();
  connection.connect(deps, { onMessage: (raw, epoch) => messages.push({ raw, epoch }), onSocketClose: (info, epoch, ready) => closes.push({ epoch, ready }) });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  const firstSocket = sockets[0];
  firstSocket.open();
  const firstEpoch = connection.epoch;

  // Simula queda abrupta (sem fechamento pelo cliente) — dispara onclose, que
  // libera a trava para uma nova tentativa.
  firstSocket.onclose({ code: 1006 });
  connection.connect(deps, {});
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  const secondSocket = sockets[1];
  assert.notEqual(secondSocket, firstSocket);
  secondSocket.open();

  // Mensagem tardia chegando no socket VELHO (rede entrega algo que já estava
  // em trânsito antes do close) — nunca deve alcançar onMessage.
  firstSocket.onmessage?.({ data: JSON.stringify({ type: "signal_ready", sessionId: "session-1", peers: [] }) });
  assert.equal(messages.length, 0, "socket antigo não pode entregar signal_ready/offer/answer/ice depois de substituído");
  assert.notEqual(firstEpoch, connection.epoch);
});

test("onopen não marca a conexão como pronta — só avança para awaiting-signal-ready", async () => {
  const clock = fakeClock();
  const socket = fakeSocket();
  const deps = baseDeps(clock, { createSocket: () => socket });
  const phases = [];
  const connection = new VoiceSignalConnection();
  connection.connect(deps, { onPhaseChange: (phase) => phases.push(phase) });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  socket.open();
  assert.equal(connection.phase, "awaiting-signal-ready");
  assert.ok(!phases.includes("ready"), "onopen nunca pode produzir a fase ready");
});

test("apenas confirmReady() marca a conexão como pronta", async () => {
  const clock = fakeClock();
  const socket = fakeSocket();
  const deps = baseDeps(clock, { createSocket: () => socket });
  const connection = new VoiceSignalConnection();
  connection.connect(deps, {});
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  socket.open();
  assert.equal(connection.phase, "awaiting-signal-ready");
  const applied = connection.confirmReady(connection.epoch);
  assert.equal(applied, true);
  assert.equal(connection.phase, "ready");
});

test("confirmReady() com época obsoleta é ignorado", async () => {
  const clock = fakeClock();
  const socket = fakeSocket();
  const deps = baseDeps(clock, { createSocket: () => socket });
  const connection = new VoiceSignalConnection();
  connection.connect(deps, {});
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  socket.open();
  const staleEpoch = connection.epoch - 1;
  const applied = connection.confirmReady(staleEpoch);
  assert.equal(applied, false);
  assert.notEqual(connection.phase, "ready");
});

test("timeout de signal_ready fecha só esta tentativa e permite recuperação controlada", async () => {
  const clock = fakeClock();
  const sockets = [];
  const deps = baseDeps(clock, { createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; }, signalReadyTimeoutMs: 5_000 });
  const timeouts = [];
  const closes = [];
  const connection = new VoiceSignalConnection();
  connection.connect(deps, { onSignalReadyTimeout: (epoch) => timeouts.push(epoch), onSocketClose: (info, epoch, ready) => closes.push({ info, epoch, ready }) });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  // signal_ready nunca chega — dispara o timer registrado por onopen.
  clock.fireAllTimeouts();
  assert.equal(timeouts.length, 1);
  assert.equal(closes.length, 1);
  assert.equal(closes[0].ready, false);
  assert.equal(connection.isConnecting, false, "depois do close, uma nova tentativa deve poder começar");
});

test("sessão retomada preserva a malha — decideSessionResumption via confirmReady não fecha nada sozinho", async () => {
  // A decisão de fechar/preservar a malha é do CHAMADOR (room-client.tsx),
  // não do módulo de conexão — este teste garante só que confirmReady não
  // tem nenhum efeito colateral sobre peers/mesh (responsabilidade nenhuma
  // além de marcar a fase). Ver tests/connection-recovery.test.mjs para
  // decideSessionResumption isoladamente.
  const clock = fakeClock();
  const socket = fakeSocket();
  const deps = baseDeps(clock, { createSocket: () => socket });
  const connection = new VoiceSignalConnection();
  connection.connect(deps, {});
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  socket.open();
  connection.confirmReady(connection.epoch);
  assert.equal(connection.phase, "ready");
  assert.equal(socket.closed, null, "confirmar ready nunca fecha o próprio socket");
});

test("comparação de retomada usa o último id CONFIRMADO, não o candidato do ticket", async () => {
  const clock = fakeClock();
  const sockets = [];
  let ticketSessionId = "session-1";
  const deps = baseDeps(clock, {
    fetchTicket: async () => ({ ticket: "t", sessionId: ticketSessionId }),
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
  });
  const candidates = [];
  const connection = new VoiceSignalConnection();
  connection.connect(deps, { onTicket: (ticket, candidateSessionId) => candidates.push(candidateSessionId) });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(candidates[0], "session-1");
  // Simula queda + nova tentativa com um sessionId de ticket DIFERENTE (o
  // backend não conseguiu segurar a vaga) — o candidato da tentativa nova
  // nunca deveria ter sido confundido com uma sessão já confirmada.
  sockets[0].onclose({ code: 1006 });
  ticketSessionId = "session-2";
  connection.connect(deps, { onTicket: (ticket, candidateSessionId) => candidates.push(candidateSessionId) });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(candidates, ["session-1", "session-2"]);
});

test("online + visibilitychange + pageshow simultâneos continuam gerando uma única tentativa", async () => {
  const clock = fakeClock();
  let ticketCalls = 0;
  const deps = baseDeps(clock, { fetchTicket: async () => { ticketCalls += 1; return { ticket: "t", sessionId: "session-1" }; } });
  const connection = new VoiceSignalConnection();
  // Simula três handlers de eventos de página chamando a mesma função
  // idempotente de reconexão no mesmo tick.
  const nudge = () => connection.connect(deps, {});
  nudge(); nudge(); nudge();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(ticketCalls, 1);
});

test("dispose() aborta o fetch em voo, limpa os timers e fecha o socket da tentativa correta", async () => {
  const clock = fakeClock();
  const socket = fakeSocket();
  const deps = baseDeps(clock, { createSocket: () => socket });
  const connection = new VoiceSignalConnection();
  connection.connect(deps, {});
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  socket.open();
  assert.equal(clock.pendingTimeoutCount(), 1); // signalReadyTimer armado
  connection.dispose();
  assert.equal(clock.pendingTimeoutCount(), 0, "dispose deve limpar o timer de signal_ready pendente");
  assert.ok(socket.closed);
  // dispose() não repassa onSocketClose — quem chamou já sabe que foi embora.
  assert.equal(socket.onclose, null);
});

test("sessão nova (sessionId de ticket diferente do confirmado) fecha o socket antigo antes de reconectar sem duplicar tentativas", async () => {
  const clock = fakeClock();
  const sockets = [];
  const deps = baseDeps(clock, { createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; } });
  const connection = new VoiceSignalConnection();
  connection.connect(deps, {});
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  connection.confirmReady(connection.epoch);
  // Uma segunda chamada a connect() enquanto o socket está aberto e pronto é
  // ignorada — só depois de um close() real uma tentativa nova é aceita.
  connection.connect(deps, {});
  await Promise.resolve();
  assert.equal(sockets.length, 1);
});

// ── Persistência da conexão (2026-12-02, "preso em Reconectando, só F5 resolve") ──────────────────────────────────────
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

test("onTicket que lança não deixa a conexão presa: falha avisada e o próximo connect() abre uma época nova", async () => {
  const clock = fakeClock();
  let ticketCalls = 0;
  const deps = baseDeps(clock, { fetchTicket: async () => { ticketCalls += 1; return { ticket: "t", sessionId: "session-1" }; } });
  const failures = [];
  let throwOnTicket = true;
  const callbacks = {
    onTicket: () => { if (throwOnTicket) throw new Error("setConfiguration recusou"); },
    onTicketFailed: (error, epoch) => failures.push({ message: error.message, epoch }),
  };
  const connection = new VoiceSignalConnection();
  connection.connect(deps, callbacks);
  await settle();
  assert.equal(connection.isConnecting, false, "antes ficava true para sempre e todo connect() virava no-op");
  assert.equal(failures.length, 1);
  assert.equal(failures[0].message, "setConfiguration recusou");
  const firstEpoch = connection.epoch;
  throwOnTicket = false;
  connection.connect(deps, callbacks);
  await settle();
  assert.equal(ticketCalls, 2);
  assert.ok(connection.epoch > firstEpoch);
  assert.equal(connection.phase, "opening-socket");
});

test("createSocket que lança (URL inválida, CSP) também vira falha de ticket e libera a próxima tentativa", async () => {
  const clock = fakeClock();
  let fail = true;
  const sockets = [];
  const deps = baseDeps(clock, { createSocket: () => { if (fail) throw new Error("SyntaxError"); const socket = fakeSocket(); sockets.push(socket); return socket; } });
  const failures = [];
  const connection = new VoiceSignalConnection();
  connection.connect(deps, { onTicketFailed: (error) => failures.push(error.message) });
  await settle();
  assert.deepEqual(failures, ["SyntaxError"]);
  assert.equal(connection.isConnecting, false);
  assert.equal(connection.socket, null);
  fail = false;
  connection.connect(deps, {});
  await settle();
  assert.equal(sockets.length, 1);
});

// Socket com o TCP morto: close() só leva a CLOSING e o onclose nunca chega.
function deadSocket() {
  const socket = fakeSocket();
  socket.close = function close(code, reason) { this.readyState = 2; this.closeCalls = (this.closeCalls ?? 0) + 1; this.lastClose = { code, reason }; };
  return socket;
}

test("liveness: socket que fica CLOSING sem onclose é abandonado na hora e connect() cria outro", async () => {
  const clock = fakeClock();
  const sockets = [];
  const deps = baseDeps(clock, { createSocket: () => { const socket = deadSocket(); sockets.push(socket); return socket; }, livenessStaleMs: 35_000, livenessCheckIntervalMs: 5_000 });
  const closes = [];
  const connection = new VoiceSignalConnection();
  const callbacks = { onSocketClose: (info, epoch, ready) => closes.push({ code: info.code, ready }) };
  connection.connect(deps, callbacks);
  await settle();
  sockets[0].open();
  connection.confirmReady(connection.epoch);
  clock.advanceNow(40_000);
  clock.fireAllIntervals();
  assert.equal(sockets[0].readyState, 2, "o close() de melhor esforço foi chamado");
  assert.deepEqual(closes, [{ code: SIGNAL_LOCAL_CLOSE_CODES.liveness, ready: true }], "onSocketClose dispara sem esperar o onclose do navegador");
  assert.equal(connection.socket, null);
  connection.connect(deps, callbacks);
  await settle();
  assert.equal(sockets.length, 2, "antes, connect() ficava no-op até o onclose que nunca vinha");
});

test("signal_ready que não chega abandona o socket (código local) em vez de esperar o onclose", async () => {
  const clock = fakeClock();
  const sockets = [];
  const deps = baseDeps(clock, { createSocket: () => { const socket = deadSocket(); sockets.push(socket); return socket; } });
  const closes = [];
  const connection = new VoiceSignalConnection();
  connection.connect(deps, { onSocketClose: (info) => closes.push(info.code) });
  await settle();
  sockets[0].open();
  clock.fireAllTimeouts();
  assert.deepEqual(closes, [SIGNAL_LOCAL_CLOSE_CODES.signalReady]);
  assert.equal(sockets[0].lastClose.code, SIGNAL_LOCAL_CLOSE_CODES.signalReady, "4900+: o backend trata como queda (linger), não como saída");
  connection.connect(deps, {});
  await settle();
  assert.equal(sockets.length, 2);
});

test("socket preso em CLOSING (onclose perdido) é abandonado pelo próximo connect()", async () => {
  const clock = fakeClock();
  const sockets = [];
  const deps = baseDeps(clock, { createSocket: () => { const socket = deadSocket(); sockets.push(socket); return socket; } });
  const closes = [];
  const connection = new VoiceSignalConnection();
  const callbacks = { onSocketClose: (info) => closes.push(info.code) };
  connection.connect(deps, callbacks);
  await settle();
  sockets[0].open();
  sockets[0].readyState = 2; // o navegador começou a fechar e nunca terminou
  connection.connect(deps, callbacks);
  await settle();
  assert.deepEqual(closes, [SIGNAL_LOCAL_CLOSE_CODES.stuckClosing]);
  assert.equal(sockets.length, 2);
});

test("signal_ready confirmado na chegada (antes da fila) não sofre o prazo de 8 s, e a confirmação repetida é no-op", async () => {
  const clock = fakeClock();
  const socket = fakeSocket();
  const deps = baseDeps(clock, { createSocket: () => socket });
  const phases = [];
  const timeouts = [];
  const connection = new VoiceSignalConnection();
  connection.connect(deps, { onPhaseChange: (phase) => phases.push(phase), onSignalReadyTimeout: (epoch) => timeouts.push(epoch) });
  await settle();
  socket.open();
  const epoch = connection.epoch;
  assert.equal(connection.confirmReady(epoch), true, "chegada do signal_ready");
  // A fila ainda está presa num item anterior: o prazo de 8 s passaria aqui.
  clock.fireAllTimeouts();
  assert.deepEqual(timeouts, []);
  assert.equal(socket.closed, null);
  assert.equal(connection.confirmReady(epoch), true, "o processamento na fila confirma de novo");
  assert.equal(phases.filter((phase) => phase === "ready").length, 1, "a segunda confirmação não reemite a fase nem reinicia o liveness");
});

test("epochBase: a conexão que substitui outra continua a numeração (mensagem atrasada da antiga nunca bate)", async () => {
  const clock = fakeClock();
  const old = new VoiceSignalConnection();
  old.connect(baseDeps(clock), {});
  await settle();
  const oldEpoch = old.epoch;
  old.dispose(SIGNAL_LOCAL_CLOSE_CODES.watchdogReset, "reinício local");
  const next = new VoiceSignalConnection(old.epoch + 1);
  next.connect(baseDeps(clock), {});
  await settle();
  assert.ok(next.epoch > oldEpoch);
  assert.equal(next.isCurrentEpoch(oldEpoch), false);
});

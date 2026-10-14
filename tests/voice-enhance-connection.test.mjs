import assert from "node:assert/strict";
import test from "node:test";
import {
  VoiceEnhanceConnection,
  shouldDegradeToLocal,
  ENHANCE_SOCKET_CLOSED,
  ENHANCE_SOCKET_CONNECTING,
  ENHANCE_SOCKET_OPEN,
  VOICE_ENHANCE_FRAME_HEADER_BYTES,
  VOICE_ENHANCE_CONTROL_DEGRADING_SEQUENCE,
  VOICE_ENHANCE_MAX_RTT_MS,
  VOICE_ENHANCE_MAX_CONSECUTIVE_UNDERRUNS,
} from "../app/room-client/voice-enhance-connection.ts";

// --- shouldDegradeToLocal: tabela de casos (sucesso/falha/reconexão/degradação permanente) ---

const healthyStats = { everConnected: true, consecutiveFailures: 0, lastRttMs: 60, consecutiveUnderruns: 0 };

test("stats saudáveis nunca degradam", () => {
  assert.equal(shouldDegradeToLocal({ everConnected: false, consecutiveFailures: 0, lastRttMs: null, consecutiveUnderruns: 0 }), false);
  assert.equal(shouldDegradeToLocal(healthyStats), false);
});

test("falha ao conectar (nunca chegou a funcionar nesta chamada) degrada de imediato, sem retry", () => {
  assert.equal(shouldDegradeToLocal({ everConnected: false, consecutiveFailures: 1, lastRttMs: null, consecutiveUnderruns: 0 }), true);
});

test("uma única queda depois de já ter conectado ainda não degrada — é a tentativa de reconexão", () => {
  assert.equal(shouldDegradeToLocal({ ...healthyStats, consecutiveFailures: 1 }), false);
});

test("duas quedas consecutivas depois de já ter conectado degradam permanentemente", () => {
  assert.equal(shouldDegradeToLocal({ ...healthyStats, consecutiveFailures: 2 }), true);
});

test("RTT acima do limite conta como falha mesmo com consecutiveFailures zerado", () => {
  assert.equal(shouldDegradeToLocal({ ...healthyStats, consecutiveFailures: 0, lastRttMs: VOICE_ENHANCE_MAX_RTT_MS + 1 }), false, "1ª amostra ruim ainda dá direito à tentativa de reconexão");
  assert.equal(shouldDegradeToLocal({ ...healthyStats, consecutiveFailures: 2, lastRttMs: VOICE_ENHANCE_MAX_RTT_MS + 1 }), true, "depois de esgotar a reconexão, RTT ruim confirma a degradação");
});

test("underruns consecutivos acima do limite também contam como falha", () => {
  assert.equal(shouldDegradeToLocal({ ...healthyStats, consecutiveUnderruns: VOICE_ENHANCE_MAX_CONSECUTIVE_UNDERRUNS + 1, consecutiveFailures: 0 }), false);
  assert.equal(shouldDegradeToLocal({ ...healthyStats, consecutiveUnderruns: VOICE_ENHANCE_MAX_CONSECUTIVE_UNDERRUNS + 1, consecutiveFailures: 2 }), true);
});

// --- VoiceEnhanceConnection: máquina de estados com WebSocket fake (mesmo espírito de tests/voice-signal-connection.test.mjs) ---

// Timers falsos: nenhum teste depende de um setTimeout de verdade disparando
// sozinho (menos o dedicado a connectTimeoutMs abaixo), e sem isso o timer de
// 3s de armConnectTimeout ficaria pendurado de verdade no event loop a cada
// teste que conecta sem nunca fechar a conexão.
function fakeClock() {
  let nextHandle = 1;
  const timeouts = new Map();
  return {
    setTimeout(fn) { const handle = nextHandle++; timeouts.set(handle, fn); return handle; },
    clearTimeout(handle) { timeouts.delete(handle); },
    fireAllTimeouts() { const pending = [...timeouts.values()]; timeouts.clear(); for (const fn of pending) fn(); },
    pendingCount: () => timeouts.size,
  };
}

function fakeSocket() {
  return {
    readyState: ENHANCE_SOCKET_CONNECTING,
    sent: [],
    closed: null,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(data) { this.sent.push(data); },
    close(code, reason) {
      if (this.closed) return;
      this.readyState = ENHANCE_SOCKET_CLOSED;
      this.closed = { code: code ?? 1000, reason };
      this.onclose?.({ code: code ?? 1000, reason });
    },
    open() { this.readyState = ENHANCE_SOCKET_OPEN; this.onopen?.(); },
    receive(buffer) { this.onmessage?.({ data: buffer }); },
  };
}

function enhancedFrame(sequence, timestampMs, payloadByte = 7) {
  const buffer = new ArrayBuffer(VOICE_ENHANCE_FRAME_HEADER_BYTES + 4);
  const view = new DataView(buffer);
  view.setUint32(0, sequence, true);
  view.setUint32(4, timestampMs, true);
  new Uint8Array(buffer, VOICE_ENHANCE_FRAME_HEADER_BYTES).fill(payloadByte);
  return buffer;
}

function controlDegradingFrame() {
  const buffer = new ArrayBuffer(VOICE_ENHANCE_FRAME_HEADER_BYTES);
  new DataView(buffer).setUint32(0, VOICE_ENHANCE_CONTROL_DEGRADING_SEQUENCE, true);
  return buffer;
}

test("conecta, recebe o 1º frame aprimorado e repassa só o payload (sem o cabeçalho)", async () => {
  const sockets = [];
  const clock = fakeClock();
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => ({ ticket: "t", expiresInMs: 20000 }),
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
    now: () => 1000,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  const frames = [];
  connection.onEnhancedFrame((frame) => frames.push(frame));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  sockets[0].receive(enhancedFrame(0, 980));
  assert.equal(frames.length, 1);
  assert.equal(frames[0].byteLength, 4, "o frame entregue não deve incluir o cabeçalho de 8 bytes");
  assert.equal(connection.connectionStats.everConnected, true);
  assert.equal(connection.connectionStats.lastRttMs, 20);
  assert.equal(clock.pendingCount(), 0, "o 1º frame recebido cancela o timer de connectTimeoutMs");
});

test("nunca recebe o 1º frame dentro do prazo: fecha o socket e trata como 'nunca conectou' (degrada sem retry)", async () => {
  const sockets = [];
  const clock = fakeClock();
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => ({ ticket: "t", expiresInMs: 20000 }),
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    connectTimeoutMs: 3000,
  });
  const degraded = [];
  connection.onDegraded(() => degraded.push(true));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  clock.fireAllTimeouts(); // nenhum frame chegou — o prazo de conexão expira
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.ok(sockets[0].closed, "o timeout deve fechar o socket que nunca respondeu");
  assert.equal(degraded.length, 1, "nunca chegou a receber um frame: fallback imediato, sem 2ª tentativa");
  assert.equal(sockets.length, 1);
});

test("falha ao conectar (ticket nunca chega) degrada de imediato, sem nenhuma 2ª tentativa", async () => {
  let ticketCalls = 0;
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => { ticketCalls += 1; throw new Error("sem rede"); },
    createSocket: () => fakeSocket(),
  });
  const degraded = [];
  connection.onDegraded(() => degraded.push(true));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(degraded.length, 1);
  assert.equal(ticketCalls, 1, "fallback imediato: nunca tenta de novo depois de falhar sem jamais ter conectado");
  assert.equal(connection.isDegraded, true);
});

test("socket cai depois de já ter conectado: tenta reconectar uma vez antes de degradar", async () => {
  const sockets = [];
  const clock = fakeClock();
  let ticketCalls = 0;
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => { ticketCalls += 1; return { ticket: "t", expiresInMs: 20000 }; },
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
    now: () => 1000,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  const degraded = [];
  connection.onDegraded(() => degraded.push(true));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  sockets[0].receive(enhancedFrame(0, 980)); // conecta de verdade
  sockets[0].onclose({ code: 1006 }); // queda abrupta
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(ticketCalls, 2, "deve ter tentado reconectar exatamente 1 vez");
  assert.equal(degraded.length, 0, "ainda não esgotou a tentativa de reconexão");

  sockets[1].open();
  sockets[1].onclose({ code: 1006 }); // cai de novo — agora degrada de vez
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(ticketCalls, 2, "depois de degradar, nunca tenta reconectar de novo nesta chamada");
  assert.equal(degraded.length, 1);
  assert.equal(connection.isDegraded, true);
});

test("frame de controle 'degradando' (sequence 0xFFFFFFFF) é tratado como queda", async () => {
  const sockets = [];
  const clock = fakeClock();
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => ({ ticket: "t", expiresInMs: 20000 }),
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
    now: () => 1000,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  const degraded = [];
  connection.onDegraded(() => degraded.push(true));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  sockets[0].receive(controlDegradingFrame());
  assert.ok(sockets[0].closed, "o frame de controle fecha o socket");
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  // Nunca chegou a confirmar um frame de áudio de verdade — mesma regra de "nunca conectou".
  assert.equal(degraded.length, 1);
});

test("RTT excessivo depois de já conectado passa pela mesma trilha de retry antes de degradar", async () => {
  const sockets = [];
  const clock = fakeClock();
  let now = 1000;
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => ({ ticket: "t", expiresInMs: 20000 }),
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
    now: () => now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  const degraded = [];
  connection.onDegraded(() => degraded.push(true));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  sockets[0].receive(enhancedFrame(0, 1000)); // RTT 0 — conecta de verdade
  now = 1000 + VOICE_ENHANCE_MAX_RTT_MS + 50;
  sockets[0].receive(enhancedFrame(1, 1000)); // RTT acima do limite — 1ª falha, fecha e tenta reconectar
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(degraded.length, 0);
  assert.equal(sockets.length, 2, "deve ter aberto um 2º socket pra reconectar");
});

test("sendFrame nunca envia depois de degradado, e dropa silenciosamente sem socket aberto", async () => {
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => { throw new Error("sem rede"); },
    createSocket: () => fakeSocket(),
  });
  assert.doesNotThrow(() => connection.sendFrame(new ArrayBuffer(4)));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(connection.isDegraded, true);
  assert.doesNotThrow(() => connection.sendFrame(new ArrayBuffer(4)));
});

test("close() nunca dispara onDegraded nem conta como falha (saída deliberada)", async () => {
  const sockets = [];
  const clock = fakeClock();
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => ({ ticket: "t", expiresInMs: 20000 }),
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  const degraded = [];
  connection.onDegraded(() => degraded.push(true));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  connection.close();
  assert.equal(degraded.length, 0);
  assert.ok(sockets[0].closed);
});

test("reportUnderrun acima do limite dispara a mesma trilha de retry/degradação", async () => {
  const sockets = [];
  const clock = fakeClock();
  const connection = new VoiceEnhanceConnection({
    fetchTicket: async () => ({ ticket: "t", expiresInMs: 20000 }),
    createSocket: () => { const socket = fakeSocket(); sockets.push(socket); return socket; },
    now: () => 1000,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  const degraded = [];
  connection.onDegraded(() => degraded.push(true));
  connection.connect();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  sockets[0].open();
  sockets[0].receive(enhancedFrame(0, 1000)); // conecta de verdade
  connection.reportUnderrun(VOICE_ENHANCE_MAX_CONSECUTIVE_UNDERRUNS + 1);
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(degraded.length, 0, "1ª ocorrência ainda é só a tentativa de reconexão");
  assert.equal(sockets.length, 2);
});

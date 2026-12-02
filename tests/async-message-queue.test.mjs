import assert from "node:assert/strict";
import test from "node:test";
import { AsyncSerialQueue } from "../frontend/app/room-client/async-message-queue.ts";

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

test("processa itens na ordem recebida, um de cada vez", async () => {
  const order = [];
  const gate = deferred();
  let releaseFirst;
  const queue = new AsyncSerialQueue(async (item) => {
    order.push(`start:${item}`);
    if (item === 1) { await new Promise((resolve) => { releaseFirst = resolve; }); }
    order.push(`end:${item}`);
  });
  queue.push(1);
  queue.push(2);
  queue.push(3);
  // Enquanto o item 1 não libera, nada além dele deveria ter começado —
  // prova de que não há duas execuções concorrentes.
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(order, ["start:1"]);
  releaseFirst();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(order, ["start:1", "end:1", "start:2", "end:2", "start:3", "end:3"]);
  void gate;
});

test("um item que lança erro não interrompe os seguintes", async () => {
  const processed = [];
  const errors = [];
  const queue = new AsyncSerialQueue(async (item) => {
    if (item === "ruim") throw new Error("mensagem inválida");
    processed.push(item);
  }, { onError: (error, item) => errors.push({ message: error.message, item }) });
  queue.push("a");
  queue.push("ruim");
  queue.push("b");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(processed, ["a", "b"]);
  assert.deepEqual(errors, [{ message: "mensagem inválida", item: "ruim" }]);
});

test("captura rejeição assíncrona real (não apenas erro síncrono)", async () => {
  const errors = [];
  const queue = new AsyncSerialQueue(async (item) => {
    await Promise.resolve();
    if (item === "falha-async") throw new Error("falhou depois de um await");
  }, { onError: (error) => errors.push(error.message) });
  queue.push("ok");
  queue.push("falha-async");
  queue.push("ok-de-novo");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(errors, ["falhou depois de um await"]);
});

test("respeita o limite de itens pendentes e avisa quando descarta", async () => {
  const gate = deferred();
  const dropped = [];
  const queue = new AsyncSerialQueue(async () => { await gate.promise; }, { maxPending: 2, onDropped: (item) => dropped.push(item) });
  // "1" começa a processar na hora (sai da fila, fica "em voo" aguardando o
  // gate) — maxPending conta só o que ainda não começou a processar.
  assert.equal(queue.push("1"), true);
  assert.equal(queue.push("2"), true);
  assert.equal(queue.push("3"), true);
  assert.equal(queue.push("4"), false); // "2" e "3" já ocupam as 2 vagas da fila
  assert.deepEqual(dropped, ["4"]);
  gate.resolve();
});

test("clear() descarta itens pendentes sem processar, mas não afeta o item em execução", async () => {
  const processed = [];
  const gate = deferred();
  const queue = new AsyncSerialQueue(async (item) => {
    if (item === 1) await gate.promise;
    processed.push(item);
  });
  queue.push(1);
  queue.push(2);
  queue.push(3);
  await Promise.resolve();
  queue.clear();
  gate.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(processed, [1]); // 2 e 3 foram descartados pelo clear()
});

test("dispose() impede novos itens e para de processar", async () => {
  const processed = [];
  const queue = new AsyncSerialQueue(async (item) => { processed.push(item); });
  queue.push(1);
  queue.dispose();
  assert.equal(queue.push(2), false);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(!processed.includes(2));
});

// Regressão (2026-12-02, "preso em Reconectando, só F5 resolve"): fechar um RTCPeerConnection com createOffer/
// setRemoteDescription pendente deixa a promise pendente para sempre — sem prazo por item, a fila morria e o próximo
// signal_ready nunca era processado.
function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    setTimeout(fn, ms) { const handle = next++; pending.set(handle, { fn, ms }); return handle; },
    clearTimeout(handle) { pending.delete(handle); },
    fireAll() { const due = [...pending.values()]; pending.clear(); for (const { fn } of due) fn(); },
    get size() { return pending.size; },
  };
}
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

test("handler que nunca resolve não bloqueia o próximo item (prazo por item)", async () => {
  const timers = fakeTimers();
  const processed = [];
  const timedOut = [];
  const queue = new AsyncSerialQueue(async (item) => {
    if (item === "preso") await new Promise(() => {}); // a promise do WebRTC que nunca volta
    processed.push(item);
  }, { itemTimeoutMs: 10_000, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, onTimeout: (item) => timedOut.push(item) });
  queue.push("preso");
  queue.push("signal_ready");
  await flush();
  assert.deepEqual(processed, [], "antes do prazo, a fila espera (ordem preservada)");
  timers.fireAll();
  await flush();
  assert.deepEqual(timedOut, ["preso"]);
  assert.deepEqual(processed, ["signal_ready"], "o item seguinte é processado depois do prazo");
  assert.equal(timers.size, 0, "o timer do item que terminou a tempo foi limpo");
});

test("itens que ficaram obsoletos enquanto esperavam são descartados sem processar", async () => {
  let currentEpoch = 1;
  const processed = [];
  let release;
  const queue = new AsyncSerialQueue(async (item) => {
    if (item.message === "lento") await new Promise((resolve) => { release = resolve; });
    processed.push(`${item.epoch}:${item.message}`);
  }, { isStale: (item) => item.epoch !== currentEpoch });
  queue.push({ epoch: 1, message: "lento" });
  queue.push({ epoch: 1, message: "offer-antiga" });
  queue.push({ epoch: 2, message: "signal_ready" });
  await flush();
  currentEpoch = 2; // nova tentativa começou enquanto o primeiro item processava
  release();
  await flush();
  assert.deepEqual(processed, ["1:lento", "2:signal_ready"]);
});

test("rejeição tardia de um item abandonado pelo prazo vai para onError (nunca fica sem tratamento)", async () => {
  const timers = fakeTimers();
  const errors = [];
  let rejectLate;
  const queue = new AsyncSerialQueue(() => new Promise((_, reject) => { rejectLate = reject; }), {
    itemTimeoutMs: 10_000, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, onError: (error) => errors.push(error.message),
  });
  queue.push("a");
  await flush();
  timers.fireAll();
  await flush();
  rejectLate(new Error("par fechado"));
  await flush();
  assert.deepEqual(errors, ["par fechado"]);
});

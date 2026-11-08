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

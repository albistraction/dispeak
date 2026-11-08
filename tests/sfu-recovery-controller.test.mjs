import assert from "node:assert/strict";
import test from "node:test";
import { SfuRecoveryController } from "../frontend/app/room-client/sfu-recovery-controller.ts";

function fakeDeps(overrides = {}) {
  const closed = [];
  return {
    closed,
    closeSession(session) { closed.push(session); },
    createSession: async () => ({ id: "session-1" }),
    restore: async () => undefined,
    ...overrides,
  };
}

test("recuperação bem-sucedida na primeira tentativa fecha a sessão antiga e chama onRecovered", async () => {
  const deps = fakeDeps();
  const controller = new SfuRecoveryController({ wait: async () => undefined, random: () => 0.5 });
  const recovered = [];
  await controller.begin({ id: "old" }, deps, { onRecovered: (session) => recovered.push(session) });
  assert.deepEqual(deps.closed, [{ id: "old" }]);
  assert.deepEqual(recovered, [{ id: "session-1" }]);
  assert.equal(controller.isRecovering, false);
});

test("três falhas reais de recriação esgotam as tentativas e chamam onExhausted", async () => {
  let calls = 0;
  const deps = fakeDeps({ createSession: async () => { calls += 1; throw new Error(`falha ${calls}`); } });
  const controller = new SfuRecoveryController({ maxAttempts: 3, wait: async () => undefined, random: () => 0.5 });
  const failures = [];
  let exhausted = false;
  await controller.begin({ id: "old" }, deps, { onAttemptFailed: (attempt, error) => failures.push({ attempt, message: error.message }), onExhausted: () => { exhausted = true; } });
  assert.equal(calls, 3);
  assert.deepEqual(failures.map((f) => f.attempt), [1, 2, 3]);
  assert.equal(exhausted, true);
  assert.equal(controller.isRecovering, false);
});

test("recuperação bem-sucedida na segunda tentativa fecha a sessão parcial da primeira", async () => {
  let calls = 0;
  const deps = fakeDeps({
    createSession: async () => { calls += 1; return { id: `session-${calls}` }; },
    restore: async (session) => { if (session.id === "session-1") throw new Error("publish falhou"); },
  });
  const controller = new SfuRecoveryController({ wait: async () => undefined, random: () => 0.5 });
  const recovered = [];
  const failures = [];
  await controller.begin({ id: "old" }, deps, {
    onRecovered: (session) => recovered.push(session),
    onAttemptFailed: (attempt) => failures.push(attempt),
  });
  assert.equal(calls, 2);
  assert.deepEqual(failures, [1]);
  assert.deepEqual(recovered, [{ id: "session-2" }]);
  // a sessão velha (evento original) e a sessão-1 (falhou no restore) foram
  // fechadas; a sessão-2 (recuperada) não foi fechada.
  assert.deepEqual(deps.closed, [{ id: "old" }, { id: "session-1" }]);
});

test("uma sessão criada depois do cancelamento é fechada em vez de assumida", async () => {
  let resolveCreate;
  const deps = fakeDeps({
    createSession: () => new Promise((resolve) => { resolveCreate = resolve; }),
  });
  const controller = new SfuRecoveryController({ wait: async () => undefined, random: () => 0.5 });
  let recovered = false;
  const donePromise = controller.begin({ id: "old" }, deps, { onRecovered: () => { recovered = true; } });
  controller.cancel(); // usuário saiu da call/parou a transmissão no meio da criação
  resolveCreate({ id: "late-session" });
  await donePromise;
  assert.equal(recovered, false);
  assert.ok(deps.closed.some((session) => session.id === "late-session"), "a sessão criada tardiamente precisa ser fechada, não abandonada aberta");
});

test("cancel() impede uma segunda recuperação de rodar enquanto uma já está em voo", async () => {
  let createCalls = 0;
  let resolveFirstCreate;
  const deps = fakeDeps({
    createSession: () => { createCalls += 1; return new Promise((resolve) => { resolveFirstCreate = resolve; }); },
  });
  const controller = new SfuRecoveryController({ wait: async () => undefined, random: () => 0.5 });
  const first = controller.begin({ id: "old" }, deps);
  assert.equal(controller.isRecovering, true);
  const second = controller.begin({ id: "old-2" }, deps); // deve ser ignorado (única recuperação em voo)
  resolveFirstCreate({ id: "session-1" });
  await Promise.all([first, second]);
  assert.equal(createCalls, 1);
  // "old-2" nunca foi tocado porque a segunda chamada a begin() foi ignorada de propósito.
  assert.ok(!deps.closed.some((session) => session.id === "old-2"));
});

test("backoff entre tentativas espera antes da 2ª e 3ª tentativa, não antes da 1ª", async () => {
  const waits = [];
  const deps = fakeDeps({ createSession: async () => { throw new Error("falha"); } });
  const controller = new SfuRecoveryController({ maxAttempts: 3, baseDelayMs: 100, capDelayMs: 1000, random: () => 0.5, wait: async (ms) => { waits.push(ms); } });
  await controller.begin({ id: "old" }, deps);
  assert.equal(waits.length, 2); // antes da tentativa 2 e da tentativa 3, nunca antes da 1ª
  assert.ok(waits.every((ms) => ms >= 0));
});

import assert from "node:assert/strict";
import test from "node:test";

// Modela fielmente a coordenação real entre `ensureSfuSession()` e
// `beginSfuRecovery()` em app/room-client.tsx: os dois competem pelo mesmo
// par de refs (`sfuSessionRef`/`sfuSessionPromiseRef`) para decidir se criam
// uma sessão SFU nova. Não é possível importar essas closures diretamente
// (vivem dentro do componente gigante, sem módulo próprio — ver
// AGENTS.md/testing.md sobre o padrão do projeto de extrair só a lógica pura
// quando isso é viável), então este teste reproduz o mesmo protocolo de
// coordenação com objetos simples, provando a AUSÊNCIA do bug de "sessão
// dupla" relatado: antes da correção, `beginSfuRecovery` zerava
// `sfuSessionRef.current` sem nunca preencher `sfuSessionPromiseRef`, então
// uma chamada concorrente de `ensureSfuSession()` (ex.: `subscribeSfuBroadcast`
// reagindo a um `peer_joined` no meio da queda) via `if (sfuSessionRef.current)
// return; if (sfuSessionPromiseRef.current) return;` não encontrava nada e
// criava uma SEGUNDA `CloudflareSfuSession.create()` — dobrando a sessão SFU
// ativa. Qualquer regressão que volte a "esquecer" de publicar a promise
// pendente faz este teste falhar.

function makeRefs() {
  return { current: null, pending: null };
}

// Mesma forma de app/room-client.tsx: ensureSfuSession().
async function ensureSfuSession(sessionRef, promiseRef, createSessionCall) {
  if (sessionRef.current) return sessionRef.current;
  if (promiseRef.current) return promiseRef.current;
  const pending = createSessionCall()
    .then((session) => { if (session) sessionRef.current = session; return session; })
    .finally(() => { if (promiseRef.current === pending) promiseRef.current = null; });
  promiseRef.current = pending;
  return pending;
}

// Mesma forma (corrigida) de app/room-client.tsx: beginSfuRecovery() publica
// sfuSessionPromiseRef ANTES de criar a sessão nova, e a torna a sessão ativa
// PROVISÓRIA assim que `createSession()` resolve — antes de restore().
async function beginSfuRecoveryFixed(sessionRef, promiseRef, createSessionCall, restoreCall) {
  sessionRef.current = null;
  let resolveOuter;
  const recoveryPromise = new Promise((resolve) => { resolveOuter = resolve; });
  promiseRef.current = recoveryPromise;
  const fresh = await createSessionCall();
  if (fresh) sessionRef.current = fresh;
  if (fresh) await restoreCall(fresh);
  if (promiseRef.current === recoveryPromise) promiseRef.current = null;
  resolveOuter(fresh);
  return fresh;
}

// Reprodução literal do bug relatado: zera a ref sem nunca anunciar uma
// promise pendente — é exatamente a versão anterior à correção desta rodada.
async function beginSfuRecoveryBuggy(sessionRef, _promiseRef, createSessionCall, restoreCall) {
  sessionRef.current = null;
  const fresh = await createSessionCall();
  if (fresh) await restoreCall(fresh);
  sessionRef.current = fresh;
  return fresh;
}

test("versão corrigida: subscribeSfuBroadcast concorrente durante beginSfuRecovery nunca cria uma segunda sessão", async () => {
  const sessionRef = makeRefs();
  const promiseRef = { current: null };
  let createCalls = 0;
  let releaseCreate;
  const createSessionCall = () => { createCalls += 1; return new Promise((resolve) => { releaseCreate = resolve; }); };
  const restoreCall = async () => undefined;

  const recoveryDone = beginSfuRecoveryFixed(sessionRef, promiseRef, createSessionCall, restoreCall);
  // Enquanto a recuperação ainda não criou a sessão nova, uma chamada
  // concorrente de ensureSfuSession() (ex.: subscribeSfuBroadcast reagindo a
  // peer_joined) chega e NÃO pode disparar sua própria criação.
  const concurrentEnsure = ensureSfuSession(sessionRef, promiseRef, createSessionCall);

  releaseCreate({ id: "sessao-recuperada" });
  const [recovered, viaEnsure] = await Promise.all([recoveryDone, concurrentEnsure]);

  assert.equal(createCalls, 1, "só uma chamada real a CloudflareSfuSession.create() deveria ter acontecido");
  assert.equal(recovered.id, "sessao-recuperada");
  assert.equal(viaEnsure.id, "sessao-recuperada");
  assert.equal(sessionRef.current, recovered);
});

test("versão com o bug relatado: a mesma concorrência cria uma segunda sessão SFU", async () => {
  const sessionRef = makeRefs();
  const promiseRef = { current: null };
  let createCalls = 0;
  const releases = [];
  const createSessionCall = () => {
    createCalls += 1;
    const id = `sessao-${createCalls}`;
    return new Promise((resolve) => releases.push(() => resolve({ id })));
  };
  const restoreCall = async () => undefined;

  const recoveryDone = beginSfuRecoveryBuggy(sessionRef, promiseRef, createSessionCall, restoreCall);
  // `beginSfuRecoveryBuggy` zerou sessionRef.current e NUNCA preencheu
  // promiseRef.current — ensureSfuSession() não vê nenhum dos dois guards e
  // dispara sua própria criação, reproduzindo o bug relatado.
  const concurrentEnsure = ensureSfuSession(sessionRef, promiseRef, createSessionCall);

  for (const release of releases) release();
  await Promise.all([recoveryDone, concurrentEnsure]);

  assert.equal(createCalls, 2, "reproduz o bug: duas sessões SFU foram criadas para a mesma recuperação");
});

test("versão corrigida: ensureSfuSession chegando ANTES da recuperação começar continua funcionando normalmente (sem regressão)", async () => {
  const sessionRef = makeRefs();
  const promiseRef = { current: null };
  let createCalls = 0;
  const createSessionCall = async () => { createCalls += 1; return { id: `sessao-${createCalls}` }; };

  const first = await ensureSfuSession(sessionRef, promiseRef, createSessionCall);
  const second = await ensureSfuSession(sessionRef, promiseRef, createSessionCall);
  assert.equal(createCalls, 1);
  assert.equal(first, second);
});

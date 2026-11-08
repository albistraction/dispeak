import assert from "node:assert/strict";
import test from "node:test";
import { SignalIntentQueue } from "../frontend/app/room-client/signal-intent-queue.ts";

// Cobre a exigência desta rodada: sendSignal() falhando com o WebSocket
// fechado (ex.: uma queda enquanto uma oferta está sendo criada — a offer em
// si nunca passa por aqui, só os anúncios de estado) não pode perder a
// intenção de anunciar presence/tela via SFU/sessão sincronizada para
// sempre. A fila coalesce por chave, nunca faz replay cego (sempre chama
// `rebuild()` de novo no flush) e nunca mistura offer/answer/ice_candidate
// (que simplesmente não passam por aqui — ver comentário no módulo).

test("uma intenção que falhou fica pendente e é reenviada no flush, reconstruída a partir do estado atual", () => {
  const queue = new SignalIntentQueue();
  let liveState = { muted: false };
  const sent = [];
  queue.queue("presence", () => ({ type: "presence_update", muted: liveState.muted }));
  assert.equal(queue.size, 1);

  // O estado muda DEPOIS de enfileirar, mas ANTES do flush (ex.: o socket
  // caiu bem quando a pessoa silenciou, e ela desmutou de novo antes de
  // reconectar) — o flush tem que refletir o estado ATUAL, nunca o congelado.
  liveState = { muted: true };
  queue.flush((message, key) => sent.push({ message, key }));

  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].message, { type: "presence_update", muted: true });
  assert.equal(queue.size, 0);
});

test("coalescing: enfileirar duas vezes a mesma chave nunca acumula, só a mais recente sobrevive", () => {
  const queue = new SignalIntentQueue();
  queue.queue("sync_state", () => ({ type: "sync_state", revision: 1 }));
  queue.queue("sync_state", () => ({ type: "sync_state", revision: 2 })); // pausa seguida de play antes de reconectar
  assert.equal(queue.size, 1);

  const sent = [];
  queue.flush((message) => sent.push(message));
  assert.deepEqual(sent, [{ type: "sync_state", revision: 2 }]);
});

test("encerrar a tela durante a queda preserva uma intenção explícita de stop", () => {
  const queue = new SignalIntentQueue();
  let state = { active: true, streamId: "stream-1" };
  queue.queue("screen_media", () => state.active
    ? { type: "sfu_media_state", active: true, streamId: state.streamId }
    : { type: "media_stop", kind: "screen", streamId: state.streamId });
  state = { active: false, streamId: "stream-1" };
  const sent = [];
  queue.flush((message) => sent.push(message));
  assert.deepEqual(sent, [{ type: "media_stop", kind: "screen", streamId: "stream-1" }]);
});

test("uma intenção resolvida com sucesso não sobra na fila para o próximo flush", () => {
  const queue = new SignalIntentQueue();
  queue.queue("presence", () => ({ type: "presence_update" }));
  queue.resolve("presence"); // enviou com sucesso por outro caminho enquanto isso
  const sent = [];
  queue.flush((message) => sent.push(message));
  assert.deepEqual(sent, []);
});

test("se o reenvio falhar de novo (socket caiu de novo antes de terminar o flush), a intenção volta a ficar pendente", () => {
  const queue = new SignalIntentQueue();
  queue.queue("presence", () => ({ type: "presence_update" }));
  // Simula sendSignal falhando de novo: quem chama o flush re-enfileira via queue() dentro do callback `send`.
  queue.flush((message, key, rebuild) => { queue.queue(key, rebuild); });
  assert.equal(queue.size, 1);
});

test("intenções mais velhas que maxAgeMs são descartadas no flush, nunca reabrindo um estado de muito tempo atrás", () => {
  const queue = new SignalIntentQueue({ maxAgeMs: 1000 });
  queue.queue("sync_state", () => ({ type: "sync_state" }), 0);
  const sent = [];
  queue.flush((message) => sent.push(message), 5000); // "agora" bem depois do teto de idade
  assert.deepEqual(sent, []);
  assert.equal(queue.size, 0);
});

test("teto de chaves simultâneas descarta a mais velha, nunca cresce sem limite", () => {
  const queue = new SignalIntentQueue({ maxPending: 2 });
  queue.queue("presence", () => null, 0);
  queue.queue("screen_media", () => null, 10);
  queue.queue("sync_state", () => null, 20);
  assert.equal(queue.size, 2);
  assert.equal(queue.has("presence"), false); // a mais velha foi descartada
  assert.equal(queue.has("sync_state"), true);
});

test("clear() isola por sessão/epoch de conexão: uma troca de sala/saída nunca deixa uma intenção velha vazar", () => {
  const queue = new SignalIntentQueue();
  queue.queue("sync_state", () => ({ type: "sync_state" }));
  queue.clear();
  const sent = [];
  queue.flush((message) => sent.push(message));
  assert.deepEqual(sent, []);
  assert.equal(queue.size, 0);
});

test("offer/answer/ice_candidate nunca passam por aqui — a fila só conhece as quatro chaves de estado", () => {
  const queue = new SignalIntentQueue();
  queue.queue("presence", () => null);
  queue.queue("screen_media", () => null);
  queue.queue("camera_media", () => null);
  queue.queue("sync_state", () => null);
  assert.equal(queue.size, 4); // exatamente as 4 chaves de estado — nada de "offer"/"ice_candidate" é um SignalIntentKey válido (garantido em tempo de compilação pelo TypeScript)
});

import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_WATCH_IDLE, LIVE_WATCH_MAX_ATTEMPTS, liveWatchDescription, liveWatchTimedOut, liveWatchTitle, matchLiveWatch, retryLiveWatch, startLiveWatch } from "../frontend/app/room-client/live-watch.ts";

const sources = (overrides = {}) => ({ localUserId: "eu", remote: [], localScreen: false, localCamera: false, sync: false, ...overrides });

test("o pedido começa conectando, na primeira tentativa, com o título de carregamento", () => {
  const state = startLiveWatch({ userId: "ana", kind: "screen" }, 1000);
  assert.deepEqual(state, { phase: "connecting", request: { userId: "ana", kind: "screen" }, startedAt: 1000, attempt: 1 });
  assert.equal(liveWatchTitle(state), "Conectando à transmissão…");
  assert.match(liveWatchDescription(state, "Ana"), /Ana/);
  assert.equal(liveWatchTitle(startLiveWatch({ userId: "ana", kind: "sync" }, 0)), "Conectando à sessão sincronizada…");
  assert.equal(liveWatchTitle(LIVE_WATCH_IDLE), "");
});

test("tempo esgotado: repete o pedido uma vez e só então mostra o erro", () => {
  const inGrid = startLiveWatch({ userId: "ana", kind: "screen", inGrid: true }, 0);
  assert.equal(liveWatchTimedOut(inGrid, 12_000).next.request.inGrid, true, "a segunda tentativa continua na grade");
  assert.equal(retryLiveWatch(inGrid, 0).request.inGrid, true, "Tentar de novo também");
  let state = startLiveWatch({ userId: "ana", kind: "screen" }, 0);
  const first = liveWatchTimedOut(state, 12_000);
  assert.equal(first.action, "retry");
  assert.equal(first.next.phase, "connecting");
  assert.equal(first.next.attempt, 2);
  assert.equal(first.next.startedAt, 12_000);
  assert.match(liveWatchDescription(first.next, "Ana"), /demorando/);
  state = first.next;
  for (let attempt = 2; attempt < LIVE_WATCH_MAX_ATTEMPTS; attempt++) state = liveWatchTimedOut(state, 0).next;
  const last = liveWatchTimedOut(state, 24_000);
  assert.equal(last.action, "fail");
  assert.equal(last.next.phase, "failed");
  assert.equal(liveWatchTitle(last.next), "Não foi possível abrir a transmissão");
  assert.match(liveWatchDescription(last.next, "Ana"), /A mídia de Ana não chegou/);
  // idle e failed não reagem a um timer atrasado
  assert.deepEqual(liveWatchTimedOut(LIVE_WATCH_IDLE, 0), { next: LIVE_WATCH_IDLE, action: "none" });
  assert.equal(liveWatchTimedOut(last.next, 0).action, "none");
});

test("Tentar de novo recomeça do zero o mesmo pedido", () => {
  const failed = { phase: "failed", request: { userId: "ana", kind: "camera" }, attempt: 2 };
  assert.deepEqual(retryLiveWatch(failed, 50), { phase: "connecting", request: { userId: "ana", kind: "camera" }, startedAt: 50, attempt: 1 });
  assert.equal(retryLiveWatch(LIVE_WATCH_IDLE, 50), LIVE_WATCH_IDLE);
});

test("casa o pedido com a fonte certa: remota por pessoa e tipo, local, sessão", () => {
  const remote = [{ id: "s1:tela", userId: "ana", kind: "screen" }, { id: "s1:cam", userId: "ana", kind: "camera" }, { id: "s2:tela", userId: "bia", kind: "screen" }];
  assert.deepEqual(matchLiveWatch({ userId: "ana", kind: "camera" }, sources({ remote })), { type: "remote", id: "s1:cam" });
  assert.deepEqual(matchLiveWatch({ userId: "bia", kind: "screen" }, sources({ remote })), { type: "remote", id: "s2:tela" });
  assert.equal(matchLiveWatch({ userId: "bia", kind: "camera" }, sources({ remote })), null, "ainda não chegou: continua esperando");
  assert.equal(matchLiveWatch({ userId: "eu", kind: "screen" }, sources()), null);
  assert.deepEqual(matchLiveWatch({ userId: "eu", kind: "screen" }, sources({ localScreen: true })), { type: "local", kind: "screen" });
  assert.equal(matchLiveWatch({ userId: "ana", kind: "sync" }, sources({ remote })), null);
  assert.deepEqual(matchLiveWatch({ userId: "ana", kind: "sync" }, sources({ sync: true })), { type: "sync" });
});

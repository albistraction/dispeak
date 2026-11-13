import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { EMPTY_SCREEN_WATCHERS, MAX_WATCHED_STREAMS, VIEWER_REJOIN_QUIET_MS, applyWatchState, dropWatcherSession, normalizeWatchState, shouldAnnounceViewer, streamIdOfBroadcast, streamViewers, viewerChanges, viewerCountLabel, watchedScreenStreamIds, watcherSessions } from "../frontend/app/room-client/stream-viewers.ts";

const root = new URL("../", import.meta.url);
const people = { ana: { userId: "ana", displayName: "Ana" }, bia: { userId: "bia", displayName: "Bia" }, caio: { userId: "caio", displayName: "Caio" } };
const lookup = (userId) => people[userId];

test("o que eu assisto: só telas remotas abertas, pelo streamId, em ordem estável", () => {
  const broadcasts = [
    { id: "s2:stream-b", kind: "screen" },
    { id: "s1:stream-a", kind: "screen" },
    { id: "s1:cam-1", kind: "camera" },
    { id: "s3:stream-a", kind: "screen" },
  ];
  assert.deepEqual(watchedScreenStreamIds(broadcasts), ["stream-a", "stream-b"]);
  assert.equal(streamIdOfBroadcast("0f8e-sessao:{abc:def}"), "{abc:def}", "streamId com dois-pontos sobrevive");
  assert.equal(watchedScreenStreamIds(Array.from({ length: 20 }, (_, index) => ({ id: `s:${String(index).padStart(2, "0")}`, kind: "screen" }))).length, MAX_WATCHED_STREAMS);
});

test("watch_state vindo da rede é validado", () => {
  assert.equal(normalizeWatchState("stream-a"), null);
  assert.equal(normalizeWatchState(undefined), null);
  assert.deepEqual(normalizeWatchState(["b", "a", "a", 5, "", "x".repeat(181)]), ["a", "b"]);
  assert.deepEqual(normalizeWatchState([]), []);
});

test("aplica, ignora repetido e some quando a lista fica vazia ou a sessão sai", () => {
  const one = applyWatchState(EMPTY_SCREEN_WATCHERS, "s-bia", "bia", ["stream-a"]);
  assert.deepEqual(watcherSessions(one, "stream-a"), ["s-bia"]);
  assert.equal(applyWatchState(one, "s-bia", "bia", ["stream-a"]), one, "mesma lista = mesmo objeto");
  const none = applyWatchState(one, "s-bia", "bia", []);
  assert.deepEqual(none, {});
  assert.equal(applyWatchState(none, "s-bia", "bia", []), none);
  assert.deepEqual(dropWatcherSession(one, "s-bia"), {});
  assert.equal(dropWatcherSession(one, "outra"), one);
});

test("quem entrou e quem saiu da plateia de uma tela", () => {
  const before = applyWatchState(EMPTY_SCREEN_WATCHERS, "s-bia", "bia", ["minha"]);
  const after = applyWatchState(applyWatchState(before, "s-caio", "caio", ["minha", "outra"]), "s-bia", "bia", ["outra"]);
  assert.deepEqual(viewerChanges(before, after, "minha"), { joined: ["s-caio"], left: ["s-bia"] });
  assert.deepEqual(viewerChanges(before, after, "outra"), { joined: ["s-bia", "s-caio"], left: [] });
});

test("plateia: uma pessoa por usuário (duas abas contam uma), eu incluído quando assisto, nunca o dono", () => {
  let watchers = applyWatchState(EMPTY_SCREEN_WATCHERS, "s-bia-1", "bia", ["tela-ana"]);
  watchers = applyWatchState(watchers, "s-bia-2", "bia", ["tela-ana"]);
  watchers = applyWatchState(watchers, "s-ana", "ana", ["tela-ana"]);
  watchers = applyWatchState(watchers, "s-x", "desconhecido", ["tela-ana"]);
  const viewers = streamViewers(watchers, "tela-ana", { ownerUserId: "ana", self: people.caio, lookup });
  assert.deepEqual(viewers.map((item) => item.displayName), ["Bia", "Caio", "Participante"]);
  assert.deepEqual(streamViewers(watchers, "tela-ana", { ownerUserId: "ana", self: null, lookup }).length, 2);
  assert.deepEqual(streamViewers(EMPTY_SCREEN_WATCHERS, "tela-ana", { ownerUserId: "ana", self: null, lookup }), []);
  assert.equal(viewerCountLabel(1), "1 pessoa assistindo");
  assert.equal(viewerCountLabel(3), "3 pessoas assistindo");
});

test("par recriado logo depois não toca 'começou a assistir' de novo", () => {
  assert.equal(shouldAnnounceViewer(undefined, 1000), true);
  assert.equal(shouldAnnounceViewer(1000, 1000 + VIEWER_REJOIN_QUIET_MS - 1), false);
  assert.equal(shouldAnnounceViewer(1000, 1000 + VIEWER_REJOIN_QUIET_MS + 1), true);
});

test("watch_state só pelo datachannel P2P: o backend não conhece o tipo e nenhuma mídia muda de caminho", async () => {
  const [room, signaling, types, grid] = await Promise.all([
    readFile(new URL("frontend/app/room-client.tsx", root), "utf8"),
    readFile(new URL("backend/Realtime/VoiceSignaling.cs", root), "utf8"),
    readFile(new URL("frontend/app/room-client/types.ts", root), "utf8"),
    readFile(new URL("frontend/app/room-client/call-grid.tsx", root), "utf8"),
  ]);
  assert.doesNotMatch(signaling, /watch_state/);
  assert.match(types, /\| \{ type: "watch_state"; streams: string\[\] \}/);
  assert.match(room, /broadcastWire\(\{ type: "watch_state", streams \}\);/);
  assert.doesNotMatch(room, /sendSignal\(\{ type: "watch_state"/);
  // reenviado a cada canal que abre (quem entra depois já recebe) e apagado com o par
  assert.match(room, /dataChannel\.send\(JSON\.stringify\(\{ type: "watch_state", streams: watchedScreensRef\.current \} satisfies WireMessage\)\)/);
  assert.match(room, /commitScreenWatchers\(dropWatcherSession\(screenWatchersRef\.current, sessionId\)\)/);
  assert.match(room, /playUiSound\("viewer-join"\)/);
  // no quadradinho e no cabeçalho do palco; nunca no dock de voz da sidebar
  assert.match(grid, /<StreamViewersBadge viewers=\{tile\.source\.viewers\} \/>/);
  assert.match(room, /<StreamViewersBadge viewers=\{focusedScreenViewers\}/);
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  assert.doesNotMatch(workspace, /StreamViewersBadge/);
});

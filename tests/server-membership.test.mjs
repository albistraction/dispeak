import assert from "node:assert/strict";
import test from "node:test";
import { applyServerChannels, canLeaveServer, serverHasChannel, serversAfterRemoval } from "../frontend/app/workspace-client/server-membership.ts";

const server = (id, ownerId, channelIds = []) => ({ id, ownerId, channels: channelIds.map((channelId) => ({ id: channelId })) });

test("canLeaveServer: membro pode sair, dono não", () => {
  assert.equal(canLeaveServer(server("s", "dono"), "ana"), true);
  assert.equal(canLeaveServer(server("s", "dono"), "dono"), false);
});

test("serversAfterRemoval: tira o servidor e seleciona o próximo com a primeira sala", () => {
  const result = serversAfterRemoval([server("a", "x", ["a1"]), server("b", "x", ["b1", "b2"])], "a");
  assert.deepEqual(result.remaining.map((item) => item.id), ["b"]);
  assert.equal(result.nextServerId, "b");
  assert.equal(result.nextChannelId, "b1");
});

test("serversAfterRemoval: último servidor deixa a seleção vazia", () => {
  assert.deepEqual(serversAfterRemoval([server("a", "x", ["a1"])], "a"), { remaining: [], nextServerId: "", nextChannelId: "" });
});

test("serverHasChannel: só sai da voz se a chamada for daquele servidor", () => {
  assert.equal(serverHasChannel(server("a", "x", ["voz"]), "voz"), true);
  assert.equal(serverHasChannel(server("a", "x", ["voz"]), "outra"), false);
  assert.equal(serverHasChannel(server("a", "x", ["voz"]), ""), false);
  assert.equal(serverHasChannel(undefined, "voz"), false);
});

test("salas novas entram só no servidor avisado, sem mexer no resto", () => {
  const current = [{ id: "a", name: "A", channels: [{ id: "1" }] }, { id: "b", name: "B", channels: [{ id: "2" }] }];
  const snapshot = [{ id: "a", channels: [] }, { id: "b", channels: [{ id: "2" }, { id: "3" }] }];
  const next = applyServerChannels(current, snapshot, "b");
  assert.equal(next[0], current[0]);
  assert.deepEqual(next[1], { id: "b", name: "B", channels: [{ id: "2" }, { id: "3" }] });
  assert.deepEqual(applyServerChannels(current, [], "b"), current);
});

import assert from "node:assert/strict";
import test from "node:test";
import { canLeaveServer, serverHasChannel, serversAfterRemoval } from "../frontend/app/workspace-client/server-membership.ts";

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

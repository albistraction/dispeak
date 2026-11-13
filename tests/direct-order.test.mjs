import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { bumpDirectConversation, directActivityAt, parseDirectMessageEvent, sortDirectConversations } from "../frontend/app/workspace-client/direct-order.ts";

const root = new URL("../", import.meta.url);
const conversation = (id, createdAt, lastMessageAt = null) => ({ id, createdAt, lastMessageAt, otherDisplayName: id });

test("conversas diretas: a de mensagem mais recente primeiro; sem mensagem vale a criação", () => {
  const list = [
    conversation("antiga", "2026-11-01T10:00:00Z", "2026-11-02T10:00:00Z"),
    conversation("recente", "2026-10-01T10:00:00Z", "2026-11-12T09:00:00Z"),
    conversation("nova-sem-mensagem", "2026-11-10T10:00:00Z"),
  ];
  assert.deepEqual(sortDirectConversations(list).map((item) => item.id), ["recente", "nova-sem-mensagem", "antiga"]);
  assert.equal(list[0].id, "antiga", "não muda o array de entrada");
  assert.equal(directActivityAt(conversation("x", "data ruim")), 0);
});

test("empate fica estável pelo id", () => {
  const at = "2026-11-12T09:00:00Z";
  assert.deepEqual(sortDirectConversations([conversation("b", at, at), conversation("a", at, at)]).map((item) => item.id), ["a", "b"]);
});

test("mensagem nova (recebida ou enviada) sobe a conversa na hora", () => {
  const list = [conversation("a", "2026-11-01T10:00:00Z", "2026-11-12T08:00:00Z"), conversation("b", "2026-11-01T10:00:00Z", "2026-11-11T08:00:00Z")];
  const bumped = bumpDirectConversation(list, "b", "2026-11-12T09:30:00Z");
  assert.equal(bumped[1].lastMessageAt, "2026-11-12T09:30:00Z");
  assert.deepEqual(sortDirectConversations(bumped).map((item) => item.id), ["b", "a"]);
});

test("evento atrasado, desconhecido ou com hora inválida não muda nada (mesmo array)", () => {
  const list = [conversation("a", "2026-11-01T10:00:00Z", "2026-11-12T08:00:00Z")];
  assert.equal(bumpDirectConversation(list, "a", "2026-11-12T07:00:00Z"), list);
  assert.equal(bumpDirectConversation(list, "a", "2026-11-12T08:00:00Z"), list);
  assert.equal(bumpDirectConversation(list, "zzz", "2026-11-12T09:00:00Z"), list);
  assert.equal(bumpDirectConversation(list, "a", "ontem"), list);
});

test("payload do evento direct_message é validado", () => {
  const valid = { conversationId: "c", messageId: "m", userId: "u", createdAt: "2026-11-12T09:00:00Z" };
  assert.deepEqual(parseDirectMessageEvent(valid), valid);
  assert.equal(parseDirectMessageEvent(null), null);
  assert.equal(parseDirectMessageEvent({ ...valid, createdAt: 5 }), null);
  assert.equal(parseDirectMessageEvent({ ...valid, createdAt: "nunca" }), null);
});

test("backend devolve lastMessageAt ordenado e avisa os dois lados da conversa", async () => {
  const [database, endpoints, models] = await Promise.all([
    readFile(new URL("backend/Data/Database.Direct.cs", root), "utf8"),
    readFile(new URL("backend/Endpoints/DirectEndpoints.cs", root), "utf8"),
    readFile(new URL("backend/Contracts/Models.cs", root), "utf8"),
  ]);
  assert.match(database, /ORDER BY COALESCE\(last_message\.created_at, c\.created_at\) DESC/);
  assert.match(models, /DateTimeOffset\? LastMessageAt = null\);/);
  assert.match(endpoints, /ListDirectParticipantIdsAsync\(conversationId, ct\), "direct_message"/);
});

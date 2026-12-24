import assert from "node:assert/strict";
import test from "node:test";
import { MESSAGE_PAGE_SIZE, mergeLatestPage, newestUnknownMessages, olderPagePath, prependOlderPage } from "../frontend/app/room-client/message-history.ts";

const message = (index, extra = {}) => ({ id: `m${index}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(), ...extra });
const range = (from, to) => Array.from({ length: to - from }, (_, index) => message(from + index));
const ids = (list) => list.map((item) => item.id);

test("conversa curta: a página do servidor é a verdade inteira (apagada some)", () => {
  assert.deepEqual(ids(mergeLatestPage(range(0, 5), [message(0), message(2)])), ["m0", "m2"]);
  assert.deepEqual(mergeLatestPage(range(0, 5), []), []);
});

test("página cheia mantém o histórico já carregado e atualiza o trecho recente", () => {
  const latest = range(50, 50 + MESSAGE_PAGE_SIZE).map((item) => item.id === "m60" ? { ...item, body: "editada" } : item);
  const merged = mergeLatestPage(range(0, 149), latest);
  assert.equal(merged.length, 150);
  assert.equal(merged[0].id, "m0");
  assert.equal(merged[60].body, "editada");
});

test("mensagem recente apagada some mesmo com histórico carregado", () => {
  const latest = range(49, 150).filter((item) => item.id !== "m100");
  assert.equal(latest.length, MESSAGE_PAGE_SIZE);
  assert.ok(!ids(mergeLatestPage(range(0, 150), latest)).includes("m100"));
});

test("página anterior entra por cima sem repetir", () => {
  assert.deepEqual(ids(prependOlderPage(range(2, 4), range(0, 3))), ["m0", "m1", "m2", "m3"]);
});

test("som só para o que chegou depois da última conhecida", () => {
  const known = new Set(ids(range(1, 5)));
  assert.deepEqual(ids(newestUnknownMessages(range(1, 7), known)), ["m5", "m6"]);
  assert.deepEqual(newestUnknownMessages([message(0), message(1), message(3)], known), [], "apagar traz uma antiga para a página: não é novidade");
});

test("cursor leva hora e id, codificados", () => {
  assert.equal(olderPagePath("/api/channels/c/messages", { id: "x", createdAt: "2026-01-01T00:00:00+00:00" }), "/api/channels/c/messages?before=2026-01-01T00%3A00%3A00%2B00%3A00&beforeId=x");
});

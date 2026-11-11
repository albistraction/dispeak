import assert from "node:assert/strict";
import test from "node:test";
import { friendRequestNotificationContent, incomingCallNotificationContent, mentionNotificationContent, readNotificationPermission, shouldShowSystemNotification } from "../frontend/app/workspace-client/system-notifications.ts";

const mention = (overrides = {}) => ({ id: "n1", senderUserId: "u2", senderDisplayName: "Marina", senderUsername: "marina", body: "@lucas bora?", sourceKind: "channel", sourceId: "c1", serverId: "s1", sourceName: "geral", createdAt: "2026-11-10T20:00:00Z", readAt: null, ...overrides });

test("só notifica com preferência ligada, permissão concedida e janela fora de uso", () => {
  const base = { enabled: true, permission: "granted", visible: true, focused: false };
  assert.equal(shouldShowSystemNotification(base), true);
  assert.equal(shouldShowSystemNotification({ ...base, visible: false, focused: true }), true);
  assert.equal(shouldShowSystemNotification({ ...base, focused: true }), false);
  assert.equal(shouldShowSystemNotification({ ...base, enabled: false }), false);
  assert.equal(shouldShowSystemNotification({ ...base, permission: "default" }), false);
  assert.equal(shouldShowSystemNotification({ ...base, permission: "denied" }), false);
  assert.equal(shouldShowSystemNotification({ ...base, permission: "unsupported" }), false);
});

test("menção em canal e mensagem direta, com e sem o texto", () => {
  assert.deepEqual(mentionNotificationContent(mention(), true), { title: "Marina em #geral", body: "@lucas bora?", tag: "dispeak-mention-n1" });
  assert.equal(mentionNotificationContent(mention(), false).body, "Mencionou você");
  assert.equal(mentionNotificationContent(mention({ sourceKind: "direct" }), false).title, "Marina");
  assert.equal(mentionNotificationContent(mention({ sourceKind: "direct" }), false).body, "Nova mensagem direta");
  const long = mentionNotificationContent(mention({ body: "a".repeat(300) }), true).body;
  assert.equal(long.length, 140);
  assert.ok(long.endsWith("…"));
});

test("pedido de amizade e ligação recebida", () => {
  assert.equal(friendRequestNotificationContent({ id: "r1", userId: "u3", displayName: "Caio", username: "caio", createdAt: "" }).body, "Caio (@caio) quer ser seu amigo.");
  assert.equal(incomingCallNotificationContent({ id: "k1", conversationId: "d1", callerId: "u3", callerDisplayName: "Caio", calleeId: "u1", calleeDisplayName: "Lucas", status: "ringing", createdAt: "" }).tag, "dispeak-call-k1");
});

test("sem a API Notification (node, WebView antigo), a permissão é 'unsupported'", () => {
  assert.equal(readNotificationPermission(), "unsupported");
});

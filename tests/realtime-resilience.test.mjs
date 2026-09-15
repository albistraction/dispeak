import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("queda do backend não inicia tempestade de peers nem mantém socket meio-aberto", async () => {
  const [room, workspace, backend] = await Promise.all([
    readFile(new URL("app/room-client.tsx", root), "utf8"),
    readFile(new URL("app/workspace-client.tsx", root), "utf8"),
    readFile(new URL("backend/WorkspaceRealtime.cs", root), "utf8"),
  ]);

  assert.match(room, /SIGNALING_RECONNECT_GRACE_MS = 60_000/);
  assert.match(room, /if \(!voicePeerInfoBySessionRef\.current\.has\(data\.senderSessionId\)\) return/);
  assert.match(room, /iceCandidateMatchesRemoteDescription\(data\.candidate, peer\.remoteDescription\)/);
  assert.match(room, /pending\.length < 128/);
  assert.match(room, /signalSocketRef\.current\?\.readyState !== WebSocket\.OPEN[\s\S]*?pendingRenegotiationRef\.current\.add\(targetSessionId\)[\s\S]*?return/);

  assert.match(workspace, /WORKSPACE_TICKET_TIMEOUT_MS = 8_000/);
  assert.match(workspace, /WORKSPACE_SOCKET_OPEN_TIMEOUT_MS = 10_000/);
  assert.match(workspace, /WORKSPACE_HEARTBEAT_MS = 15_000/);
  assert.match(workspace, /WORKSPACE_STALE_AFTER_MS = 45_000/);
  assert.match(workspace, /nextSocket\.close\(4000, "heartbeat timeout"\)/);
  assert.match(backend, /BuildMessage\("heartbeat_ack", null\)/);
});

test("polling do chat é single-flight e recua durante 502", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  assert.match(room, /MESSAGE_POLL_MAX_BACKOFF_MS = 30_000/);
  assert.match(room, /TYPING_POLL_MAX_BACKOFF_MS = 12_000/);
  assert.doesNotMatch(room, /window\.setInterval\(loadMessages/);
  assert.doesNotMatch(room, /window\.setInterval\(refreshTyping/);
  assert.match(room, /timer = window\.setTimeout\(\(\) => void loadMessages\(\), delay\)/);
  assert.match(room, /timer = window\.setTimeout\(\(\) => void refreshTyping\(\), delay\)/);
});

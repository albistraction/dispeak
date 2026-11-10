import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { rejectedRemoteTrack } from "../frontend/app/room-client/sfu-recovery.ts";

const root = new URL("../", import.meta.url);

// Regressão (diagnóstico de 2026-11-10, 20:53): a Cloudflare não tinha mais a track de quem transmitia; quem assistia
// recebia "respondeu sem identificar uma track remota" e depois só "Não foi possível concluir a operação.", repetindo a
// assinatura por 20 min no P2P sem nunca pedir a republicação.
test("track recusada pela Cloudflare (errorCode ou sem mid) é reconhecida", () => {
  assert.equal(rejectedRemoteTrack(2, [{ mid: "1" }, { mid: "2" }]), null);
  assert.deepEqual(rejectedRemoteTrack(2, [{ mid: "1" }, {}]), { index: 1, description: null });
  assert.deepEqual(rejectedRemoteTrack(1, [{ errorCode: "not_found", errorDescription: "Track not found" }]), { index: 0, description: "Track not found" });
  assert.deepEqual(rejectedRemoteTrack(1, [{ mid: "3", errorCode: "x" }]), { index: 0, description: "x" });
  assert.deepEqual(rejectedRemoteTrack(1, undefined), { index: 0, description: null });
});

test("a recusa vira pedido de republicação, a sessão vazia é descartada e o erro da Cloudflare chega ao diagnóstico", async () => {
  const sfu = await readFile(new URL("frontend/app/cloudflare-sfu.ts", root), "utf8");
  assert.match(sfu, /const rejected = rejectedRemoteTrack\(requested\.length, response\.tracks\);\s*if \(rejected\) throw new SfuProxyError\([^;]*"remote-track-unavailable"\);/);
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /if \(failure === "remote-track-unavailable"\) \{\s*requestSfuRepublish\(senderSessionId, streamId/, "quem assiste pede a republicação a quem transmite");
  assert.match(room, /!sfu\.activity\.watching && !sfu\.activity\.publishing[\s\S]{0,200}sfu\.close\(\);\s*sfuSessionRef\.current = null;/);
  const api = await readFile(new URL("frontend/app/api-client.ts", root), "utf8");
  assert.match(api, /body\.message \?\? body\.errorDescription \?\?/);
});

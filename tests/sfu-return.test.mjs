import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SFU_RETURN_BACKOFF, keepSfuOverMesh, sfuReturnDelayMs, videoReceiving } from "../frontend/app/room-client/sfu-return.ts";

const root = new URL("../", import.meta.url);
const middle = () => 0.5; // sem variação

test("volta ao SFU: 5 s, 10 s, 20 s, 40 s e depois a cada 60 s", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map((attempt) => sfuReturnDelayMs(attempt, middle)), [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]);
  assert.equal(SFU_RETURN_BACKOFF.capMs, 60_000);
  const jittered = sfuReturnDelayMs(0, () => 1);
  assert.ok(jittered > 5_000 && jittered <= 6_000, "variação de até 20 % para os espectadores não baterem juntos");
});

test("cópia P2P atrasada não toma o lugar de uma transmissão que já chega pelo SFU", () => {
  const live = [{ readyState: "live", muted: false }];
  const silent = [{ readyState: "live", muted: true }];
  assert.equal(videoReceiving(live), true);
  assert.equal(videoReceiving(silent), false, "muted = o navegador não está recebendo pacotes");
  assert.equal(videoReceiving([{ readyState: "ended", muted: false }]), false);
  assert.equal(keepSfuOverMesh({ subscribedOnSfu: true, waitingToReturn: false, sfuVideoReceiving: true }), true);
  assert.equal(keepSfuOverMesh({ subscribedOnSfu: true, waitingToReturn: false, sfuVideoReceiving: false }), false, "SFU sem imagem (ponte de quem transmite): o P2P assume");
  assert.equal(keepSfuOverMesh({ subscribedOnSfu: true, waitingToReturn: true, sfuVideoReceiving: true }), false);
  assert.equal(keepSfuOverMesh({ subscribedOnSfu: false, waitingToReturn: false, sfuVideoReceiving: true }), false);
});

// Regressão (2026-11-10): quem assistia caía no P2P e nunca mais voltava ao SFU, e quem transmitia nunca soltava
// a cópia P2P. Agora a volta é agendada, e o sucesso pede release_mesh_fallback.
test("quem cai no P2P tenta voltar ao SFU e, ao voltar, quem transmite solta a cópia P2P", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const types = await readFile(new URL("frontend/app/room-client/types.ts", root), "utf8");
  assert.match(types, /\{ type: "release_mesh_fallback"; streamId: string \}/);
  assert.match(room, /type: "request_mesh_fallback", streamId \} satisfies WireMessage\)\);\s*scheduleSfuReturn\(`\$\{senderSessionId\}:\$\{streamId\}`\);/, "todo pedido de P2P agenda a volta");
  assert.match(room, /void subscribeSfuBroadcast\([^)]*\{ returningFromMesh: true \}\)/);
  assert.match(room, /if \(!returning\) requestScreenMeshFallback\(senderSessionId, streamId\);/, "na volta, falhar não pede P2P de novo");
  assert.match(room, /if \(returning\) \{ scheduleSfuReturn\(broadcastId\); return; \}/);
  assert.match(room, /if \(returning\) scheduleSfuReturn\(broadcastId\);/);
  assert.match(room, /if \(sfuReturnRef\.current\.has\(broadcastId\)\) \{\s*cancelSfuReturn\(broadcastId\);[\s\S]{0,200}releaseMeshFallback\(senderSessionId, streamId\);/);
  assert.match(room, /if \(data\.type === "release_mesh_fallback"\) \{[\s\S]{0,900}screenSfuPublicationRef\.current && !screenMeshBridgeRef\.current\)[\s\S]{0,300}peer\.removeTrack\(screenSenders\.video\)/, "só solta com a publicação SFU de pé e sem ponte");
  assert.match(room, /keepSfuOverMesh\(\{ subscribedOnSfu: sfuRemoteTracksRef\.current\.has\(broadcastId\)/);
  assert.match(room, /clearSfuReturns\(\);\s*sfuAnnouncedRef\.current\.clear\(\);/, "sair da chamada cancela as voltas pendentes");
});

import assert from "node:assert/strict";
import test from "node:test";
import { buildSignalHeartbeat, mediaPresence, screenIsLive, screenLivenessAction } from "../frontend/app/room-client/media-presence.ts";

// Selo "Ao vivo" fantasma (2026-12-02): a verdade local de "transmitindo" é intenção + faixa viva, e o heartbeat leva
// os três booleanos para o backend corrigir qualquer transição perdida.

test("faixa já encerrada antes de a publicação terminar → parar", () => {
  assert.equal(screenLivenessAction({ sharing: true, videoTrack: "ended" }), "parar");
  assert.equal(screenLivenessAction({ sharing: true, videoTrack: null }), "parar", "intenção sem faixa nenhuma também é fantasma");
  assert.equal(screenLivenessAction({ sharing: true, videoTrack: "live" }), "manter");
  assert.equal(screenLivenessAction({ sharing: false, videoTrack: "ended" }), "manter", "já parada: nada a fazer");
});

test("transmitindo = intenção ligada E faixa viva", () => {
  assert.equal(screenIsLive({ sharing: true, videoTrack: "live" }), true);
  assert.equal(screenIsLive({ sharing: true, videoTrack: "ended" }), false);
  assert.equal(screenIsLive({ sharing: false, videoTrack: "live" }), false);
});

test("heartbeat sai com media correto (os três booleanos, sempre)", () => {
  assert.deepEqual(buildSignalHeartbeat(mediaPresence({ sharing: true, videoTrack: "live", syncSession: null })), { type: "heartbeat", media: { screenSharing: true, syncSession: false, syncSessionConductor: false } });
  assert.deepEqual(buildSignalHeartbeat(mediaPresence({ sharing: true, videoTrack: "ended", syncSession: { conductor: true } })), { type: "heartbeat", media: { screenSharing: false, syncSession: true, syncSessionConductor: true } });
  assert.deepEqual(buildSignalHeartbeat(mediaPresence({ sharing: false, videoTrack: null, syncSession: { conductor: false } })), { type: "heartbeat", media: { screenSharing: false, syncSession: true, syncSessionConductor: false } });
  // condutor sem sessão é incoerente: nunca sai como true
  assert.deepEqual(buildSignalHeartbeat({ screenSharing: false, syncSession: false, syncSessionConductor: true }).media, { screenSharing: false, syncSession: false, syncSessionConductor: false });
  const keys = Object.keys(buildSignalHeartbeat({ screenSharing: false, syncSession: false, syncSessionConductor: false }).media).sort();
  assert.deepEqual(keys, ["screenSharing", "syncSession", "syncSessionConductor"], "o backend ignora media sem os três");
});

test("room-client manda o heartbeat pelo builder e liga o `ended` antes do await da publicação", async () => {
  const { readFile } = await import("node:fs/promises");
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  assert.match(room, /socket\.send\(JSON\.stringify\(buildSignalHeartbeat\(localMediaPresence\(\)\)\)\)/);
  assert.doesNotMatch(room, /JSON\.stringify\(\{ type: "heartbeat" \}\)/);
  for (const marker of ["async function shareScreen()", "async function publishCapturedScreenStream("]) {
    const start = room.indexOf(marker);
    const block = room.slice(start, room.indexOf("await publishScreenTransport(stream)", start));
    assert.match(block, /watchScreenTrackEnd\(stream\)/, `${marker}: ended ligado antes do await`);
  }
  const stop = room.slice(room.indexOf("async function stopCurrentScreen("), room.indexOf("stopCurrentScreenRef.current = stopCurrentScreen"));
  assert.ok(stop.indexOf("sendMediaPresence()") < stop.indexOf("await "), "presença sem tela sai antes dos awaits da parada");
});

// A sessão sincronizada seguia a pessoa ao trocar de sala (2026-12-24): o RoomClient continua montado, então a saída da
// chamada precisa encerrá-la antes de a próxima malha abrir (dataChannel.onopen reanuncia a sessão de quem conduz).
test("sair da chamada encerra a sessão sincronizada e não a leva para a próxima", async () => {
  const { readFile } = await import("node:fs/promises");
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  const end = room.indexOf("  }, [activeVoiceChannelId]);", room.indexOf("const checkStuckVoice"));
  const cleanup = room.slice(room.lastIndexOf("    return () => {", end), end);
  assert.match(cleanup, /connection\.dispose\(\)/, "recorte errado: não é a limpeza da conexão de voz");
  const stop = cleanup.indexOf("stopSyncSession(false);");
  assert.ok(stop > cleanup.indexOf('localSessionIdRef.current = "";'), "só depois de soltar a sessão de voz: não pode anunciar nada na sinalização");
  assert.ok(stop < cleanup.indexOf("closeVoiceMesh();"), "antes de a malha fechar e a fila de intenções ser descartada");
  assert.match(cleanup, /closeSyncModal\(\);/);
  assert.match(cleanup, /setVote\(null\);/);
});

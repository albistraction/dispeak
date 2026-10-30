import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Como no Discord, entrar na sala de voz não baixa a transmissão de ninguém: a tela anunciada
// pelo SFU só é assinada quando a pessoa clica em Assistir, "Parar de assistir" fecha a
// assinatura no próprio SFU e sair da visão da chamada para de tocar o áudio (2026-10-30).
const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("tela anunciada pelo SFU só é assinada por quem pediu para assistir", async () => {
  const room = await read("app/room-client.tsx");
  assert.match(room, /if \(data\.kind === "screen"\) \{\s*announcedScreensRef\.current\.set\(key,[\s\S]*?if \(!keepsWatching && !liveWatchWaitsFor\(senderUserId\)\) return;\s*\}\s*void subscribeSfuBroadcast\(/);
  assert.match(room, /if \(!fulfillPendingLiveWatch\(\) && kind === "screen"\) subscribeAnnouncedScreen\(userId\);/, "Assistir assina a tela anunciada");
  assert.match(room, /const announced = announcedScreensRef\.current\.get\(focusId\);\s*if \(announced\) requestLiveWatch\(announced\.userId, "screen"\);/, "clicar na capa da grade pede para assistir");
  assert.match(room, /for \(const item of unwatchedScreens\) callSources\.push\(\{[^}]*stream: null/, "a grade mostra a capa sem baixar nada");
});

test("parar de assistir fecha a assinatura no SFU e sair da chamada para o áudio", async () => {
  const room = await read("app/room-client.tsx");
  const sfu = await read("app/cloudflare-sfu.ts");
  const workspace = await read("app/workspace-client.tsx");
  assert.match(room, /function stopWatchingBroadcast\(broadcastId: string\) \{\s*if \(selectedViewRef\.current === broadcastId\) selectFallbackSource\(\);[\s\S]*?sfuSessionRef\.current\?\.unsubscribe\(tracks\)/);
  assert.match(room, /Parar de assistir<\/Button>/);
  assert.match(room, /function closeBroadcastPanel\(\) \{ cancelLiveWatch\(\); setCallGrid\(false\); selectFallbackSource\(\); stopWatchingAllScreens\(\); \}/);
  assert.match(room, /if \(!remoteBroadcastsRef\.current\.some\(\(item\) => item\.id === broadcastId && item\.stream\.getTracks\(\)\.includes\(track\)\)\) return;/, "soltar a faixa de propósito não encerra a transmissão");
  assert.match(sfu, /unsubscribe\(tracks: SfuTrackDescriptor\[\]\)[\s\S]*?location: "remote", mid, trackName: descriptor\.trackName, sessionId: descriptor\.sessionId[\s\S]*?force: true/);
  assert.match(workspace, /const viewingServerVoiceChannel = workspaceMode === "servers" && channel\?\.kind === "voice";\s*useEffect\(\(\) => \{\s*if \(!viewingServerVoiceChannel\) roomRef\.current\?\.closeCallView\(\);/);
});

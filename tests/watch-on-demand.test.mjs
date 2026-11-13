import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Entrar na sala de voz não baixa a transmissão de ninguém: a tela anunciada
// pelo SFU só é assinada quando a pessoa clica em Assistir, "Parar de assistir" fecha a
// assinatura no próprio SFU e sair da visão da chamada para de tocar o áudio (2026-10-30).
const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("tela anunciada pelo SFU só é assinada por quem pediu para assistir", async () => {
  const room = await read("frontend/app/room-client.tsx");
  // anúncios num mapa único (screen-announcements.ts): a tela entra nele antes e só assina quem já assistia ou pediu
  assert.match(room, /const replaced = announcementsRef\.current\.announce\(\{ id: key,[\s\S]*?if \(data\.kind === "screen"\) \{\s*\/\/ Assina sozinho[\s\S]*?if \(!keepsWatching && !liveWatchWaitsFor\(senderUserId\)\) return;\s*\}\s*void subscribeSfuBroadcast\(/);
  assert.match(room, /if \(!fulfillPendingLiveWatch\(\) && kind === "screen" && !endLiveWatchIfScreenGone\(userId\)\) \{\s*requestMissingScreenAnnouncement\(userId\);\s*subscribeAnnouncedScreen\(userId\);/, "Assistir assina a tela anunciada (pedindo o anúncio se ele se perdeu, ou falha na hora se ela acabou)");
  assert.match(room, /const announced = announcementsRef\.current\.get\(focusId\);\s*if \(isWatchableScreen\(announced\)\) requestLiveWatch\(announced\.userId, "screen"\);/, "clicar na capa da grade pede para assistir");
  // o Foco sem nada fixado pode escolher uma tela não assistida, mas só como capa: nada é assinado até clicar
  assert.match(room, /if \(tile\.kind === "stream" && !tile\.source\.stream\) \{ setCallGrid\(true\); setPinnedTileId\(tile\.id\); return; \}/);
  assert.match(room, /for \(const item of unwatchedScreens\) callSources\.push\(\{[^}]*stream: null/, "a grade mostra a capa sem baixar nada");
});

test("parar de assistir fecha a assinatura no SFU e sair da chamada para o áudio", async () => {
  const room = await read("frontend/app/room-client.tsx");
  const sfu = await read("frontend/app/cloudflare-sfu.ts");
  const workspace = await read("frontend/app/workspace-client.tsx");
  assert.match(room, /function stopWatchingBroadcast\(broadcastId: string\) \{\s*if \(selectedViewRef\.current === broadcastId\) selectFallbackSource\(\);[\s\S]*?sfuSessionRef\.current\?\.unsubscribe\(tracks\)/);
  // (2026-11-09) "Parar de assistir" mora no controlador único da transmissão (MediaController): no player
  // ampliado, no quadradinho da grade e na janela separada — não mais na barra da chamada nem num menu "⋯" à parte.
  assert.match(room, /onStopWatching=\{playerActions\.stopWatching \? \(\) => stopWatchingBroadcast\(selectedBroadcastId\) : undefined\}/);
  assert.doesNotMatch(room, /call-stop-watching/, "a barra da chamada não repete o controle da transmissão");
  assert.doesNotMatch(room, /Parar de assistir<\/Button>/, "sem botão de texto no cabeçalho");
  const grid = await read("frontend/app/room-client/call-grid.tsx");
  const controller = await read("frontend/app/room-client/media-controller.tsx");
  assert.match(grid, /<MediaController variant="compact" [^>]*onStopWatching=\{stoppable \? \(\) => onStopWatching\?\.\(tile\.focusId\) : undefined\}/);
  assert.doesNotMatch(grid, /call-tile-options|StreamOptionsMenu/, "um controlador só por transmissão");
  assert.match(controller, /onClick=\{onStopWatching\} aria-label=\{`Parar de assistir \$\{label\}`\} title="Parar de assistir"><RiEyeOffFill/);
  assert.match(room, /function closeBroadcastPanel\(\) \{ cancelLiveWatch\(\); setCallGrid\(false\); selectFallbackSource\(\); stopWatchingAllScreens\(\); \}/);
  assert.match(room, /if \(!remoteBroadcastsRef\.current\.some\(\(item\) => item\.id === broadcastId && item\.stream\.getTracks\(\)\.includes\(track\)\)\) return;/, "soltar a faixa de propósito não encerra a transmissão");
  assert.match(sfu, /unsubscribe\(tracks: SfuTrackDescriptor\[\]\)[\s\S]*?location: "remote", mid, trackName: descriptor\.trackName, sessionId: descriptor\.sessionId[\s\S]*?force: true/);
  // (2026-11-09) fora da sala de voz a fonte assistida vai para o miniplayer (visível, com mudo e fechar); sem nada, fecha
  assert.match(workspace, /const viewingServerVoiceChannel = workspaceMode === "servers" && channel\?\.kind === "voice";\s*useEffect\(\(\) => \{\s*if \(viewingServerVoiceChannel\) roomRef\.current\?\.restoreCallView\(\);\s*else roomRef\.current\?\.minimizeCallView\(\);/);
  assert.match(room, /function closeMiniplayer\(\) \{ closeBroadcastPanel\(\);/, "fechar o miniplayer para de assistir; a chamada continua");
});

// Depois de um soluço de rede a recuperação do SFU esgotava as tentativas, travava o SFU até recarregar a
// página e apagava a tela da grade — não havia como voltar a assistir sem F5 (2026-10-30).
test("recuperação esgotada do SFU não exige recarregar a página para voltar a assistir", async () => {
  const room = await read("frontend/app/room-client.tsx");
  const exhausted = room.slice(room.indexOf("onExhausted: () => {"), room.indexOf("function sameSfuTracks("));
  assert.doesNotMatch(exhausted, /sfuUnavailableRef\.current = true/);
  assert.match(exhausted, /if \(isWatchableScreen\(announcementsRef\.current\.get\(broadcastId\)\)\) stopWatchingBroadcast\(broadcastId\);/, "a capa Assistir transmissão continua na grade");
});

// Como numa live: o buffer padrão do WebRTC é de videochamada e cada variação da rede virava congelamento.
test("quem assiste pelo SFU segura 1 s de buffer no vídeo e no áudio da tela", async () => {
  const sfu = await read("frontend/app/cloudflare-sfu.ts");
  assert.match(sfu, /export const SFU_SCREEN_JITTER_BUFFER_MS = 1_000;/);
  assert.match(sfu, /stream\.addTrack\(track\);[\s\S]{0,400}options\.jitterBufferMs === undefined \? SFU_SCREEN_JITTER_BUFFER_MS : options\.jitterBufferMs;[\s\S]{0,200}receiver\.jitterBufferTarget = jitterBufferMs;/);
  // A webcam pelo SFU (ADR 0003) é conversa, não live: sem o buffer de 1 s.
  const room = await read("frontend/app/room-client.tsx");
  assert.match(room, /jitterBufferMs: kind === "camera" \? null : undefined/);
});

// Firefox: fechar a sessão SFU morta encerra as faixas recebidas ("ended") e tirava a transmissão da grade antes da
// reassinatura; a sessão nova ficava "conectando" sem assinatura e a tela nunca voltava (log de 2026-11-13).
test("recuperação do SFU reassina o que era assistido mesmo se a faixa encerrada tirou a transmissão da grade", async () => {
  const room = await read("frontend/app/room-client.tsx");
  assert.match(room, /const broadcastsToResubscribe = \[\.\.\.sfuRemoteTracksRef\.current\.entries\(\)\]\.map\(\(\[broadcastId, tracks\]\) => \{\s*const watched = remoteBroadcastsRef\.current\.find/, "guarda quem era assistido antes de fechar a sessão morta");
  assert.match(room, /const existing = inGrid \?\? \(peerInfo \? watched : null\);\s*if \(!existing \|\| stoppedBroadcastsRef\.current\.has\(broadcastId\)\) continue;/, "reassina pelo que foi guardado, se a pessoa ainda está na chamada e ninguém parou de assistir");
});

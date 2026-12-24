import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { POPOUT_NAME_PREFIX, popoutDocumentTitle, popoutEligible, popoutFeatures, popoutPictureInPictureTarget, popoutWindowName, popoutsToClose, miniplayerSourceFor, nextPopoutSlot, screensToStopWatching } from "../frontend/app/room-client/stream-popout.ts";
import { audibleScreenIdsFor, controllerActions, controllerPinned, controllerVisible } from "../frontend/app/room-client/media-controller-state.ts";

const root = new URL("../", import.meta.url);

test("outra janela: nome estável por fonte, só com caracteres que o desktop aceita", () => {
  assert.equal(POPOUT_NAME_PREFIX, "dispeak-popout-");
  assert.equal(popoutWindowName("sess:stream{1}"), "dispeak-popout-sess-stream-1-");
  assert.equal(popoutWindowName("sess:stream{1}"), popoutWindowName("sess:stream{1}"));
  assert.match(popoutWindowName("a b/c?d"), /^dispeak-popout-[A-Za-z0-9_-]+$/);
});

test("outra janela: o prefixo do nome é o mesmo que o Dispeak Desktop confere", async () => {
  const policy = await readFile(new URL("desktop/Concord.Desktop/WebViewHost/PopoutWindowPolicy.cs", root), "utf8");
  assert.match(policy, new RegExp(`NamePrefix = "${POPOUT_NAME_PREFIX}"`));
});

test("outra janela: só tela ou webcam com MediaStream", () => {
  assert.equal(popoutEligible({ kind: "screen", hasStream: true }), true);
  assert.equal(popoutEligible({ kind: "camera", hasStream: true }), true);
  assert.equal(popoutEligible({ kind: "screen", hasStream: false }), false, "tela ainda não assistida é só a capa");
  assert.equal(popoutEligible({ kind: "sync", hasStream: true }), false);
  assert.equal(popoutEligible(null), false);
});

test("outra janela: 16:9, 60% da área útil e centralizada no monitor da janela principal", () => {
  assert.equal(popoutFeatures({ availWidth: 1920, availHeight: 1040, availLeft: 0, availTop: 0 }), "popup=yes,width=1152,height=648,left=384,top=196");
  assert.equal(popoutFeatures({ availWidth: 2560, availHeight: 1400, availLeft: -2560, availTop: 0 }), "popup=yes,width=1280,height=720,left=-1920,top=340", "segundo monitor à esquerda");
  assert.match(popoutFeatures({ availWidth: 0, availHeight: 0 }), /^popup=yes,width=\d+,height=\d+,left=-?\d+,top=-?\d+$/);
});

test("duas transmissões em outras janelas: a segunda abre deslocada, nunca em cima da primeira", () => {
  const screen = { availWidth: 1920, availHeight: 1040, availLeft: 0, availTop: 0 };
  assert.equal(popoutFeatures(screen, 1), "popup=yes,width=1152,height=648,left=432,top=244");
  const places = Array.from({ length: 12 }, (_, slot) => popoutFeatures(screen, slot).match(/\d+/g).map(Number));
  for (const [width, height, left, top] of places) assert.ok(left + width <= 1920 && top + height <= 1040, "sempre inteira no monitor");
  assert.equal(nextPopoutSlot([]), 0);
  assert.equal(nextPopoutSlot([0, 1]), 2);
  assert.equal(nextPopoutSlot([1]), 0, "fechar a primeira libera o lugar dela");
});

test("outra janela: título em pt-BR e fechamento quando a fonte acaba ou a pessoa sai da chamada", () => {
  assert.equal(popoutDocumentTitle("Ana — tela"), "Ana — tela — Dispeak");
  assert.equal(popoutDocumentTitle("  "), "Transmissão — Dispeak");
  assert.deepEqual(popoutsToClose(["a", "b"], new Set(["a"]), true), ["b"]);
  assert.deepEqual(popoutsToClose(["a", "b"], new Set(["a", "b"]), false), ["a", "b"]);
  assert.deepEqual(popoutsToClose([], new Set(), false), []);
});

// Regressão (2026-11-10): fechar o palco/o miniplayer (ou o miniplayer fechar sozinho porque a fonte dele acabou)
// chamava stopWatchingAllScreens, que soltava também a tela aberta em outra janela — a pessoa assistindo B no
// segundo monitor perdia B porque A terminou. E sair da sala de voz com a fonte ampliada já em outra janela abria
// um miniplayer com a mesma fonte (segundo player).
test("outra janela: fechar o palco ou o miniplayer não derruba a tela aberta em outra janela", async () => {
  assert.deepEqual(screensToStopWatching(["a", "b", "c"], new Set(["b"])), ["a", "c"]);
  assert.deepEqual(screensToStopWatching(["a"], new Set()), ["a"]);
  const base = { selected: "", syncAvailable: false, liveSourceIds: new Set(["a", "b"]), gridOpen: false, remoteScreenIds: ["a", "b"], poppedOutIds: new Set() };
  assert.equal(miniplayerSourceFor({ ...base, selected: "a" }), "a");
  assert.equal(miniplayerSourceFor({ ...base, selected: "a", poppedOutIds: new Set(["a"]) }), "", "já está em outra janela: sem segundo player");
  assert.equal(miniplayerSourceFor({ ...base, gridOpen: true, poppedOutIds: new Set(["a"]) }), "b", "na grade, a primeira tela que não está em outra janela");
  assert.equal(miniplayerSourceFor({ ...base, gridOpen: true, poppedOutIds: new Set(["a", "b"]) }), "");
  assert.equal(miniplayerSourceFor({ ...base, selected: "sync", syncAvailable: true }), "sync");
  assert.equal(miniplayerSourceFor({ ...base, selected: "sync" }), "");
  assert.equal(miniplayerSourceFor(base), "");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const stopAll = room.slice(room.indexOf("function stopWatchingAllScreens()"), room.indexOf("function fulfillPendingLiveWatch()"));
  assert.match(stopAll, /screensToStopWatching\(watched, openPopoutIds\(\)\)/, "o palco/miniplayer não solta a assinatura das janelas separadas");
  assert.match(room, /function minimizeCallView\(\) \{[\s\S]*?miniplayerSourceFor\(\{[^\n]*poppedOutIds: openPopoutIds\(\) \}\);/);
  assert.match(room, /const miniplayerSource = [^\n]*source\.stream && !poppedOutIds\.has\(source\.id\)\)/, "abrir em outra janela pelo miniplayer leva a fonte para lá, sem ficar nos dois");
});

test("controlador de mídia: some sozinho só quando nada o prende", () => {
  const free = { focusVisibleInside: false, popoverOpen: false, pointerOnControls: false, externalPin: false };
  assert.equal(controllerPinned(free), false);
  for (const key of Object.keys(free)) assert.equal(controllerPinned({ ...free, [key]: true }), true, key);
  assert.equal(controllerVisible({ autoHide: false, active: false, pinned: false }), true, "condutor sem auto-hide");
  assert.equal(controllerVisible({ autoHide: true, active: false, pinned: false }), false);
  assert.equal(controllerVisible({ autoHide: true, active: true, pinned: false }), true);
  assert.equal(controllerVisible({ autoHide: true, active: false, pinned: true }), true, "popover de volume aberto não some");
});

test("controlador de mídia: cada fonte ganha só os botões que fazem sentido", () => {
  const env = { variant: "player", popoutSupported: true, pictureInPictureSupported: true };
  assert.deepEqual(controllerActions({ kind: "screen", local: false, hasStream: true, stoppable: true }, env), { volume: true, popOut: true, stopWatching: true, pictureInPicture: true });
  assert.deepEqual(controllerActions({ kind: "camera", local: false, hasStream: true }, env), { volume: false, popOut: true, stopWatching: false, pictureInPicture: true }, "a webcam é muda: a voz vem pela malha");
  assert.deepEqual(controllerActions({ kind: "screen", local: true, hasStream: true, stoppable: true }, env), { volume: false, popOut: true, stopWatching: false, pictureInPicture: true }, "a própria tela não toca nem se deixa de assistir");
  assert.deepEqual(controllerActions({ kind: "sync", local: false, hasStream: false }, env), { volume: true, popOut: false, stopWatching: false, pictureInPicture: true });
  assert.deepEqual(controllerActions({ kind: "sync", local: false, hasStream: false, youtube: true, conductor: true }, env), { volume: false, popOut: false, stopWatching: false, pictureInPicture: false }, "quem conduz usa a barra do próprio YouTube");
  // Regressão (2026-11-10): quem não conduz o YouTube (controls: 0) ficava sem nenhum controle de volume.
  assert.deepEqual(controllerActions({ kind: "sync", local: false, hasStream: false, youtube: true, conductor: false }, env), { volume: true, popOut: false, stopWatching: false, pictureInPicture: false }, "quem assiste o YouTube controla o próprio volume");
  assert.equal(controllerActions({ kind: "screen", local: false, hasStream: true }, { ...env, variant: "popout" }).popOut, false, "dentro da janela separada não se abre outra");
  assert.equal(controllerActions({ kind: "screen", local: false, hasStream: true }, { ...env, variant: "tile" }).pictureInPicture, false);
  assert.equal(controllerActions({ kind: "screen", local: false, hasStream: true }, { ...env, popoutSupported: false }).popOut, false);
});

// ARQ-01: a janela separada e o miniplayer só reaproveitam o MediaStream que já chegou — nenhum caminho novo de mídia.
test("outra janela e miniplayer não abrem caminho novo de rede nem de mídia", async () => {
  const [popoutWindow, miniplayer, controller, room] = await Promise.all(["frontend/app/room-client/stream-popout-window.tsx", "frontend/app/room-client/miniplayer.tsx", "frontend/app/room-client/media-controller.tsx", "frontend/app/room-client.tsx"].map((file) => readFile(new URL(file, root), "utf8")));
  for (const source of [popoutWindow, miniplayer, controller]) assert.doesNotMatch(source, /RTCPeerConnection|fetch\(|api\(|getUserMedia|getDisplayMedia|captureStream/);
  assert.match(room, /window\.open\("", popoutWindowName\(sourceId\), popoutFeatures\(/, "about:blank do mesmo documento, aberto no clique");
  assert.match(room, /<CallStreamVideo stream=\{source\.stream\} fit="contain"/, "a janela recebe o mesmo MediaStream por srcObject");
  assert.match(popoutWindow, /createPortal\(children, container\)/);
  assert.match(miniplayer, /createPortal\(<section className=\{`miniplayer /, "o miniplayer escapa do RoomClient escondido (display:none) fora da sala de voz");
  // o áudio da tela toca num <audio> da página principal, nunca no <video> da janela/miniplayer (que são mudos)
  const grid = await readFile(new URL("frontend/app/room-client/call-grid.tsx", root), "utf8");
  assert.match(grid, /ref=\{videoRef\} autoPlay playsInline muted>/);
});

// Regressão (2026-11-10): a tela fixada no Foco (quadradinho em destaque, sem player) aparecia sem som.
test("áudio: a tela fixada no Foco toca, além da ampliada, da grade, de outra janela e do miniplayer", () => {
  const base = { screenIds: ["a", "b", "c"], poppedOutIds: new Set(), minimized: false, miniplayerSourceId: "", stageActive: true, selectedId: "", pinnedId: "", gridActive: false };
  assert.deepEqual(audibleScreenIdsFor({ ...base, pinnedId: "b" }), ["b"]);
  assert.deepEqual(audibleScreenIdsFor({ ...base, selectedId: "a" }), ["a"]);
  assert.deepEqual(audibleScreenIdsFor({ ...base, gridActive: true }), ["a", "b", "c"]);
  assert.deepEqual(audibleScreenIdsFor({ ...base, stageActive: false, pinnedId: "b", poppedOutIds: new Set(["c"]) }), ["c"]);
  assert.deepEqual(audibleScreenIdsFor({ ...base, minimized: true, miniplayerSourceId: "a", pinnedId: "b" }), ["a"]);
});

// Regressão (2026-11-11): a tela no Picture-in-Picture ficava muda ao sair do palco — o <audio> dela era solto e o PiP,
// que força o vídeo mudo, não tinha mais de onde tirar o som; desmutar ali não fazia nada.
test("áudio: a tela no Picture-in-Picture continua tocando com o palco fechado ou minimizado", () => {
  const base = { screenIds: ["a", "b", "c"], poppedOutIds: new Set(), minimized: false, miniplayerSourceId: "", stageActive: true, selectedId: "", pinnedId: "", gridActive: false, pictureInPictureId: "" };
  assert.deepEqual(audibleScreenIdsFor({ ...base, stageActive: false, pictureInPictureId: "b" }), ["b"]);
  assert.deepEqual(audibleScreenIdsFor({ ...base, minimized: true, miniplayerSourceId: "a", pictureInPictureId: "c" }), ["a", "c"]);
  assert.deepEqual(audibleScreenIdsFor({ ...base, selectedId: "a", pictureInPictureId: "a" }), ["a"]);
  assert.deepEqual(audibleScreenIdsFor({ ...base, stageActive: false, pictureInPictureId: "" }), []);
  // sala de texto (minimizado): a tela que estava ampliada segue tocando, mesmo se a fonte gravada do miniplayer for outra
  assert.deepEqual(audibleScreenIdsFor({ ...base, minimized: true, stageActive: false, selectedId: "b", miniplayerSourceId: "outra" }), ["b"]);
});

// Regressão (2026-11-10): com o autoplay bloqueado, o "Ativar áudio" só existia no cabeçalho do palco (que some sozinho);
// a transmissão ficava muda e o único jeito era desmutar o <video> pelo Picture-in-Picture.
test("áudio bloqueado: o controlador de cada fonte mostra Ativar áudio, ligado ao mesmo playRemoteAudio", async () => {
  const { readFile } = await import("node:fs/promises");
  const [room, controller] = await Promise.all([
    readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8"),
    readFile(new URL("../frontend/app/room-client/media-controller.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(controller, /onUnblock\?: \(\(\) => void\) \| null/);
  assert.match(controller, /const unblockAudio = onUnblockAudio \?\? volume\?\.onUnblock \?\? null;/);
  assert.match(controller, /onClick=\{unblockAudio\}>.*Ativar áudio<\/Button>/s);
  assert.match(room, /onToggleMute: \(\) => toggleStreamMute\(source\), onUnblock: audioPlaybackBlocked \? \(\) => void playRemoteAudio\(\) : null/);
});

// 2026-11-10 (pedido do dono): na transmissão de tela não existe mais a barra do controlador; o áudio é a pílula
// StreamAudioControl (alto-falante + slider, botão direito abre o menu de áudio), como no Fluxer.
test("tela compartilhada: sem barra do controlador, áudio na pílula com menu de contexto", async () => {
  const { readFile } = await import("node:fs/promises");
  const [room, grid, mini, pill] = await Promise.all(["room-client.tsx", "room-client/call-grid.tsx", "room-client/miniplayer.tsx", "room-client/stream-audio-control.tsx"].map((file) => readFile(new URL(`../frontend/app/${file}`, import.meta.url), "utf8")));
  assert.match(room, /bar=\{viewingSyncSession \? syncSession\?\.kind !== "youtube" : playerSourceKind !== "screen"\}/, "palco: tela sem barra");
  assert.match(room, /variant="popout"[^\n]*bar=\{source\.kind !== "screen"\}/, "janela separada: tela sem barra");
  assert.match(room, /selectedRemoteBroadcast\?\.kind === "screen" && !selectedPoppedOut && \(isConnectedToVoice && !playerFullscreen && streamButtonsHost\s+\? createPortal\(<StreamAudioControl [^\n]*contextMenu alwaysVisible inline \/>, streamButtonsHost\)\s+: <StreamAudioControl [^\n]*contextMenu/);
  assert.doesNotMatch(grid, /<MediaController variant="compact"[^\n]*volume=/, "quadradinho: o volume saiu da barra compacta");
  assert.match(grid, /<StreamAudioControl volume=\{controller\.volume\}[^\n]*contextMenu/);
  assert.match(mini, /volume=\{stream \? null : volume\}/);
  // menu acessível: item marcável e slider rotulado, aberto também pelo teclado
  assert.match(pill, /role="menuitemcheckbox" aria-checked=\{muted\}/);
  assert.match(pill, /event\.key === "ContextMenu" \|\| \(event\.key === "F10" && event\.shiftKey\)/);
  assert.match(pill, /surface\.addEventListener\("contextmenu", onContext\)/);
  // mudo e bloqueio ficam sempre à vista (antes o aviso sumia com a barra)
  assert.match(pill, /const visible = alwaysVisible \|\| active \|\| hover \|\| focusInside \|\| muted \|\| blocked/);
  // o menu nunca é um popover `fixed` dentro do destaque do Foco: vai por portal para o <body>
  assert.match(pill, /createPortal\(<div ref=\{menuRef\}/);
});

// Regressão (2026-11-10, "tenho que ir para o PiP para desmutar"): desmutar pelo PiP do navegador tocava o <video> em
// paralelo ao <audio>; agora o <video> volta a mudo e o pedido vira "ativar o áudio da transmissão".
// 2026-11-11: no Dispeak Desktop o <audio> separado da tela ampliada não tocava (mudo e volume sem efeito; só o PiP,
// pelo <video>, tinha som). A tela do player agora toca pelo <video> do player, com o volume e o mudo da transmissão;
// o <audio> separado é só das telas fora do player. Sempre um caminho só por tela.
test("tela do player toca pelo <video> dele com o volume da transmissão; o <audio> separado dela sai", async () => {
  const { readFile } = await import("node:fs/promises");
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  assert.match(room, /if \(screenSoundOnPlayer\(item\)\) \{ detachScreenAudio\(item\.id\); applyPlayerSound\(item\); return; \}/);
  assert.match(room, /function applyPlayerSound\([^)]*\) \{[\s\S]{0,300}?player\.volume = volume;\s*const mute = volume === 0;\s*if \(player\.muted !== mute\) player\.muted = mute;/);
  // o botão de som do PiP vira mudo/desmudo da transmissão; o que o app mesmo muda já bate e não faz nada
  assert.match(room, /if \(player\.muted === \(volume === 0\)\) return;[\s\S]{0,200}?toggleStreamMute\(item\);/);
  // palco fechado: a tela deixa de ser ouvida e o <video> volta a mudo
  assert.match(room, /!\(selected && screenSoundOnPlayer\(selected\)\)\) player\.muted = true;/);
  assert.match(room, /streamPlayer\?\.addEventListener\("volumechange", onStreamVolume\)/);
  // AbortError da troca de srcObject (SFU↔P2P, republicação) não acende "Ativar áudio"
  assert.match(room, /function playScreenAudio\(audio: HTMLAudioElement\) \{[\s\S]{0,400}?playbackBlockedBy\(error\)/);
  // o mudo vale para a sessão; o armazenamento guarda o volume de antes
  assert.match(room, /serializeStreamVolumes\(volumes, rememberedStreamVolumesRef\.current\)/);
});

// Regressão (2026-12-20): no app desktop de algumas máquinas a janela separada não abria e a pessoa via
// "Permita pop-ups", que não existe no app. Agora o app registra o motivo e a página cai no Picture-in-Picture.
test("plano B do popout acha o vídeo que toca a mesma transmissão", () => {
  const stream = {}, other = {};
  const pip = () => undefined;
  const loading = { srcObject: stream, readyState: 0, requestPictureInPicture: pip };
  const wrong = { srcObject: other, readyState: 4, requestPictureInPicture: pip };
  const ready = { srcObject: stream, readyState: 4, requestPictureInPicture: pip };
  assert.equal(popoutPictureInPictureTarget([wrong, loading, ready], stream), ready);
  assert.equal(popoutPictureInPictureTarget([wrong, loading], stream), null);
  assert.equal(popoutPictureInPictureTarget([{ srcObject: stream, readyState: 4 }], stream), null);
  assert.equal(popoutPictureInPictureTarget([ready], null), null);
});

test("popout que falha no app desktop não manda liberar pop-up e cai no Picture-in-Picture", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /if \(!win\) \{ popoutFallback\(sourceId\); return; \}/);
  const fallback = room.slice(room.indexOf("function popoutFallback("), room.indexOf("// Janelas separadas abertas agora"));
  assert.match(fallback, /if \(!isConcordDesktop\(\)\) \{ setNotice\(\{[^}]*Permita pop-ups/);
  assert.match(fallback, /player\.requestPictureInPicture\(\)\.catch\(failed\)/);
  assert.doesNotMatch(fallback.slice(fallback.indexOf("console.warn")), /Permita pop-ups/);
  const host = await readFile(new URL("desktop/Concord.Desktop/WebViewHost/WebViewHostService.cs", root), "utf8");
  assert.match(host, /PopoutTrace\.Write\(\$"falhou ao criar a janela/);
  assert.match(host, /PopoutTrace\.Write\(\$"recusada:/);
  assert.doesNotMatch(host, /e\.OriginalSourceFrameInfo\?\.Source \?\?/);
});

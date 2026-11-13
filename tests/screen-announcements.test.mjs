import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MediaAnnouncements, announcementId, isWatchableScreen, requiresEncryption, safeSfuTracks, snapshotReplayOrder, streamRequestAnswer, wireFromSfuMediaState, wireFromSnapshotMedia } from "../frontend/app/room-client/screen-announcements.ts";
import { LIVE_WATCH_IDLE, liveWatchDescription, liveWatchEnded, liveWatchTitle, screenSourceGone, startLiveWatch } from "../frontend/app/room-client/live-watch.ts";

const track = (sessionId, trackName = "v", kind = "video") => ({ sessionId, trackName, kind });
const sfuScreen = (sessionId, userId, streamId, overrides = {}) => ({ id: announcementId(sessionId, streamId), sessionId, userId, streamId, kind: "screen", displayName: userId, transport: "sfu", tracks: [track(`sfu-${sessionId}`)], requireEncrypted: true, ...overrides });
const room = readFileSync(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");

test("presença sem tela de uma sessão apaga só os anúncios de tela DELA (RT-01)", () => {
  const announcements = new MediaAnnouncements();
  announcements.announce(sfuScreen("a1", "ana", "s1"));
  // outra aba da mesma pessoa transmitindo a webcam e outra pessoa transmitindo a tela
  announcements.announce({ ...sfuScreen("a2", "ana", "c1"), kind: "camera" });
  announcements.announce(sfuScreen("b1", "bia", "s2"));
  const removed = announcements.removeSession("a1", "screen");
  assert.deepEqual(removed.map((item) => item.id), ["a1:s1"]);
  assert.deepEqual(announcements.values().map((item) => item.id).sort(), ["a2:c1", "b1:s2"]);
  assert.deepEqual(announcements.removeSession("a1", "screen"), [], "idempotente: presence_update chega a cada 80 ms");
});

test("snapshot de retomada sem quem transmitia (ou sem o anúncio) derruba a capa fantasma", () => {
  const announcements = new MediaAnnouncements();
  announcements.announce(sfuScreen("a1", "ana", "s1"));
  announcements.announce(sfuScreen("b1", "bia", "s2"));
  announcements.announce(sfuScreen("c1", "caio", "old"));
  const stale = announcements.staleAfterSnapshot([
    // ana parou enquanto o WebSocket de quem assiste estava fora: o backend não tem mais o anúncio
    { sessionId: "a1", screenSharing: false, media: [] },
    // bia continua transmitindo o mesmo stream
    { sessionId: "b1", screenSharing: true, media: [{ kind: "screen", streamId: "s2", sfuSessionId: "sfu-b1", sfuTracks: [track("sfu-b1")], e2ee: true }] },
    // caio trocou de stream: o antigo é fantasma
    { sessionId: "c1", screenSharing: true, media: [{ kind: "screen", streamId: "new", sfuSessionId: "sfu-c1", sfuTracks: [track("sfu-c1")], e2ee: true }] },
  ]);
  assert.deepEqual(stale.map((item) => item.id).sort(), ["a1:s1", "c1:old"]);
  // sessão que saiu da sala inteira também
  assert.deepEqual(announcements.staleAfterSnapshot([]).map((item) => item.id).sort(), ["a1:s1", "b1:s2", "c1:old"]);
  // backend antigo (sem media): só a sessão ausente e a tela pela malha de quem diz não transmitir
  announcements.announce({ ...sfuScreen("d1", "duda", "m1"), transport: "mesh", tracks: [] });
  assert.deepEqual(announcements.staleAfterSnapshot([{ sessionId: "a1" }, { sessionId: "b1" }, { sessionId: "c1" }, { sessionId: "d1", screenSharing: false }]).map((item) => item.id), ["d1:m1"]);
});

test("a substituição por pessoa/sessão percorre o mapa único e a capa some junto", () => {
  const announcements = new MediaAnnouncements();
  announcements.announce(sfuScreen("a1", "ana", "s1"));
  assert.equal(announcements.watchableScreens().length, 1);
  // ana reconectou com sessão nova e outro stream: o anúncio velho (e a capa) saem do MESMO lugar
  const replaced = announcements.announce(sfuScreen("a2", "ana", "s9"));
  assert.deepEqual(replaced.map((item) => item.id), ["a1:s1"]);
  assert.deepEqual(announcements.watchableScreens().map((item) => item.id), ["a2:s9"]);
  // reanúncio pela malha do mesmo stream mantém as faixas do SFU (a capa continua assinável)
  announcements.announce({ ...sfuScreen("a2", "ana", "s9"), transport: "mesh", tracks: [] });
  assert.ok(isWatchableScreen(announcements.get("a2:s9")));
  assert.equal(announcements.hasOther("a2", "screen", "a2:old"), true);
});

test("pedido de republicação ou de P2P para um streamId que não é o atual vira media_stop", () => {
  assert.equal(streamRequestAnswer({ streamId: "s1", screenStreamId: "s1", screenSharing: true, cameraStreamId: null }), "screen");
  assert.equal(streamRequestAnswer({ streamId: "c1", screenStreamId: "s1", screenSharing: true, cameraStreamId: "c1" }), "camera");
  assert.equal(streamRequestAnswer({ streamId: "s0", screenStreamId: "s1", screenSharing: true, cameraStreamId: null }), "ended");
  assert.equal(streamRequestAnswer({ streamId: "s1", screenStreamId: "s1", screenSharing: false, cameraStreamId: null }), "ended");
  // os dois caminhos de quem transmite respondem em vez de ficar calados
  const republish = room.slice(room.indexOf("function handleSfuRepublishRequest("), room.indexOf("function requestSfuRepublish("));
  assert.match(republish, /=== "ended"\) \{ answerEndedStream\(streamId\); return; \}/);
  assert.match(room, /if \(data\.type === "request_mesh_fallback"\) \{[\s\S]{0,1600}=== "ended"\) answerEndedStream\(data\.streamId\);/);
  assert.match(room, /function answerEndedStream\(streamId: string\) \{[\s\S]{0,700}sendSignal\(\{ type: "media_stop", kind: "screen", streamId \}\);/);
});

test("anúncio pelo WebSocket mantém o E2EE; sem o campo, exige quadro cifrado (ADR 0004)", () => {
  const base = { kind: "screen", active: true, streamId: "s1", displayName: "Ana", sfuSessionId: "sfu", sfuTracks: [track("sfu")] };
  assert.equal(wireFromSfuMediaState({ ...base, e2ee: true }).e2ee, true);
  assert.equal(wireFromSfuMediaState(base).e2ee, true, "campo ausente nunca libera quadro em claro");
  assert.equal(wireFromSfuMediaState({ ...base, e2ee: null }).e2ee, true);
  assert.equal(wireFromSfuMediaState({ ...base, e2ee: false }).e2ee, false, "só cliente antigo que anunciou em claro, de propósito");
  assert.equal(wireFromSnapshotMedia({ kind: "screen", streamId: "s1", sfuSessionId: "sfu", sfuTracks: [track("sfu")] }, "Ana").e2ee, true);
  assert.equal(requiresEncryption(undefined), true);
  // o anúncio guarda a exigência e a assinatura sob demanda (clique em Assistir) a repassa
  assert.match(room, /data\.type === "sfu_media_state"\) \{\s*handleWireMessage\(JSON\.stringify\(wireFromSfuMediaState\(data\)/);
  assert.match(room, /void subscribeSfuBroadcast\(item\.sessionId, item\.userId, item\.streamId, "screen", item\.displayName, item\.tracks, item\.requireEncrypted\)/);
});

test("só faixas da sessão SFU anunciada entram no anúncio", () => {
  assert.deepEqual(safeSfuTracks("sfu", [track("sfu"), track("outra"), { sessionId: "sfu", trackName: "", kind: "video" }, { ...track("sfu", "a", "audio"), simulcast: true }]), [track("sfu"), { ...track("sfu", "a", "audio"), simulcast: true }]);
  assert.deepEqual(safeSfuTracks(null, [track("sfu")]), []);
});

test("Assistir falha NA HORA quando a transmissão acabou, sem as duas esperas de 12 s", () => {
  const state = startLiveWatch({ userId: "ana", kind: "screen" }, 0);
  const ended = liveWatchEnded(state);
  assert.equal(ended.phase, "failed");
  assert.equal(liveWatchTitle(ended), "A transmissão acabou");
  assert.match(liveWatchDescription(ended, "Ana"), /Ana não está mais transmitindo/);
  assert.equal(liveWatchEnded(LIVE_WATCH_IDLE), LIVE_WATCH_IDLE);
  assert.equal(screenSourceGone({ announced: false, receiving: false, stopped: true, presence: [true] }), true, "parada explícita vale mesmo antes da presença");
  assert.equal(screenSourceGone({ announced: false, receiving: false, presence: [false, false] }), true);
  assert.equal(screenSourceGone({ announced: false, receiving: false, presence: [] }), false, "ainda entrando na voz: espera");
  assert.equal(screenSourceGone({ announced: true, receiving: false, stopped: true, presence: [false] }), false, "outra tela da pessoa ainda anunciada");
  assert.equal(screenSourceGone({ announced: false, receiving: false, presence: [false, undefined] }), false);
});

// Regressão (2026-11-13, relatório "sem-anuncio"): uma sessão antiga de quem transmite (F5, aba velha) ainda no snapshot
// do signal_ready vencia a viva quando vinha depois; ao sair, levava o anúncio junto e o Assistir ficava sem tela.
test("snapshot: a sessão mais nova de cada pessoa vence; a antiga saindo não leva o anúncio da viva", () => {
  const ghost = { sessionId: "ghost", joinedAt: "2026-11-13T13:00:00.000Z" };
  const live = { sessionId: "live", joinedAt: "2026-11-13T13:30:00.000Z" };
  // o backend mandou a viva primeiro: a reprodução precisa pôr a antiga antes
  assert.deepEqual(snapshotReplayOrder([live, ghost]).map((peer) => peer.sessionId), ["ghost", "live"]);
  // sem horário conta como mais antiga; empate mantém a ordem recebida; não muda a entrada
  const noTime = { sessionId: "old" };
  const input = [live, noTime, ghost];
  assert.deepEqual(snapshotReplayOrder(input).map((peer) => peer.sessionId), ["old", "ghost", "live"]);
  assert.deepEqual(input.map((peer) => peer.sessionId), ["live", "old", "ghost"]);

  const announcements = new MediaAnnouncements();
  for (const peer of snapshotReplayOrder([live, ghost])) announcements.announce(sfuScreen(peer.sessionId, "bonnie", "S"));
  announcements.removeSession("ghost");
  assert.deepEqual(announcements.ofUser("bonnie", "screen").map((item) => item.sessionId), ["live"]);
});

test("Assistir sem o anúncio pede de novo pela malha, e quem transmite responde com a tela atual", () => {
  assert.match(room, /function requestMissingScreenAnnouncement\(userId: string\) \{\s*if \(announcementsRef\.current\.ofUser\(userId, "screen"\)\.length\) return;/);
  assert.match(room, /if \(data\.type === "media_state_request"\) \{\s*const screenState = screenSharingRef\.current \? currentScreenMediaState\(\) : null;/);
  assert.match(room, /for \(const peer of snapshotReplayOrder\(peers\)\)/);
});

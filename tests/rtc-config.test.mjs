import assert from "node:assert/strict";
import test from "node:test";
import { baseRtcConfig, meshIceServers, pickTurnUrls, publicStunServers, safeStunServers, safeTurnServers, sfuIceServers, stunServersOf } from "../frontend/app/room-client/rtc-config.ts";

// Formato real de /signal-ticket e /ice-servers depois do ADR 0002: STUN de ICE_STUN_URLS primeiro, TURN da Cloudflare depois.
const backendIceServers = [
  { urls: ["stun:stun.exemplo.com:3478"], username: null, credential: null },
  { urls: ["stuns:stun.exemplo.com:5349"], username: null, credential: null },
  { urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], username: "u", credential: "c" },
];

test("safeStunServers só aceita stun:/stuns: e nunca carrega credencial nem TURN", () => {
  assert.deepEqual(safeStunServers(backendIceServers), [{ urls: "stun:stun.exemplo.com:3478" }, { urls: "stuns:stun.exemplo.com:5349" }]);
  assert.deepEqual(safeStunServers([{ urls: ["turn:turn.cloudflare.com:3478"] }, { urls: "https://stun.exemplo" }, { urls: "stun:a b" }, null, 7]), []);
  assert.deepEqual(safeStunServers(undefined), []);
});

test("a malha usa o STUN do backend em volta do TURN, na mesma ordem de antes", () => {
  const stun = safeStunServers(backendIceServers);
  const turn = safeTurnServers(backendIceServers);
  assert.deepEqual(meshIceServers(stun, turn), [stun[0], ...turn, stun[1]]);
});

test("sem STUN do backend (resposta antiga ou antes da primeira) o STUN local é o último recurso", () => {
  const turn = safeTurnServers(backendIceServers);
  assert.deepEqual(meshIceServers([], turn), [publicStunServers[0], ...turn, ...publicStunServers.slice(1)]);
  assert.deepEqual(stunServersOf(baseRtcConfig), publicStunServers);
});

test("stunServersOf devolve só o STUN da configuração em uso, sem credencial", () => {
  const config = { ...baseRtcConfig, iceServers: meshIceServers(safeStunServers(backendIceServers), safeTurnServers(backendIceServers)) };
  const stun = stunServersOf(config);
  assert.deepEqual(stun, [{ urls: "stun:stun.exemplo.com:3478" }, { urls: "stuns:stun.exemplo.com:5349" }]);
  assert.ok(stun.every((server) => !("credential" in server)));
});

// Resposta real de generate-ice-servers (developers.cloudflare.com/realtime/turn/generate-credentials/, conferida em
// 2026-11-09): note que turns:5349 vem ANTES de turns:443.
const cloudflareTurnResponse = [
  { urls: ["stun:stun.cloudflare.com:3478"] },
  {
    urls: [
      "turn:turn.cloudflare.com:3478?transport=udp",
      "turn:turn.cloudflare.com:443?transport=udp",
      "turn:turn.cloudflare.com:3478?transport=tcp",
      "turn:turn.cloudflare.com:80?transport=tcp",
      "turns:turn.cloudflare.com:5349?transport=tcp",
      "turns:turn.cloudflare.com:443?transport=tcp",
    ],
    username: "u",
    credential: "c",
  },
];

test("regressão: a rota TLS escolhida é a 443 (firewall que só libera HTTPS), não a 5349 que vem primeiro", () => {
  const [turn] = safeTurnServers(cloudflareTurnResponse);
  assert.deepEqual(turn.urls, [
    "turn:turn.cloudflare.com:3478?transport=udp",
    "turn:turn.cloudflare.com:443?transport=udp",
    "turns:turn.cloudflare.com:443?transport=tcp",
  ]);
});

test("pickTurnUrls cai para a melhor rota equivalente quando a preferida falta", () => {
  assert.deepEqual(pickTurnUrls(["turn:t.x:3478?transport=udp", "turns:t.x:5349?transport=tcp"]), ["turn:t.x:3478?transport=udp", "turns:t.x:5349?transport=tcp"]);
  assert.deepEqual(pickTurnUrls(["turn:t.x:3478?transport=tcp", "turn:t.x:80?transport=tcp"]), ["turn:t.x:80?transport=tcp"]);
  assert.deepEqual(pickTurnUrls(["turn:t.x:443?transport=udp"]), ["turn:t.x:443?transport=udp"]);
  assert.deepEqual(pickTurnUrls([]), []);
});

test("regressão: o SFU recebe o STUN e o TURN da malha (UDP bloqueado também alcança o PoP)", () => {
  const config = { ...baseRtcConfig, iceServers: meshIceServers(safeStunServers(backendIceServers), safeTurnServers(cloudflareTurnResponse)) };
  const servers = sfuIceServers(config);
  assert.deepEqual(servers[0], { urls: "stun:stun.exemplo.com:3478" });
  assert.ok(servers.slice(1).every((server) => server.username === "u" && server.credential === "c"));
  assert.ok(servers.slice(1).flatMap((server) => server.urls).includes("turns:turn.cloudflare.com:443?transport=tcp"));
  // sem TURN configurado, só o STUN (o local é o último recurso)
  assert.deepEqual(sfuIceServers(baseRtcConfig), [publicStunServers[0]]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { baseRtcConfig, meshIceServers, publicStunServers, safeStunServers, safeTurnServers, stunServersOf } from "../frontend/app/room-client/rtc-config.ts";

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

test("o SFU recebe só o STUN da configuração em uso, nunca o TURN com credencial", () => {
  const config = { ...baseRtcConfig, iceServers: meshIceServers(safeStunServers(backendIceServers), safeTurnServers(backendIceServers)) };
  const stun = stunServersOf(config);
  assert.deepEqual(stun, [{ urls: "stun:stun.exemplo.com:3478" }, { urls: "stuns:stun.exemplo.com:5349" }]);
  assert.ok(stun.every((server) => !("credential" in server)));
});

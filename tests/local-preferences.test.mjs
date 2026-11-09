import assert from "node:assert/strict";
import test from "node:test";
import { readChannelListWidth, readJoinMuted, readMasterVolume, readMemberVolumes, readMicGain, readMicrophoneDevice, readLoginTheme, readSidebarCollapsed, readTheme, resolveTheme } from "../frontend/app/workspace-client/local-preferences.ts";

const storage = (values) => ({ getItem: (key) => (key in values ? values[key] : null) });
const broken = { getItem() { throw new Error("SecurityError"); } };

test("tema salvo vence o sistema; sem escolha, segue prefers-color-scheme", () => {
  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme(null, true), "dark");
  assert.equal(resolveTheme("roxo", false), "light");
  assert.equal(readTheme(storage({ "dispeak-theme": "dark" }), false), "dark");
  assert.equal(readTheme(broken, true), "dark");
  assert.equal(readLoginTheme(storage({})), "dark");
  assert.equal(readLoginTheme(storage({ "dispeak-theme": "light" })), "light");
  assert.equal(readLoginTheme(broken), "dark");
});

test("largura da lista de canais é presa ao intervalo e cai no padrão sem valor válido", () => {
  const read = (value) => readChannelListWidth("dispeak-channel-list-width", 220, 400, 317, storage(value === undefined ? {} : { "dispeak-channel-list-width": value }));
  assert.equal(read(undefined), 317);
  assert.equal(read("0"), 317);
  assert.equal(read("abc"), 317);
  assert.equal(read("100"), 220);
  assert.equal(read("999"), 400);
  assert.equal(read("300"), 300);
});

test("entrar com som mudo implica microfone mudo", () => {
  assert.deepEqual(readJoinMuted(storage({})), { micMuted: false, outputMuted: false });
  assert.deepEqual(readJoinMuted(storage({ "dispeak-join-mic-muted": "1" })), { micMuted: true, outputMuted: false });
  assert.deepEqual(readJoinMuted(storage({ "dispeak-join-output-muted": "1", "dispeak-join-mic-muted": "0" })), { micMuted: true, outputMuted: true });
});

test("volumes, ganho e dispositivo respeitam os limites antigos e ignoram lixo", () => {
  assert.equal(readMasterVolume(storage({})), 1);
  assert.equal(readMasterVolume(storage({ "dispeak-master-volume": "0.4" })), 0.4);
  assert.equal(readMasterVolume(storage({ "dispeak-master-volume": "0" })), 1);
  assert.equal(readMasterVolume(storage({ "dispeak-master-volume": "3" })), 1);
  // Number(null) é 0: sem chave salva o ganho e o volume não podem nascer zerados
  assert.equal(readMicGain(storage({})), 1);
  assert.equal(readMicGain(storage({ "dispeak-mic-gain": "0" })), 0);
  assert.equal(readMicGain(storage({ "dispeak-mic-gain": "5" })), 2);
  assert.equal(readMicGain(storage({ "dispeak-mic-gain": "x" })), 1);
  assert.deepEqual(readMemberVolumes(storage({ "dispeak-member-volumes": '{"u1":0.5}' })), { u1: 0.5 });
  assert.deepEqual(readMemberVolumes(storage({ "dispeak-member-volumes": "{" })), {});
  assert.deepEqual(readMemberVolumes(storage({ "dispeak-member-volumes": "[1]" })), {});
  assert.equal(readMicrophoneDevice(storage({ "dispeak-microphone-device": "abc" })), "abc");
  assert.equal(readMicrophoneDevice(broken), "");
  assert.equal(readSidebarCollapsed(storage({ "dispeak-sidebar-collapsed": "1" })), true);
  assert.equal(readSidebarCollapsed(storage({ "dispeak-sidebar-collapsed": "0" })), false);
});

test("sem window (SSR/teste) todo leitor devolve o padrão", () => {
  assert.equal(readTheme(undefined, false), "light");
  assert.equal(readSidebarCollapsed(), false);
  assert.equal(readMasterVolume(), 1);
});

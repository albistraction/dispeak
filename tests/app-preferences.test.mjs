import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { APP_PREFERENCES_KEY, DEFAULT_APP_PREFERENCES, KEYBOARD_SHORTCUTS, UI_SOUND_TOGGLES, convertEmoticons, formatClockTime, formatNotificationTime, matchShortcut, normalizeAppPreferences, parseAppPreferences, readAppPreferences, uiSoundGain, uiSoundToggleOf, updateAppPreferences } from "../frontend/app/workspace-client/app-preferences.ts";
import { UI_SOUND_PROFILES } from "../frontend/app/ui-sounds.ts";
import { readThemeChoice } from "../frontend/app/workspace-client/local-preferences.ts";

const memory = (values = {}) => {
  const data = { ...values };
  return { getItem: (key) => (key in data ? data[key] : null), setItem: (key, value) => { data[key] = String(value); }, removeItem: (key) => { delete data[key]; }, data };
};
const broken = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceeded"); }, removeItem() { throw new Error("SecurityError"); } };

test("sem nada salvo, JSON corrompido ou armazenamento bloqueado: valem os padrões", () => {
  assert.deepEqual(parseAppPreferences(null), DEFAULT_APP_PREFERENCES);
  assert.deepEqual(parseAppPreferences("{oops"), DEFAULT_APP_PREFERENCES);
  assert.deepEqual(parseAppPreferences("[1,2]"), DEFAULT_APP_PREFERENCES);
  assert.deepEqual(readAppPreferences(broken), DEFAULT_APP_PREFERENCES);
  assert.deepEqual(readAppPreferences(memory()), DEFAULT_APP_PREFERENCES);
  // padrões preservam o visual de antes: 16 px, confortável, 17 entre grupos, GIF animando, relógio de 24 h
  assert.equal(DEFAULT_APP_PREFERENCES.chatFontSize, 16);
  assert.equal(DEFAULT_APP_PREFERENCES.messageDisplay, "cozy");
  assert.equal(DEFAULT_APP_PREFERENCES.messageGroupSpacing, 17);
  assert.equal(DEFAULT_APP_PREFERENCES.gifAutoplay, true);
  assert.equal(DEFAULT_APP_PREFERENCES.use24HourClock, true);
  assert.equal(DEFAULT_APP_PREFERENCES.desktopNotifications, false);
});

test("cada campo é validado sozinho: inválido cai no padrão, desconhecido some", () => {
  const value = normalizeAppPreferences({ chatFontSize: 13, messageDisplay: "compact", messageGroupSpacing: 8, gifAutoplay: "sim", stickerAnimation: "hover", uiSoundVolume: 250, uiSounds: { call: false, voice: "não" }, developerMode: true, extra: 1 });
  assert.equal(value.chatFontSize, 16);
  assert.equal(value.messageDisplay, "compact");
  assert.equal(value.messageGroupSpacing, 8);
  assert.equal(value.gifAutoplay, true);
  assert.equal(value.stickerAnimation, "hover");
  assert.equal(value.uiSoundVolume, 100);
  // grupos antigos (até 2026-11-12) migram para os interruptores individuais; inválido cai no padrão
  assert.equal(value.uiSounds["call-ring"], false);
  assert.equal(value.uiSounds["call-disconnected"], false);
  assert.equal(value.uiSounds["voice-enter"], true);
  assert.equal("call" in value.uiSounds, false);
  assert.equal(value.developerMode, true);
  assert.equal("extra" in value, false);
  assert.equal(normalizeAppPreferences({ uiSoundVolume: -5 }).uiSoundVolume, 0);
  assert.equal(normalizeAppPreferences({ uiSoundVolume: "" }).uiSoundVolume, 100);
  assert.equal(normalizeAppPreferences({ uiSoundVolume: null }).uiSoundVolume, 100);
  assert.equal(normalizeAppPreferences({ uiSoundVolume: 42.4 }).uiSoundVolume, 42);
});

test("updateAppPreferences grava o JSON completo na chave dispeak-* e a leitura seguinte reflete", () => {
  assert.match(APP_PREFERENCES_KEY, /^dispeak-/);
  const storage = memory();
  const next = updateAppPreferences({ reduceMotion: true, chatFontSize: 18 }, storage);
  assert.equal(next.reduceMotion, true);
  assert.deepEqual(JSON.parse(storage.data[APP_PREFERENCES_KEY]), next);
  assert.equal(readAppPreferences(storage).chatFontSize, 18);
  // leitura repetida devolve o mesmo objeto (snapshot estável para useSyncExternalStore)
  assert.equal(readAppPreferences(storage), readAppPreferences(storage));
  assert.doesNotThrow(() => updateAppPreferences({ reduceMotion: true }, broken));
});

test("sons: cada som tem o próprio interruptor, desligado silencia e o volume geral escala", () => {
  for (const sound of Object.keys(UI_SOUND_PROFILES)) assert.ok(UI_SOUND_TOGGLES.includes(uiSoundToggleOf(sound)), `${sound} sem interruptor`);
  assert.equal(uiSoundToggleOf("bug-squash"), "bug");
  for (const toggle of UI_SOUND_TOGGLES) assert.equal(DEFAULT_APP_PREFERENCES.uiSounds[toggle], true, `${toggle} começa ligado`);
  const preferences = normalizeAppPreferences({ uiSoundVolume: 40, uiSounds: { call: false, "mic-mute": false, "call-outgoing": true } });
  assert.equal(uiSoundGain("call-ring", preferences), 0);
  assert.equal(uiSoundGain("call-outgoing", preferences), 0.4, "o interruptor individual vence o grupo antigo");
  assert.equal(uiSoundGain("mic-mute", preferences), 0);
  assert.equal(uiSoundGain("mic-unmute", preferences), 0.4, "desligar um som não leva o par junto");
  assert.equal(uiSoundGain("message", preferences), 0.4);
  assert.equal(uiSoundGain("voice-enter", DEFAULT_APP_PREFERENCES), 1);
});

test("emoticons só trocam palavras inteiras", () => {
  assert.equal(convertEmoticons("oi :) tudo bem? <3"), "oi 🙂 tudo bem? ❤️");
  assert.equal(convertEmoticons(":D"), "😄");
  assert.equal(convertEmoticons("link https://exemplo.com/:) e 12:30"), "link https://exemplo.com/:) e 12:30");
  assert.equal(convertEmoticons("a:)b"), "a:)b");
  assert.equal(convertEmoticons("linha\n:(\nfim"), "linha\n🙁\nfim");
  assert.equal(convertEmoticons("toString constructor"), "toString constructor");
});

test("relógio de 24 ou 12 horas", () => {
  const date = new Date(2026, 0, 1, 21, 5);
  assert.equal(formatClockTime(date, true), "21:05");
  assert.match(formatClockTime(date, false), /^09:05\s?(PM|p\.?\s?m\.?)$/i);
  assert.equal(formatClockTime("data ruim", true), "");
});

test("atalhos globais: Ctrl+Alt+M/D e Ctrl+vírgula, sem Shift nem repetição", () => {
  const key = (code, extra = {}) => ({ code, ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, ...extra });
  assert.equal(matchShortcut(key("KeyM", { altKey: true })), "toggle-mic");
  assert.equal(matchShortcut(key("KeyD", { altKey: true })), "toggle-output");
  assert.equal(matchShortcut(key("Comma")), "open-settings");
  assert.equal(matchShortcut(key("KeyM")), null);
  assert.equal(matchShortcut(key("KeyM", { altKey: true, shiftKey: true })), null);
  assert.equal(matchShortcut(key("KeyM", { altKey: true, repeat: true })), null);
  assert.equal(matchShortcut({ ...key("KeyM", { altKey: true }), ctrlKey: false }), null);
  assert.equal(new Set(KEYBOARD_SHORTCUTS.map((item) => `${item.code}-${item.alt}`)).size, KEYBOARD_SHORTCUTS.length);
});

test("escolha de tema: chave ausente ou inválida = Sistema", () => {
  assert.equal(readThemeChoice(memory()), "system");
  assert.equal(readThemeChoice(memory({ "dispeak-theme": "dark" })), "dark");
  assert.equal(readThemeChoice(memory({ "dispeak-theme": "roxo" })), "system");
  assert.equal(readThemeChoice(broken), "system");
});

test("as preferências chegam a quem consome (chat, sons, atalhos, movimento)", async () => {
  const root = new URL("../", import.meta.url);
  const read = (path) => readFile(new URL(path, root), "utf8");
  const [room, workspace, sounds, css, helpers] = await Promise.all([read("frontend/app/room-client.tsx"), read("frontend/app/workspace-client.tsx"), read("frontend/app/ui-sounds.ts"), read("frontend/app/globals.css"), read("frontend/app/room-client/message-helpers.tsx")]);
  assert.match(room, /const preferences = useAppPreferences\(\);/);
  assert.match(room, /preferences\.showEmbeds && editingMessage\?\.id !== item\.id/);
  assert.match(room, /preferences\.showReactions && Boolean\(item\.reactions\?\.length\)/);
  assert.match(room, /preferences\.showTypingIndicator && typingUsers\.length > 0/);
  assert.match(room, /!preferences\.showInlineMedia \?/);
  assert.match(room, /animation=\{item\.mediaKind === "gif" \? \(preferences\.gifAutoplay \? "always" : "hover"\) : item\.mediaKind === "sticker" \? preferences\.stickerAnimation : "always"\}/);
  assert.match(room, /if \(!readAppPreferences\(\)\.sendTypingIndicator\) return;/);
  assert.match(room, /readAppPreferences\(\)\.convertEmoticons \? convertEmoticons\(typed\) : typed/);
  assert.match(room, /formatClockTime\(item\.createdAt, preferences\.use24HourClock\)/);
  assert.match(room, /preferences\.developerMode && <IconButton size="sm" onClick=\{\(\) => void navigator\.clipboard\.writeText\(item\.id\)[^\n]*?aria-label="Copiar ID da mensagem"/);
  assert.match(helpers, /underlineLinks \? "underline" : ""/);
  assert.match(sounds, /const level = soundGain\(sound\);\s*if \(level <= 0\) return;/);
  assert.match(workspace, /configureUiSoundsGain\(\(sound\) => uiSoundGain\(sound, readAppPreferences\(\)\)\);/);
  assert.match(workspace, /window\.addEventListener\("keydown", onKeyDown, true\);/);
  assert.match(workspace, /document\.documentElement\.setAttribute\("data-reduce-motion", "on"\)/);
  assert.match(css, /:root\[data-reduce-motion="on"\] \*/);
  assert.match(workspace, /if \(next === "system"\) localStorage\.removeItem\("dispeak-theme"\)/);
});

test("notificação de hoje mostra a hora; de outro dia, a data", () => {
  const now = new Date(2026, 11, 23, 23, 50);
  assert.equal(formatNotificationTime(new Date(2026, 11, 23, 9, 5).toISOString(), true, now), "09:05");
  assert.equal(formatNotificationTime(new Date(2026, 11, 22, 23, 59).toISOString(), true, now), "22/12");
  assert.equal(formatNotificationTime("lixo", true, now), "");
});

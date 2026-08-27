import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_VOICE_SETTINGS,
  STRONG_GATE_THRESHOLD_DB,
  normalizeVoiceSettings,
  usesNativeNoiseSuppression,
  usesRnnoise,
} from "../app/voice-settings.ts";

test("normaliza preferências de voz incompletas ou inválidas", () => {
  assert.deepEqual(normalizeVoiceSettings(null), DEFAULT_VOICE_SETTINGS);
  assert.deepEqual(normalizeVoiceSettings({ noiseSuppression: "strong", echoCancellation: false }), {
    ...DEFAULT_VOICE_SETTINGS,
    noiseSuppression: "strong",
    echoCancellation: false,
  });
  assert.deepEqual(normalizeVoiceSettings({ noiseSuppression: "impossível", noiseGate: "máximo" }), DEFAULT_VOICE_SETTINGS);
});

test("cada perfil ativa somente o processamento esperado", () => {
  assert.equal(usesRnnoise("light"), false);
  assert.equal(usesNativeNoiseSuppression("light"), true);
  assert.equal(usesRnnoise("balanced"), true);
  assert.equal(usesNativeNoiseSuppression("balanced"), false);
  assert.equal(usesRnnoise("strong"), true);
  assert.equal(usesNativeNoiseSuppression("strong"), true);
});

test("o gate forte fica progressivamente mais seletivo", () => {
  assert.ok(STRONG_GATE_THRESHOLD_DB.gentle < STRONG_GATE_THRESHOLD_DB.medium);
  assert.ok(STRONG_GATE_THRESHOLD_DB.medium < STRONG_GATE_THRESHOLD_DB.aggressive);
});

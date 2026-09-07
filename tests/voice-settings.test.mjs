import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_VOICE_SETTINGS,
  MIC_HIGHPASS_HZ,
  MIC_MAX_BITRATE_BPS,
  MIC_PRESENCE_DB,
  MIC_PROXIMITY_CUT_DB,
  STRONG_GATE_THRESHOLD_DB,
  normalizeVoiceSettings,
  usesNativeNoiseSuppression,
  usesNeuralDenoise,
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
  assert.equal(usesNeuralDenoise("light"), false);
  assert.equal(usesNativeNoiseSuppression("light"), true);
  assert.equal(usesNeuralDenoise("balanced"), true);
  assert.equal(usesNativeNoiseSuppression("balanced"), false);
  assert.equal(usesNeuralDenoise("strong"), true);
  assert.equal(usesNativeNoiseSuppression("strong"), true);
});

test("o gate forte fica progressivamente mais seletivo", () => {
  assert.ok(STRONG_GATE_THRESHOLD_DB.gentle < STRONG_GATE_THRESHOLD_DB.medium);
  assert.ok(STRONG_GATE_THRESHOLD_DB.medium < STRONG_GATE_THRESHOLD_DB.aggressive);
});

test("o timbre do microfone corta rumble/proximidade e realça nitidez sem afinar a voz", () => {
  assert.ok(MIC_HIGHPASS_HZ > 60 && MIC_HIGHPASS_HZ < 150, "highpass precisa ficar abaixo da fundamental da voz");
  assert.ok(MIC_PROXIMITY_CUT_DB < 0, "o corte de proximidade precisa ser um corte, não um reforço");
  assert.ok(MIC_PRESENCE_DB > 0, "o realce de nitidez precisa ser um ganho positivo");
});

test("o bitrate máximo de voz fica acima do padrão magro do navegador para soar mais cheio", () => {
  assert.ok(MIC_MAX_BITRATE_BPS >= 48000 && MIC_MAX_BITRATE_BPS <= 128000);
});

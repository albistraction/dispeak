import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_VOICE_SETTINGS,
  MIC_HIGHPASS_HZ,
  MIC_MAX_BITRATE_BPS,
  MIC_PRESENCE_DB,
  MIC_PROXIMITY_CUT_DB,
  NOISE_SUPPRESSION_DESCRIPTIONS,
  NOISE_SUPPRESSION_LABELS,
  NOISE_SUPPRESSION_ORDER,
  STRONG_GATE_THRESHOLD_DB,
  enableOpusFecAndDtx,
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

test("os três modos de supressão têm rótulo e descrição em pt-BR, sem duplicidade", () => {
  assert.deepEqual(NOISE_SUPPRESSION_ORDER, ["light", "balanced", "strong"]);
  for (const profile of NOISE_SUPPRESSION_ORDER) {
    assert.ok(NOISE_SUPPRESSION_LABELS[profile], `falta rótulo para o perfil ${profile}`);
    assert.ok(NOISE_SUPPRESSION_DESCRIPTIONS[profile], `falta descrição para o perfil ${profile}`);
  }
  const labels = NOISE_SUPPRESSION_ORDER.map((profile) => NOISE_SUPPRESSION_LABELS[profile]);
  assert.equal(new Set(labels).size, labels.length, "rótulos não podem se repetir entre os modos");
  assert.deepEqual(labels, ["Desligado", "Padrão", "Forte"]);
});

// Exceção documentada ao "o backend nunca vê mídia" (ver CLAUDE.md e
// .claude/docs/arquitetura.md): o perfil "Forte" passa por um round-trip de
// aprimoramento no servidor (CLOUD_VOICE_ENHANCE_ENABLED=true em
// room-client.tsx, religado em 2026-10-14 depois de corrigir o desempenho
// do backend — FFT própria com setup precomputado + ONNX single-threaded).
// O rótulo continua "Forte" (não é um toggle opt-in separado — decisão de
// produto já tomada), mas a descrição precisa avisar sobre o servidor, a
// ausência de gravação/persistência e o fallback automático.
test("a descrição do perfil Forte avisa sobre o aprimoramento no servidor, sem gravação, e o fallback automático", () => {
  const description = NOISE_SUPPRESSION_DESCRIPTIONS.strong;
  assert.match(description, /servidor/i);
  assert.match(description, /nunca (é |foi )?grava/i);
  assert.match(description, /processamento local/i);
  assert.equal(NOISE_SUPPRESSION_LABELS.strong, "Forte");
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

test("enableOpusFecAndDtx adiciona FEC e DTX numa linha fmtp existente sem duplicar outros parâmetros", () => {
  const sdp = [
    "v=0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "a=rtpmap:111 opus/48000/2",
    "a=fmtp:111 minptime=10;stereo=1",
    "",
  ].join("\r\n");
  const patched = enableOpusFecAndDtx(sdp);
  assert.match(patched, /a=fmtp:111 minptime=10;stereo=1;useinbandfec=1;usedtx=1/);
});

test("enableOpusFecAndDtx não duplica useinbandfec/usedtx já presentes", () => {
  const sdp = ["a=rtpmap:111 opus/48000/2", "a=fmtp:111 minptime=10;useinbandfec=1;usedtx=0"].join("\r\n");
  const patched = enableOpusFecAndDtx(sdp);
  assert.equal((patched.match(/useinbandfec=/g) ?? []).length, 1);
  assert.equal((patched.match(/usedtx=/g) ?? []).length, 1);
  assert.match(patched, /usedtx=0/); // respeita um valor explícito já presente, só completa o que falta
});

test("enableOpusFecAndDtx cria a linha fmtp quando o Opus não tem uma", () => {
  const sdp = ["a=rtpmap:111 opus/48000/2"].join("\r\n");
  const patched = enableOpusFecAndDtx(sdp);
  assert.match(patched, /a=fmtp:111 useinbandfec=1;usedtx=1/);
});

test("enableOpusFecAndDtx devolve o SDP intacto quando não há Opus (nunca lança)", () => {
  const sdp = ["a=rtpmap:0 PCMU/8000"].join("\r\n");
  assert.equal(enableOpusFecAndDtx(sdp), sdp);
  assert.equal(enableOpusFecAndDtx(""), "");
});

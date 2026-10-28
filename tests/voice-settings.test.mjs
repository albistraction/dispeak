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
  VOICE_GATE_FLOOR,
  VOICE_GATE_OPEN_DB,
  enableOpusFec,
  neuralSuppressorFor,
  normalizeVoiceSettings,
  usesNativeNoiseSuppression,
  usesRnnoise,
  voiceGateParams,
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
  // Nunca dois supressores em série (o artigo de referência e o bug de voz
  // robótica/picotada): com supressor neural, o nativo fica desligado.
  assert.equal(usesNativeNoiseSuppression("strong"), false);
  assert.equal(neuralSuppressorFor("light"), null);
  assert.equal(neuralSuppressorFor("balanced"), "rnnoise");
  assert.equal(neuralSuppressorFor("strong"), "gtcrn");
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

// Desde 2026-10-28 o "Forte" roda no navegador (GTCRN); o round-trip pro
// servidor ficou desligado por padrão (CLOUD_VOICE_ENHANCE_ENABLED=false em
// room-client.tsx). A descrição não pode mais prometer servidor.
test("a descrição do perfil Forte fala do supressor local, não de servidor", () => {
  const description = NOISE_SUPPRESSION_DESCRIPTIONS.strong;
  assert.match(description, /GTCRN/);
  assert.match(description, /no seu dispositivo/);
  assert.doesNotMatch(description, /servidor/i);
  assert.match(NOISE_SUPPRESSION_DESCRIPTIONS.balanced, /RNNoise/);
  assert.equal(NOISE_SUPPRESSION_LABELS.strong, "Forte");
});

test("o gate fica progressivamente mais seletivo e nunca fecha em silêncio digital", () => {
  assert.ok(VOICE_GATE_OPEN_DB.gentle < VOICE_GATE_OPEN_DB.medium);
  assert.ok(VOICE_GATE_OPEN_DB.medium < VOICE_GATE_OPEN_DB.aggressive);
  assert.ok(VOICE_GATE_FLOOR.gentle > VOICE_GATE_FLOOR.medium && VOICE_GATE_FLOOR.medium > VOICE_GATE_FLOOR.aggressive);
  assert.ok(VOICE_GATE_FLOOR.aggressive > 0, "piso 0 vira silêncio digital entre frases");
});

test("voiceGateParams: sem gate no Desligado, gate suave fixo no Padrão, sensibilidade escolhida no Forte", () => {
  assert.equal(voiceGateParams("light", "aggressive"), null);
  assert.equal(voiceGateParams("balanced", "aggressive").openDb, VOICE_GATE_OPEN_DB.gentle);
  assert.equal(voiceGateParams("strong", "medium").openDb, VOICE_GATE_OPEN_DB.medium);
  for (const profile of ["balanced", "strong"]) {
    for (const level of ["gentle", "medium", "aggressive"]) {
      const params = voiceGateParams(profile, level);
      assert.ok(params.closeDb < params.openDb, "histerese: fecha abaixo de onde abre");
      // O áudio atrasado pelo lookahead garante que a decisão de abrir
      // (confirmação + ataque) acontece antes do começo da sílaba sair.
      assert.ok(params.lookaheadMs >= params.confirmMs + params.attackMs, `lookahead curto demais em ${profile}/${level}`);
      assert.ok(params.attackMs <= 10, "ataque lento come a primeira sílaba");
      assert.ok(params.holdMs >= 200, "hold curto fecha o gate entre palavras");
      assert.ok(params.releaseMs >= 80 && params.releaseMs <= 300);
      assert.ok(params.lookaheadMs <= 40, "o lookahead entra na latência boca-ouvido");
    }
  }
});

test("o timbre do microfone corta rumble/proximidade e realça nitidez sem afinar a voz", () => {
  assert.ok(MIC_HIGHPASS_HZ > 60 && MIC_HIGHPASS_HZ < 150, "highpass precisa ficar abaixo da fundamental da voz");
  assert.ok(MIC_PROXIMITY_CUT_DB < 0, "o corte de proximidade precisa ser um corte, não um reforço");
  assert.ok(MIC_PRESENCE_DB > 0, "o realce de nitidez precisa ser um ganho positivo");
});

test("o bitrate máximo de voz fica acima do padrão magro do navegador para soar mais cheio", () => {
  assert.ok(MIC_MAX_BITRATE_BPS >= 48000 && MIC_MAX_BITRATE_BPS <= 128000);
});

test("enableOpusFec adiciona FEC numa linha fmtp existente sem pedir DTX nem duplicar outros parâmetros", () => {
  const sdp = [
    "v=0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "a=rtpmap:111 opus/48000/2",
    "a=fmtp:111 minptime=10;stereo=1",
    "",
  ].join("\r\n");
  const patched = enableOpusFec(sdp);
  assert.match(patched, /a=fmtp:111 minptime=10;stereo=1;useinbandfec=1\r\n/);
  // DTX saiu em 2026-10-28: com supressor + gate, toda pausa vira quase
  // silêncio e o VAD do Opus engolia o começo da fala seguinte.
  assert.doesNotMatch(patched, /usedtx=1/);
});

test("enableOpusFec não duplica useinbandfec e respeita parâmetros já presentes", () => {
  const sdp = ["a=rtpmap:111 opus/48000/2", "a=fmtp:111 minptime=10;useinbandfec=1;usedtx=0"].join("\r\n");
  const patched = enableOpusFec(sdp);
  assert.equal((patched.match(/useinbandfec=/g) ?? []).length, 1);
  assert.match(patched, /usedtx=0/);
});

test("enableOpusFec cria a linha fmtp quando o Opus não tem uma", () => {
  const sdp = ["a=rtpmap:111 opus/48000/2"].join("\r\n");
  const patched = enableOpusFec(sdp);
  assert.equal(patched, "a=rtpmap:111 opus/48000/2\r\na=fmtp:111 useinbandfec=1", "a linha rtpmap não pode ser partida ao meio");
  assert.doesNotMatch(patched, /usedtx/);
});

test("enableOpusFec devolve o SDP intacto quando não há Opus (nunca lança)", () => {
  const sdp = ["a=rtpmap:0 PCMU/8000"].join("\r\n");
  assert.equal(enableOpusFec(sdp), sdp);
  assert.equal(enableOpusFec(""), "");
});

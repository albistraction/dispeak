import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_VOICE_SETTINGS,
  MIC_COMPRESSOR,
  MIC_HIGHPASS_HZ,
  MIC_HIGHPASS_Q,
  MIC_LEVELER_MAX_BOOST_DB,
  MIC_LIMITER_THRESHOLD,
  MIC_MAX_BITRATE_BPS,
  MIC_OPUS_AVERAGE_BITRATE_BPS,
  NOISE_SUPPRESSION_DESCRIPTIONS,
  NOISE_SUPPRESSION_LABELS,
  NOISE_SUPPRESSION_ORDER,
  VOICE_GATE_FLOOR,
  VOICE_GATE_OPEN_DB,
  VOICE_SETTINGS_VERSION,
  neuralSuppressorFor,
  normalizeVoiceSettings,
  softLimiterCurve,
  tuneOpusSdp,
  usesNativeNoiseSuppression,
  usesRnnoise,
  voiceGateParams,
} from "../app/voice-settings.ts";

test("normaliza preferências de voz incompletas ou inválidas", () => {
  assert.deepEqual(normalizeVoiceSettings(null), DEFAULT_VOICE_SETTINGS);
  assert.deepEqual(normalizeVoiceSettings({ noiseSuppression: "strong", echoCancellation: false, version: VOICE_SETTINGS_VERSION }), {
    ...DEFAULT_VOICE_SETTINGS,
    noiseSuppression: "strong",
    echoCancellation: false,
  });
  assert.deepEqual(normalizeVoiceSettings({ noiseSuppression: "impossível", noiseGate: "máximo" }), DEFAULT_VOICE_SETTINGS);
});

// v2 (2026-10-28): o padrão virou "Padrão" e o "Forte" salvo sem versão (o
// padrão antigo, GTCRN abafado) migra uma vez; "Forte" salvo já na v2 fica.
test("padrão de fábrica é o Padrão e a migração v1 → v2 só mexe no Forte herdado", () => {
  assert.equal(DEFAULT_VOICE_SETTINGS.noiseSuppression, "balanced");
  assert.equal(DEFAULT_VOICE_SETTINGS.version, VOICE_SETTINGS_VERSION);
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "strong", noiseGate: "aggressive" }).noiseSuppression, "balanced");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "strong", version: 1 }).noiseSuppression, "balanced");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "strong", version: VOICE_SETTINGS_VERSION }).noiseSuppression, "strong");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "light" }).noiseSuppression, "light");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "light" }).version, VOICE_SETTINGS_VERSION, "o que volta a ser salvo já sai na v2");
  const migrated = normalizeVoiceSettings({ noiseSuppression: "strong", echoCancellation: false, autoGainControl: false, noiseGate: "medium" });
  assert.deepEqual(normalizeVoiceSettings(JSON.parse(JSON.stringify(migrated))), migrated, "a migração é idempotente");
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
  // GTCRN saiu: roda a 16 kHz por dentro e cortava a voz acima de 8 kHz.
  assert.equal(neuralSuppressorFor("strong"), "rnnoise");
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

// O "Forte" roda no navegador; o round-trip pro servidor ficou desligado
// (CLOUD_VOICE_ENHANCE_ENABLED=false em room-client.tsx). Desde a v2 ele não
// é mais o GTCRN e a descrição não pode prometer voz abafada nem servidor.
test("a descrição do perfil Forte fala do supressor local, não de servidor nem de voz abafada", () => {
  const description = NOISE_SUPPRESSION_DESCRIPTIONS.strong;
  assert.doesNotMatch(description, /GTCRN|abafad/i);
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

test("a cadeia do microfone é transparente: só um passa-altas suave de rumble", () => {
  assert.ok(MIC_HIGHPASS_HZ >= 70 && MIC_HIGHPASS_HZ <= 80, "passa-altas acima de 80 Hz afina voz grave");
  assert.ok(Math.abs(MIC_HIGHPASS_Q - Math.SQRT1_2) < 1e-9, "Butterworth (12 dB/oitava), sem pico de ressonância");
});

test("compressor suave e nivelador com reforço máximo de 6 dB", () => {
  assert.ok(MIC_COMPRESSOR.thresholdDb <= -20 && MIC_COMPRESSOR.thresholdDb >= -28);
  assert.ok(MIC_COMPRESSOR.ratio >= 2.5 && MIC_COMPRESSOR.ratio <= 3);
  assert.ok(MIC_COMPRESSOR.kneeDb >= 10 && MIC_COMPRESSOR.kneeDb <= 20);
  assert.ok(MIC_COMPRESSOR.attackS >= 0.005 && MIC_COMPRESSOR.attackS <= 0.01);
  assert.ok(MIC_COMPRESSOR.releaseS >= 0.15 && MIC_COMPRESSOR.releaseS <= 0.25);
  assert.ok(MIC_LEVELER_MAX_BOOST_DB <= 6, "reforço grande sobe o resíduo do supressor junto");
});

test("limitador é linear exato até -6 dBFS e nunca passa de 0 dBFS", () => {
  const curve = softLimiterCurve();
  assert.equal(MIC_LIMITER_THRESHOLD, 0.5);
  for (let index = 0; index < curve.length; index++) {
    const x = (index / (curve.length - 1)) * 2 - 1;
    if (Math.abs(x) <= MIC_LIMITER_THRESHOLD) assert.ok(Math.abs(curve[index] - x) < 1e-6, `não linear em ${x}`);
    assert.ok(Math.abs(curve[index]) < 1);
    if (index > 0) assert.ok(curve[index] > curve[index - 1], "a curva precisa ser monotônica");
  }
  assert.equal(curve[(curve.length - 1) / 2], 0);
});

test("o bitrate máximo de voz fica acima do padrão magro do navegador para soar mais cheio", () => {
  assert.ok(MIC_MAX_BITRATE_BPS >= 48000 && MIC_MAX_BITRATE_BPS <= 128000);
});

test("tuneOpusSdp adiciona FEC e bitrate numa linha fmtp existente sem pedir DTX nem duplicar outros parâmetros", () => {
  const sdp = [
    "v=0",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "a=rtpmap:111 opus/48000/2",
    "a=fmtp:111 minptime=10;stereo=1",
    "",
  ].join("\r\n");
  const patched = tuneOpusSdp(sdp);
  assert.ok(patched.includes(`a=fmtp:111 minptime=10;stereo=1;useinbandfec=1;maxaveragebitrate=${MIC_OPUS_AVERAGE_BITRATE_BPS};sprop-stereo=0\r\n`));
  // DTX saiu em 2026-10-28: com supressor + gate, toda pausa vira quase
  // silêncio e o VAD do Opus engolia o começo da fala seguinte.
  assert.doesNotMatch(patched, /usedtx=1/);
});

test("tuneOpusSdp não duplica useinbandfec e respeita parâmetros já presentes", () => {
  const sdp = ["a=rtpmap:111 opus/48000/2", "a=fmtp:111 minptime=10;useinbandfec=1;usedtx=0"].join("\r\n");
  const patched = tuneOpusSdp(sdp);
  assert.equal((patched.match(/useinbandfec=/g) ?? []).length, 1);
  assert.match(patched, /usedtx=0/);
});

test("tuneOpusSdp cria a linha fmtp quando o Opus não tem uma", () => {
  const sdp = ["a=rtpmap:111 opus/48000/2"].join("\r\n");
  const patched = tuneOpusSdp(sdp);
  assert.equal(patched, `a=rtpmap:111 opus/48000/2\r\na=fmtp:111 useinbandfec=1;maxaveragebitrate=${MIC_OPUS_AVERAGE_BITRATE_BPS};stereo=0;sprop-stereo=0`, "a linha rtpmap não pode ser partida ao meio");
  assert.doesNotMatch(patched, /usedtx/);
});

test("tuneOpusSdp devolve o SDP intacto quando não há Opus (nunca lança)", () => {
  const sdp = ["a=rtpmap:0 PCMU/8000", "a=fmtp:0 foo=1"].join("\r\n");
  assert.equal(tuneOpusSdp(sdp), sdp);
  assert.equal(tuneOpusSdp(""), "");
});

test("tuneOpusSdp nunca deixa o Opus limitado a banda larga, com DTX ou abaixo do bitrate alvo", () => {
  const sdp = [
    "m=audio 9 UDP/TLS/RTP/SAVPF 111 0",
    "a=rtpmap:111 opus/48000/2",
    "a=fmtp:111 minptime=10;maxplaybackrate=16000;sprop-maxcapturerate=16000;usedtx=1;maxaveragebitrate=20000",
    "a=rtpmap:0 PCMU/8000",
    "m=audio 9 UDP/TLS/RTP/SAVPF 109",
    "a=rtpmap:109 opus/48000/2",
    "a=fmtp:109 useinbandfec=1",
    "",
  ].join("\r\n");
  const patched = tuneOpusSdp(sdp);
  const line111 = patched.split("\r\n").find((line) => line.startsWith("a=fmtp:111 "));
  assert.equal(line111, `a=fmtp:111 minptime=10;maxplaybackrate=48000;sprop-maxcapturerate=48000;usedtx=0;maxaveragebitrate=${MIC_OPUS_AVERAGE_BITRATE_BPS};useinbandfec=1;stereo=0;sprop-stereo=0`);
  // Toda seção de áudio com Opus é ajustada, não só a primeira.
  assert.ok(patched.includes(`a=fmtp:109 useinbandfec=1;maxaveragebitrate=${MIC_OPUS_AVERAGE_BITRATE_BPS};stereo=0;sprop-stereo=0\r\n`));
  assert.ok(MIC_OPUS_AVERAGE_BITRATE_BPS >= 48000 && MIC_OPUS_AVERAGE_BITRATE_BPS <= MIC_MAX_BITRATE_BPS);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_VOICE_SETTINGS,
  MIC_COMPRESSOR,
  MIC_HIGHPASS_HZ,
  MIC_HIGHPASS_Q,
  MIC_COMPRESSOR_MAKEUP_DB,
  MIC_LEVELER_MAX_BOOST_DB,
  MIC_LIMITER_THRESHOLD,
  MIC_MAX_BITRATE_BPS,
  MIC_OPUS_AVERAGE_BITRATE_BPS,
  NOISE_SUPPRESSION_DESCRIPTIONS,
  NOISE_SUPPRESSION_LABELS,
  NOISE_SUPPRESSION_ORDER,
  NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB,
  VOICE_ACTIVITY,
  VOICE_SETTINGS_VERSION,
  VOICE_VAD_FLOOR_DB,
  VOICE_VAD_LOOKAHEAD_FRAMES,
  dryMixGain,
  neuralSuppressorFor,
  voiceRnnoiseParams,
  normalizeVoiceSettings,
  softLimiterCurve,
  nativeMicProcessing,
  tuneOpusSdp,
  usesRnnoise,
  voiceVadGateParams,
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

// v3 (2026-10-30): o padrão de fábrica é o "Forte" e o "Moderado" salvo antes
// da v3 (o padrão herdado) migra uma vez; "Moderado" salvo já na v3 fica.
test("padrão de fábrica é o Forte e a migração → v3 só mexe no Moderado herdado", () => {
  assert.equal(DEFAULT_VOICE_SETTINGS.noiseSuppression, "strong");
  assert.equal(DEFAULT_VOICE_SETTINGS.version, VOICE_SETTINGS_VERSION);
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "balanced" }).noiseSuppression, "strong");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "balanced", version: 2 }).noiseSuppression, "strong");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "balanced", version: VOICE_SETTINGS_VERSION }).noiseSuppression, "balanced");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "strong", version: 1 }).noiseSuppression, "strong");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "light" }).noiseSuppression, "light");
  assert.equal(normalizeVoiceSettings({ noiseSuppression: "light" }).version, VOICE_SETTINGS_VERSION, "o que volta a ser salvo já sai na versão atual");
  const migrated = normalizeVoiceSettings({ noiseSuppression: "strong", echoCancellation: false, autoGainControl: false, noiseGate: "medium" });
  assert.deepEqual(normalizeVoiceSettings(JSON.parse(JSON.stringify(migrated))), migrated, "a migração é idempotente");
});

test("cada perfil ativa somente o processamento esperado", () => {
  assert.equal(usesRnnoise("light"), false);
  assert.equal(usesRnnoise("balanced"), true);
  assert.equal(usesRnnoise("strong"), true);
  // "Desligado" = só o filtro nativo do navegador; o AGC nativo segue a
  // escolha do usuário (a cadeia própria do "Desligado" não tem nivelador).
  assert.deepEqual(nativeMicProcessing({ noiseSuppression: "light", autoGainControl: true }), { noiseSuppression: true, autoGainControl: true });
  assert.deepEqual(nativeMicProcessing({ noiseSuppression: "light", autoGainControl: false }), { noiseSuppression: true, autoGainControl: false });
  // Nunca dois supressores em série (o artigo de referência e o bug de voz
  // robótica/picotada): com supressor neural, o nativo (e o AGC nativo) ficam desligados.
  for (const profile of ["balanced", "strong"]) assert.deepEqual(nativeMicProcessing({ noiseSuppression: profile, autoGainControl: true }), { noiseSuppression: false, autoGainControl: false });
  // Cadeia própria falhou: o nativo entra no lugar do RNNoise.
  assert.deepEqual(nativeMicProcessing({ noiseSuppression: "strong", autoGainControl: true }, true), { noiseSuppression: true, autoGainControl: true });
  assert.deepEqual(nativeMicProcessing({ noiseSuppression: "light", autoGainControl: false }, true), { noiseSuppression: true, autoGainControl: false });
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
  assert.deepEqual(labels, ["Desligado", "Moderado", "Forte"]);
});

// O "Forte" roda no navegador (o round-trip pro servidor com DeepFilterNet
// saiu por inteiro). Desde a v2 ele não é mais o GTCRN e a descrição não
// pode prometer voz abafada nem servidor.
test("a descrição do perfil Forte fala do supressor local, não de servidor nem de voz abafada", () => {
  const description = NOISE_SUPPRESSION_DESCRIPTIONS.strong;
  assert.doesNotMatch(description, /GTCRN|abafad/i);
  assert.match(description, /no seu dispositivo/);
  assert.doesNotMatch(description, /servidor/i);
  assert.match(NOISE_SUPPRESSION_DESCRIPTIONS.balanced, /RNNoise/);
  assert.equal(NOISE_SUPPRESSION_LABELS.strong, "Forte");
});

// Rodada 3 (2026-10-28, medida em scripts/voice-bench.mjs): o gate de
// energia depois do RNNoise saiu; o que fecha entre as falas é o VAD do
// próprio RNNoise, dentro do worklet do supressor.
test("gate por VAD: sem gate no Desligado, raso no Padrão, pela sensibilidade no Forte, nunca mudo", () => {
  assert.equal(voiceVadGateParams("light", "aggressive"), null);
  const floorDb = (gate) => 20 * Math.log10(gate.floor);
  assert.ok(Math.abs(floorDb(voiceVadGateParams("balanced", "aggressive")) - VOICE_VAD_FLOOR_DB.balanced) < 1e-9, "o Padrão ignora a sensibilidade guardada");
  assert.ok(VOICE_VAD_FLOOR_DB.balanced >= -12, "o Padrão é o modo natural: piso raso");
  assert.ok(VOICE_VAD_FLOOR_DB.strong.gentle > VOICE_VAD_FLOOR_DB.strong.medium && VOICE_VAD_FLOOR_DB.strong.medium > VOICE_VAD_FLOOR_DB.strong.aggressive);
  for (const profile of ["balanced", "strong"]) {
    for (const level of ["gentle", "medium", "aggressive"]) {
      const gate = voiceVadGateParams(profile, level);
      assert.ok(gate.floor > 0, "piso 0 vira silêncio digital entre frases");
      assert.ok(gate.attackMs <= 10, "ataque lento come a primeira sílaba");
      assert.ok(gate.releaseMs >= 80 && gate.releaseMs <= 300);
    }
  }
});

test("detector de voz: hold que segura a pausa entre palavras e abertura por fricativa sem abrir em clique", () => {
  assert.ok(VOICE_ACTIVITY.holdMs >= 250, "hold curto fecha o gate entre palavras (medido: 200 ms já corta)");
  assert.ok(VOICE_ACTIVITY.closeProbability < VOICE_ACTIVITY.openProbability, "histerese no VAD");
  assert.ok(VOICE_ACTIVITY.softProbability < VOICE_ACTIVITY.closeProbability, "fricativa tem VAD baixo");
  assert.ok(VOICE_ACTIVITY.softConfirmFrames >= 2, "1 quadro abre em todo clique de teclado");
  // O lookahead entra na latência boca-ouvido.
  assert.ok(VOICE_VAD_LOOKAHEAD_FRAMES >= 1 && VOICE_VAD_LOOKAHEAD_FRAMES <= 2);
});

test("limite de atenuação: 18 dB no Padrão, mais fundo no Forte, nenhum no Desligado", () => {
  assert.equal(NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.light, null);
  assert.equal(NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.balanced, 18);
  assert.ok(NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.strong > NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.balanced);
});

test("parâmetros do processador por perfil: o Forte só muda o limite de atenuação e o piso do gate", () => {
  const balanced = voiceRnnoiseParams({ noiseSuppression: "balanced", noiseGate: "aggressive" });
  const strong = voiceRnnoiseParams({ noiseSuppression: "strong", noiseGate: "aggressive" });
  assert.equal(balanced.dryGain, dryMixGain("balanced"));
  assert.ok(Math.abs(20 * Math.log10(strong.dryGain) + NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB.strong) < 1e-9);
  assert.ok(strong.gate.floor < balanced.gate.floor);
  assert.equal(strong.vad, VOICE_ACTIVITY);
  assert.equal(strong.lookaheadFrames, VOICE_VAD_LOOKAHEAD_FRAMES);
  assert.equal(voiceRnnoiseParams({ noiseSuppression: "light", noiseGate: "aggressive" }).gate, null);
});

test("a cadeia do microfone é transparente: só um passa-altas suave de rumble", () => {
  assert.ok(MIC_HIGHPASS_HZ >= 70 && MIC_HIGHPASS_HZ <= 80, "passa-altas acima de 80 Hz afina voz grave");
  assert.ok(Math.abs(MIC_HIGHPASS_Q - Math.SQRT1_2) < 1e-9, "Butterworth (12 dB/oitava), sem pico de ressonância");
});

test("compressor suave, makeup automático compensado e nivelador com reforço limitado", () => {
  assert.ok(MIC_COMPRESSOR.thresholdDb <= -20 && MIC_COMPRESSOR.thresholdDb >= -28);
  assert.ok(MIC_COMPRESSOR.ratio >= 2.5 && MIC_COMPRESSOR.ratio <= 3);
  assert.ok(MIC_COMPRESSOR.kneeDb >= 10 && MIC_COMPRESSOR.kneeDb <= 20);
  assert.ok(MIC_COMPRESSOR.attackS >= 0.005 && MIC_COMPRESSOR.attackS <= 0.01);
  assert.ok(MIC_COMPRESSOR.releaseS >= 0.15 && MIC_COMPRESSOR.releaseS <= 0.25);
  // Makeup medido no Chromium pela bancada (npm run voice-bench imprime o valor).
  assert.ok(MIC_COMPRESSOR_MAKEUP_DB > 4 && MIC_COMPRESSOR_MAKEUP_DB < 6);
  // O nivelador fica ANTES do RNNoise e só mede com voz: o ruído que ele
  // sobe é suprimido depois. Ainda assim, limitado.
  assert.ok(MIC_LEVELER_MAX_BOOST_DB <= 12);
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

// Number(null) é 0: sem a chave salva, o ganho do microfone (e os volumes)
// nasciam zerados para todo mundo que nunca mexeu no controle.
test("volumes e ganho sem valor salvo não viram zero", async () => {
  const { readFile } = await import("node:fs/promises");
  const workspace = await readFile(new URL("../app/workspace-client.tsx", import.meta.url), "utf8");
  const room = await readFile(new URL("../app/room-client.tsx", import.meta.url), "utf8");
  for (const key of ["concord-mic-gain", "concord-master-volume"]) assert.ok(workspace.includes(`Number(localStorage.getItem("${key}") ?? Number.NaN)`), key);
  assert.ok(room.includes('Number(localStorage.getItem("concord-screen-volume") ?? Number.NaN)'));
  assert.ok(!Number.isFinite(Number(null ?? Number.NaN)));
});

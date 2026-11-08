import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_VOICE_SETTINGS,
  MIC_LIMITER_THRESHOLD,
  MIC_MAX_BITRATE_BPS,
  MIC_OPUS_AVERAGE_BITRATE_BPS,
  NOISE_GATE_SUPPRESSOR,
  NOISE_SUPPRESSOR_DESCRIPTIONS,
  NOISE_SUPPRESSOR_LABELS,
  NOISE_SUPPRESSOR_ORDER,
  NOISE_SUPPRESSOR_SHORT_LABELS,
  NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB,
  SUPPRESSOR_CROSSFADE_MS,
  INPUT_VOLUME_TIME_CONSTANT_S,
  VOICE_ACTIVITY,
  VOICE_PROCESSING_MODE_DESCRIPTIONS,
  VOICE_PROCESSING_MODE_LABELS,
  VOICE_PROCESSING_MODE_ORDER,
  VOICE_SETTINGS_VERSION,
  VOICE_VAD_FLOOR_DB,
  VOICE_VAD_LOOKAHEAD_FRAMES,
  chainRnnoiseParams,
  dryMixGain,
  isWorkletSuppressor,
  micProcessing,
  normalizeVoiceSettings,
  orderVoiceCodecs,
  sameCaptureProcessing,
  softLimiterCurve,
  supportedSuppressors,
  tuneOpusSdp,
  voiceVadGateParams,
} from "../frontend/app/voice-settings.ts";

test("padrões de fábrica: Voz, GTCRN, eco e AGC ligados, sensibilidade automática em 50", () => {
  assert.deepEqual(DEFAULT_VOICE_SETTINGS, { processingMode: "voice", suppressor: "gtcrn", echoCancellation: true, autoGainControl: true, autoSensitivity: true, sensitivity: 50, version: VOICE_SETTINGS_VERSION });
  assert.equal(VOICE_SETTINGS_VERSION, 5);
  assert.deepEqual(normalizeVoiceSettings(null), DEFAULT_VOICE_SETTINGS);
  assert.deepEqual(normalizeVoiceSettings("lixo"), DEFAULT_VOICE_SETTINGS);
});

test("normaliza preferências v5 incompletas ou inválidas", () => {
  const saved = { processingMode: "custom", suppressor: "speex", echoCancellation: false, autoGainControl: false, autoSensitivity: false, sensitivity: 72.4, version: 5 };
  assert.deepEqual(normalizeVoiceSettings(saved), { ...saved, sensitivity: 72 });
  assert.deepEqual(normalizeVoiceSettings({ processingMode: "karaokê", suppressor: "dfn3", sensitivity: 900, version: 5 }), { ...DEFAULT_VOICE_SETTINGS, sensitivity: 100 });
  assert.deepEqual(normalizeVoiceSettings(JSON.parse(JSON.stringify(normalizeVoiceSettings(saved)))), normalizeVoiceSettings(saved), "idempotente");
});

// v4 (2026-10-30): perfis Desligado/Moderado/Forte viram supressor escolhido;
// eco e AGC salvos são preservados.
test("migração dos perfis: Desligado → Desligado; Moderado/Forte → GTCRN; eco e AGC preservados", () => {
  for (const version of [undefined, 1, 2, 3]) {
    assert.equal(normalizeVoiceSettings({ noiseSuppression: "light", version }).suppressor, "off");
    assert.equal(normalizeVoiceSettings({ noiseSuppression: "balanced", version }).suppressor, "gtcrn");
    assert.equal(normalizeVoiceSettings({ noiseSuppression: "strong", noiseGate: "aggressive", version }).suppressor, "gtcrn");
  }
  const kept = normalizeVoiceSettings({ noiseSuppression: "strong", echoCancellation: true, autoGainControl: false, version: 3 });
  assert.equal(kept.processingMode, "voice");
  assert.equal(kept.autoGainControl, false);
  // eco desligado só existe no Personalizado: a migração leva para lá em vez de religar o eco
  const noEcho = normalizeVoiceSettings({ noiseSuppression: "balanced", echoCancellation: false, autoGainControl: true, version: 3 });
  assert.equal(noEcho.processingMode, "custom");
  assert.equal(noEcho.echoCancellation, false);
  assert.equal(micProcessing(noEcho).echoCancellation, false);
  assert.equal(kept.version, VOICE_SETTINGS_VERSION);
  assert.deepEqual(normalizeVoiceSettings(JSON.parse(JSON.stringify(kept))), kept, "a migração roda uma vez só");
});

// v5 (2026-10-31): o padrão passou de RNNoise para GTCRN.
test("migração v4 → v5: RNNoise (o padrão antigo) vira GTCRN; outras escolhas ficam", () => {
  const v4 = { processingMode: "voice", suppressor: "rnnoise", echoCancellation: true, autoGainControl: true, autoSensitivity: false, sensitivity: 63, version: 4 };
  assert.deepEqual(normalizeVoiceSettings(v4), { ...v4, suppressor: "gtcrn", version: 5 });
  assert.equal(normalizeVoiceSettings({ ...v4, suppressor: "speex" }).suppressor, "speex");
  assert.equal(normalizeVoiceSettings({ ...v4, suppressor: "rnnoise", version: 5 }).suppressor, "rnnoise", "quem escolhe RNNoise na v5 continua nele");
});

test("modos de processamento: Voz, Estúdio e Personalizado", () => {
  const base = { ...DEFAULT_VOICE_SETTINGS, echoCancellation: false, autoGainControl: false };
  // Voz: eco sempre ligado, AGC pela configuração, "speech", gate e supressor escolhido
  assert.deepEqual(micProcessing({ ...base, processingMode: "voice" }), { echoCancellation: true, autoGainControl: false, noiseSuppression: false, contentHint: "speech", suppressor: "gtcrn", gate: true });
  // Estúdio: tudo desligado e "music"
  assert.deepEqual(micProcessing({ ...DEFAULT_VOICE_SETTINGS, processingMode: "studio" }), { echoCancellation: false, autoGainControl: false, noiseSuppression: false, contentHint: "music", suppressor: "off", gate: false });
  // Personalizado: o usuário escolhe eco e AGC
  assert.equal(micProcessing({ ...base, processingMode: "custom" }).echoCancellation, false);
  assert.equal(micProcessing({ ...base, processingMode: "custom", echoCancellation: true, autoGainControl: true }).autoGainControl, true);
  assert.deepEqual(VOICE_PROCESSING_MODE_ORDER, ["voice", "studio", "custom"]);
  assert.deepEqual(VOICE_PROCESSING_MODE_ORDER.map((mode) => VOICE_PROCESSING_MODE_LABELS[mode]), ["Voz", "Estúdio", "Personalizado"]);
  for (const mode of VOICE_PROCESSING_MODE_ORDER) assert.ok(VOICE_PROCESSING_MODE_DESCRIPTIONS[mode]);
});

test("nunca dois supressores em série: o noiseSuppression nativo só com o Padrão do navegador ou no fallback", () => {
  for (const suppressor of NOISE_SUPPRESSOR_ORDER) {
    const processing = micProcessing({ ...DEFAULT_VOICE_SETTINGS, suppressor });
    assert.equal(processing.noiseSuppression, suppressor === "browser", suppressor);
    assert.equal(processing.suppressor, suppressor);
  }
  // o worklet escolhido falhou: o filtro do navegador entra no lugar
  for (const suppressor of ["gate", "speex", "rnnoise", "gtcrn"]) {
    const fallback = micProcessing({ ...DEFAULT_VOICE_SETTINGS, suppressor }, true);
    assert.equal(fallback.noiseSuppression, true);
    assert.equal(fallback.suppressor, "browser");
  }
  assert.equal(micProcessing({ ...DEFAULT_VOICE_SETTINGS, suppressor: "off" }, true).noiseSuppression, false, "Desligado continua desligado");
  assert.equal(micProcessing({ ...DEFAULT_VOICE_SETTINGS, processingMode: "studio" }, true).noiseSuppression, false, "Estúdio nunca liga nada");
});

test("troca ao vivo só quando as restrições de captura são as mesmas", () => {
  assert.equal(sameCaptureProcessing(DEFAULT_VOICE_SETTINGS, { ...DEFAULT_VOICE_SETTINGS, suppressor: "speex", autoSensitivity: false, sensitivity: 80 }), true);
  assert.equal(sameCaptureProcessing(DEFAULT_VOICE_SETTINGS, { ...DEFAULT_VOICE_SETTINGS, processingMode: "studio" }), false);
  assert.equal(sameCaptureProcessing(DEFAULT_VOICE_SETTINGS, { ...DEFAULT_VOICE_SETTINGS, autoGainControl: false }), false);
  // eco salvo como falso não muda nada no modo Voz (lá o eco é sempre ligado)
  assert.equal(sameCaptureProcessing(DEFAULT_VOICE_SETTINGS, { ...DEFAULT_VOICE_SETTINGS, echoCancellation: false }), true);
  assert.equal(sameCaptureProcessing({ ...DEFAULT_VOICE_SETTINGS, processingMode: "custom" }, { ...DEFAULT_VOICE_SETTINGS, processingMode: "custom", echoCancellation: false }), false);
});

test("seis supressores com rótulo e descrição em pt-BR; só os suportados aparecem", () => {
  assert.deepEqual(NOISE_SUPPRESSOR_ORDER, ["off", "browser", "gate", "speex", "rnnoise", "gtcrn"]);
  assert.deepEqual(NOISE_SUPPRESSOR_ORDER.map((kind) => NOISE_SUPPRESSOR_LABELS[kind]), ["Desligado", "Padrão do navegador", "Gate", "Speex", "RNNoise", "GTCRN"]);
  for (const kind of NOISE_SUPPRESSOR_ORDER) { assert.ok(NOISE_SUPPRESSOR_DESCRIPTIONS[kind]); assert.ok(NOISE_SUPPRESSOR_SHORT_LABELS[kind].length <= 10); }
  assert.match(NOISE_SUPPRESSOR_DESCRIPTIONS.rnnoise, /no seu dispositivo/);
  for (const description of Object.values(NOISE_SUPPRESSOR_DESCRIPTIONS)) assert.doesNotMatch(description, /servidor/i, "nada de áudio no servidor");
  assert.deepEqual(NOISE_SUPPRESSOR_ORDER.filter(isWorkletSuppressor), ["gate", "speex", "rnnoise", "gtcrn"]);
  assert.deepEqual(supportedSuppressors({ audioWorklet: true, wasmSimd: true, sampleRate48k: true }), NOISE_SUPPRESSOR_ORDER);
  assert.deepEqual(supportedSuppressors({ audioWorklet: true, wasmSimd: false, sampleRate48k: true }), ["off", "browser", "gate", "speex", "rnnoise"], "GTCRN exige WASM SIMD");
  assert.deepEqual(supportedSuppressors({ audioWorklet: true, wasmSimd: true, sampleRate48k: false }), ["off", "browser", "gate", "speex", "gtcrn"], "RNNoise exige 48 kHz");
  assert.deepEqual(supportedSuppressors({ audioWorklet: false, wasmSimd: true, sampleRate48k: true }), ["off", "browser"], "worklet exige AudioWorklet");
});

test("Gate do pacote, crossfade de 20 ms e volume com setTargetAtTime de 10 ms", () => {
  assert.deepEqual({ ...NOISE_GATE_SUPPRESSOR }, { openThresholdDb: -41.6, closeThresholdDb: -47.6, holdMs: 180 });
  assert.equal(SUPPRESSOR_CROSSFADE_MS, 20);
  assert.equal(INPUT_VOLUME_TIME_CONSTANT_S, 0.01);
});

test("RNNoise na cadeia v4: limite de 50 dB, sem gate interno nem lookahead (o gate de voz faz isso)", () => {
  const params = chainRnnoiseParams();
  assert.equal(params.gate, null);
  assert.equal(params.lookaheadFrames, 0);
  assert.equal(params.dryGain, dryMixGain("strong"));
  assert.equal(params.vad, VOICE_ACTIVITY);
});

test("RED antes do Opus quando existe; sem RED, o Opus primeiro e o resto na mesma ordem", () => {
  const codec = (mimeType) => ({ mimeType });
  const names = (list) => list.map((item) => item.mimeType);
  assert.deepEqual(names(orderVoiceCodecs([codec("audio/PCMU"), codec("audio/opus"), codec("audio/red"), codec("audio/G722")])), ["audio/red", "audio/opus", "audio/PCMU", "audio/G722"]);
  assert.deepEqual(names(orderVoiceCodecs([codec("audio/PCMU"), codec("audio/opus"), codec("audio/CN")])), ["audio/opus", "audio/PCMU", "audio/CN"]);
  // sem Opus não mexe (RED sem Opus não serve)
  assert.deepEqual(names(orderVoiceCodecs([codec("audio/red"), codec("audio/PCMU")])), ["audio/red", "audio/PCMU"]);
});

// O processador do RNNoise mantém os presets medidos na bancada (testados em
// tests/voice-rnnoise-worklet.test.mjs); a cadeia v4 usa o "strong" sem gate.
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
  // a leitura saiu do efeito de montagem para app/workspace-client/local-preferences.ts (comportamento em tests/local-preferences.test.mjs)
  const preferences = await readFile(new URL("../frontend/app/workspace-client/local-preferences.ts", import.meta.url), "utf8");
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  for (const key of ["MIC_GAIN_KEY", "MASTER_VOLUME_KEY"]) assert.ok(preferences.includes(`Number(read(storage, ${key}) ?? Number.NaN)`), key);
  assert.ok(room.includes('Number(localStorage.getItem("concord-screen-volume") ?? Number.NaN)'));
});

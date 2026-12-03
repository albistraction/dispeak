import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const source = (path) => readFile(new URL(path, root), "utf8");
const slice = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to));

// Microfone v4 (2026-10-30, comportamento do Fluxer reimplementado): modo de
// processamento + supressor escolhido + gate de atividade de voz próprio. A
// matemática é testada de verdade em tests/voice-activity.test.mjs,
// tests/voice-gate-worklet.test.mjs e tests/voice-settings.test.mjs; aqui
// ficam as garantias de ligação (o que está no componente e na cadeia).

test("o menu rápido e as configurações mostram só os supressores suportados, da mesma fonte", async () => {
  const workspace = await source("frontend/app/workspace-client.tsx");
  assert.match(workspace, /const \[suppressorOptions\] = useState<NoiseSuppressor\[\]>\(\(\) => typeof window === "undefined" \? NOISE_SUPPRESSOR_ORDER : supportedSuppressors\(detectSuppressorSupport\(\)\)\);/);
  assert.equal((workspace.match(/suppressorOptions\.map\(/g) ?? []).length, 2, "menu rápido e configurações completas");
  assert.equal((workspace.match(/role="radiogroup" aria-label="Supressor de ruído"/g) ?? []).length, 2);
  assert.match(workspace, /role="radiogroup" aria-label="Modo de processamento da voz"/);
  // O clique do menu rápido lê o supressor do dataset (não fecha sobre a
  // variável do laço numa função com efeitos — bug de análise do React Compiler).
  assert.match(workspace, /onClick=\{\(event\) => void setNoiseSuppressor\(event\.currentTarget\.dataset\.mode as NoiseSuppressor\)\}/);
  // Estúdio não tem supressor: os botões ficam desabilitados com a explicação
  assert.match(workspace, /No modo Estúdio o som vai sem processamento nenhum\./);
});

test("sensibilidade: interruptor automático, controle 0–100 e medidor ao vivo com o marcador do limiar", async () => {
  const workspace = await source("frontend/app/workspace-client.tsx");
  const room = await source("frontend/app/room-client.tsx");
  const types = await source("frontend/app/room-client/types.ts");
  assert.match(workspace, /Determinar sensibilidade automaticamente/);
  assert.match(workspace, /<Switch checked=\{settingsDraft\.autoSensitivity\} labelledBy="voice-auto-sensitivity-label"/);
  assert.match(workspace, /type="range" min=\{0\} max=\{100\} value=\{settingsDraft\.sensitivity\}/);
  assert.match(workspace, /role="meter" aria-label="Nível do microfone em relação à sensibilidade"/);
  assert.match(workspace, /setGateMeter\(level \? \{ level: gateThresholdToSensitivity\(level\.rms\) \} : null\);/);
  assert.match(workspace, /return \(\) => \{ active = false; window\.clearInterval\(timer\); setGateMeter\(null\); \};/);
  assert.match(types, /getVoiceGateLevel\(\): VoiceGateLevel \| null;/);
  assert.match(room, /onGateLevel: \(level\) => \{ voiceGateLevelRef\.current = level; \},/);
});

test("troca de supressor ou sensibilidade é ao vivo (crossfade), sem renegociar nem reabrir o microfone", async () => {
  const room = await source("frontend/app/room-client.tsx");
  const chain = await source("frontend/app/room-client/voice-chain.ts");
  const live = slice(room, "async function applyVoiceSettings(", "async function setNativeNoiseSuppression");
  assert.match(live, /!sameCaptureProcessing\(applied, settings\)\) return enableMic\(deviceId, settings, true\);/);
  assert.match(live, /handle\.chain\.configureGate\(settings\);/);
  assert.match(live, /await handle\.chain\.setSuppressor\(micProcessing\(settings\)\.suppressor\);/);
  assert.match(live, /await setNativeNoiseSuppression\(handle\.rawStream, active === "browser"\);/);
  assert.doesNotMatch(live, /renegotiatePeer|getUserMedia/);
  // crossfade linear de 20 ms entre o slot antigo e o novo, e reset do gate
  const setSuppressor = slice(chain, "async function setSuppressor(", "const first = await mountSlot");
  assert.match(setSuppressor, /end = now \+ SUPPRESSOR_CROSSFADE_MS \/ 1000;/);
  assert.match(setSuppressor, /previous\.fade\.gain\.linearRampToValueAtTime\(0, end\);/);
  assert.match(setSuppressor, /next\.fade\.gain\.linearRampToValueAtTime\(1, end\);/);
  assert.match(setSuppressor, /gateNode\.reset\(\);/);
  // reabrir o microfone (modo/eco/AGC) troca a faixa nos remetentes, sem renegociar
  const enableMicSource = slice(room, "async function enableMic(", "async function applyVoiceSettings(");
  assert.doesNotMatch(enableMicSource, /renegotiatePeer/);
  assert.match(enableMicSource, /await Promise\.all\(\[\.\.\.voiceMeshMicSendersRef\.current\.values\(\)\]\.map\(async \(sender\) => \{ await sender\.replaceTrack\(newTrack\); await tuneMicEncoding\(sender\); \}\)\);/);
  assert.match(enableMicSource, /newTrack\.enabled = nextSuppressor \? true : !micMutedRef\.current;/);
  assert.match(enableMicSource, /newTrack\.contentHint = processing\.contentHint;/);
});

test("cadeia: supressor → gate de atividade de voz → volume → soft clip, sem compressor nem nivelador", async () => {
  const chain = await source("frontend/app/room-client/voice-chain.ts");
  assert.doesNotMatch(chain, /createDynamicsCompressor|levelerTick|levelerGain|createBiquadFilter/, "compressor/nivelador/EQ eram suspeitos dos cortes");
  assert.match(chain, /source\.connect\(node\)\.connect\(fade\)\.connect\(gateNode\);/);
  assert.match(chain, /source\.connect\(fade\)\.connect\(gateNode\);/, "Desligado/Padrão do navegador: slot sem processamento");
  assert.match(chain, /gateNode\.connect\(inputGain\);/);
  assert.match(chain, /inputGain\.connect\(softClip\);/);
  assert.match(chain, /softClip\.curve = softLimiterCurve\(\);/);
  assert.match(chain, /inputGain\.gain\.setTargetAtTime\(value, context\.currentTime, INPUT_VOLUME_TIME_CONSTANT_S\)/);
  // Estúdio: só volume e soft clip
  assert.match(chain, /if \(!processing\.gate\) \{\s*\/\/ Estúdio[^\n]*\n\s*source\.connect\(inputGain\);/);
  const room = await source("frontend/app/room-client.tsx");
  assert.match(room, /voiceSuppressorRef\.current\?\.chain\.setInputVolume\(micGain\);/);
});

test("worklet que falha cai para o filtro do navegador sem derrubar a voz e não é tentado de novo", async () => {
  const chain = await source("frontend/app/room-client/voice-chain.ts");
  const room = await source("frontend/app/room-client.tsx");
  assert.match(chain, /if \(options\.isSuppressorBroken\?\.\(kind\)\) throw/);
  assert.match(chain, /node\.onprocessorerror = \(\) => fail\(kind\);/);
  assert.match(chain, /if \(current\?\.kind === kind\) void setSuppressor\("browser"\);/);
  assert.match(chain, /options\.onSuppressorError\?\.\(kind\);\s*return createSlot\("browser"\);/);
  const suppressorSource = slice(room, "async function createVoiceSuppressor", "function workletUrl");
  assert.match(suppressorSource, /isSuppressorBroken: \(kind\) => brokenNeuralSuppressorsRef\.current\.has\(kind\),/);
  assert.match(suppressorSource, /void setNativeNoiseSuppression\(rawStream, true\);/);
  // Sem AudioWorklet nenhum (o gate não montou): a faixa crua com o filtro do navegador.
  const enableMicSource = slice(room, "async function enableMic(", "async function applyVoiceSettings(");
  assert.match(enableMicSource, /nextSuppressor = await createVoiceSuppressor\(capturedStream, settings\);/);
  assert.match(enableMicSource, /audio: microphoneConstraints\(deviceId, settings, true\)/);
  assert.match(enableMicSource, /setVoiceSuppressionMode\("off"\)/);
  assert.match(enableMicSource, /Permissão do microfone negada ou dispositivo indisponível\./);
  assert.match(enableMicSource, /Não foi possível carregar a supressão de ruído neste navegador\. Usando o filtro nativo\./);
});

test("worklets e WASM da própria origem (nunca CDN); nomes dos processadores do pacote conferem com o dist", async () => {
  const room = await source("frontend/app/room-client.tsx");
  const chain = await source("frontend/app/room-client/voice-chain.ts");
  const loaders = slice(room, "async function loadSuppressorWasm", "function disposeVoiceSuppressor");
  for (const asset of ["rnnoise.wasm", "rnnoise_simd.wasm", "speex.wasm", "gtcrn.wasm", "noiseGateWorklet.js", "speexWorklet.js", "gtcrnWorklet.js"]) assert.ok(loaders.includes(`import("@sapphi-red/web-noise-suppressor/${asset}?url")`), asset);
  assert.doesNotMatch(loaders, /https?:\/\//, "o supressor não pode ser carregado de CDN");
  assert.equal((loaders.match(/if \(!WebAssembly\.validate\(wasmBinary\)\) throw/g) ?? []).length, 1);
  const dist = await source("frontend/node_modules/@sapphi-red/web-noise-suppressor/dist/index.js");
  for (const name of ["@sapphi-red/web-noise-suppressor/noise-gate", "@sapphi-red/web-noise-suppressor/speex", "@sapphi-red/web-noise-suppressor/gtcrn"]) {
    assert.ok(dist.includes(`"${name}"`), `o pacote não registra mais ${name}`);
    assert.ok(chain.includes(`"${name}"`));
  }
  assert.doesNotMatch(room + chain, /ScriptProcessorNode/);
  // o RNNoise roda no processador NOSSO (o do pacote descarta o VAD), sem gate interno
  assert.match(chain, /createVoiceRnnoiseNode\(context, \{ wasmBinary, \.\.\.chainRnnoiseParams\(\) \}\)/);
  assert.match(chain, /const loadOnce = async \(key: string, load: \(\) => Promise<void>\) =>/, "registrar o mesmo processador duas vezes no contexto lança");
});

test("mutar o microfone silencia só a contribuição do mic (micMuteGain), não a track inteira", async () => {
  const room = await source("frontend/app/room-client.tsx");
  const suppressorSource = slice(room, "async function createVoiceSuppressor", "function workletUrl");
  assert.match(suppressorSource, /micMuteGain = context\.createGain\(\);/);
  assert.match(suppressorSource, /micMuteGain\.gain\.value = micMutedRef\.current \? 0 : 1;/);
  assert.match(suppressorSource, /chain\.output\.connect\(micMuteGain\)\.connect\(destination\);/);
  const chain = await source("frontend/app/room-client/voice-chain.ts");
  assert.equal((chain.match(/output: softClip/g) ?? []).length, 2, "Estúdio e Voz terminam no soft clip");
  const muteSource = slice(room, "function setMicrophoneMuted", "function mediaTitle");
  assert.match(muteSource, /suppressor\.micMuteGain\.gain\.setTargetAtTime\(muted \? 0 : 1, suppressor\.context\.currentTime, 0\.01\);/);
  assert.match(muteSource, /micStreamRef\.current\?\.getAudioTracks\(\)\.forEach\(\(track\) => \{ track\.enabled = !muted; \}\);/);
});

test("preserva o volume de entrada (dispeak-mic-gain) ao recriar a cadeia", async () => {
  const room = await source("frontend/app/room-client.tsx");
  const suppressorSource = slice(room, "async function createVoiceSuppressor", "function workletUrl");
  assert.match(suppressorSource, /inputGain: micGainRef\.current,/);
  const chain = await source("frontend/app/room-client/voice-chain.ts");
  assert.match(chain, /inputGain\.gain\.value = options\.inputGain;/);
});

test("nenhum áudio vai para o backend: o round-trip de aprimoramento (DeepFilterNet) saiu por inteiro", async () => {
  const { readdir } = await import("node:fs/promises");
  const room = await source("frontend/app/room-client.tsx");
  const chain = await source("frontend/app/room-client/voice-chain.ts");
  const backendFiles = (await readdir(new URL("backend/", root), { recursive: true })).map((name) => name.replaceAll("\\", "/")).filter((name) => !/^(bin|obj)\//.test(name));
  const program = (await Promise.all(backendFiles.filter((name) => name.endsWith(".cs")).map((name) => source(`backend/${name}`)))).join("\n");
  const csproj = await source("backend/Circulo.Api.csproj");
  for (const text of [room, chain]) assert.doesNotMatch(text, /voice-enhance|VoiceEnhance|CLOUD_VOICE_ENHANCE|insertCloudEnhance|cloudEnhance/);
  assert.doesNotMatch(program, /voice-enhance|VoiceEnhance/);
  assert.doesNotMatch(csproj, /OnnxRuntime|VoiceEnhanceModels/);
  assert.equal(backendFiles.some((name) => /(^|\/)VoiceEnhance/.test(name)), false);
  assert.equal((await readdir(new URL("frontend/app/room-client/", root))).some((name) => /^voice-enhance/.test(name)), false);
});

test("anel de fala calculado localmente pelo áudio: o que sai do meu microfone e o que chega de cada pessoa", async () => {
  const room = await source("frontend/app/room-client.tsx");
  const enableMicSource = slice(room, "async function enableMic(", "async function applyVoiceSettings(");
  assert.match(enableMicSource, /attachSpeakingProbe\("local", nextSuppressor\?\.monitorStream \?\? outgoingStream\);/, "o local mede o que sai DEPOIS do gate");
  assert.match(room, /attachSpeakingProbe\(targetSessionId, stream\);/, "o remoto mede o áudio recebido");
  const probes = slice(room, "function attachSpeakingProbe", "function setMicrophoneMuted");
  assert.match(probes, /analyser\.fftSize = SPEAKING_ANALYSER\.fftSize;/);
  assert.match(probes, /analyser\.smoothingTimeConstant = SPEAKING_ANALYSER\.smoothingTimeConstant;/);
  assert.match(probes, /window\.setInterval\(tickSpeaking, SPEAKING_ANALYSER\.pollMs\)/);
  assert.match(probes, /if \(probe\.analyser\.context\.state === "running"\) \{ probe\.analyser\.getFloatTimeDomainData\(probe\.samples\); rms = timeDomainRms\(probe\.samples\); \}/, "contexto suspenso = 0");
  assert.match(probes, /probe\.state = stepSpeaking\(probe\.state, rms, threshold, elapsedMs\);/);
  assert.match(probes, /const speaking = probe\.state\.speaking && !\(local \? micMutedRef\.current : peer\?\.muted \|\| peer\?\.outputMuted\);/, "mutado/ensurdecido nunca acende");
  assert.match(probes, /const step = stepPlaybackBoost\(probe\.boost, \{ speaking, rms, threshold, elapsedMs \}\);/);
  // o volume por pessoa continua valendo: o reforço multiplica
  assert.match(room, /return Math\.min\(1, effectiveVolume\(voicePeerInfoBySessionRef\.current\.get\(sessionId\)\?\.userId \?\? ""\) \* \(playbackBoostRef\.current\.get\(sessionId\) \?\? 1\)\);/);
  // quem sai da chamada/da malha leva o detector junto
  assert.match(slice(room, "function removeVoicePeer", "function cancelSfuRecovery"), /detachSpeakingProbe\(sessionId\);/);
  assert.match(slice(room, "function leaveVoice", "function changeMessage"), /detachAllSpeakingProbes\(\);/);
});

test("o medidor do teste continua no sinal cru, em setInterval (presença em segundo plano), e o nível enviado segue o anel", async () => {
  const room = await source("frontend/app/room-client.tsx");
  const meterSource = slice(room, "function startMicrophoneMeter", "function stopMicrophoneMeter");
  assert.match(meterSource, /window\.setInterval\(update, 80\)/);
  assert.doesNotMatch(meterSource, /requestAnimationFrame/);
  assert.match(meterSource, /timestamp - lastActivitySentRef\.current > 80/, "presença é agregada/limitada, não enviada por amostra de áudio");
  // quem está fora da chamada vê o anel pelo nível (> 8): segue o detector local
  assert.match(meterSource, /const visibleLevel = micMutedRef\.current \? 0 : localSpeakingRef\.current \? Math\.max\(9, level\) : Math\.min\(8, level\);/);
});

test("libera todos os nós de áudio, tracks, worklets e o AudioContext ao trocar/encerrar a cadeia", async () => {
  const room = await source("frontend/app/room-client.tsx");
  const disposeSource = slice(room, "function disposeVoiceSuppressor", "function startMicrophoneMeter");
  assert.match(disposeSource, /handle\.chain\.disconnect\(\);/);
  assert.match(disposeSource, /outputStream\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(disposeSource, /rawStream\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(disposeSource, /void handle\.context\.close\(\)/);
  const chain = await source("frontend/app/room-client/voice-chain.ts");
  assert.match(chain, /const disconnect = \(\) => \{ disposed = true; current\?\.release\(\); current = null; gate\?\.dispose\(\); nodes\.forEach\(\(node\) => node\.disconnect\(\)\); \};/);
});

test("o teste de microfone deixa ouvir a própria voz processada com aviso de fone e libera o áudio ao fechar", async () => {
  const workspace = await source("frontend/app/workspace-client.tsx");
  const roomTypes = await source("frontend/app/room-client/types.ts");
  assert.match(roomTypes, /getMicMonitorStream\(\): MediaStream \| null;/);
  const room = await source("frontend/app/room-client.tsx");
  assert.match(room, /chain\.output\.connect\(monitorDestination\);/);
  assert.match(room, /getMicMonitorStream: \(\) => voiceSuppressorRef\.current\?\.monitorStream \?\? micStreamRef\.current \?\? null,/);
  assert.match(workspace, /if \(micTestActiveRef\.current\) setLocalVoiceLevel\(rawLevel\);/);
  assert.match(workspace, /Ouvir minha voz processada/);
  assert.match(workspace, /Use fones de ouvido: ouvir pela caixa de som pode causar eco\./);
  const monitorEffect = workspace.slice(workspace.indexOf("const audio = micMonitorAudioRef.current;") - 40, workspace.indexOf("const audio = micMonitorAudioRef.current;") + 700);
  assert.match(monitorEffect, /audio\.pause\(\); audio\.srcObject = null;/);
  assert.match(workspace, /setMicTestActive\(false\); setMicListenEnabled\(false\); setLocalVoiceLevel\(0\);/);
});

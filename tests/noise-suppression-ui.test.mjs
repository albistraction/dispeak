import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

// Cobre a interface de 3 modos (Desligado/Padrão/Forte) e as garantias da
// pipeline de microfone (RNNoise em AudioWorklet/WASM) que o restante da
// suíte legada (tests/rendered-html.test.mjs) não trava mais isoladamente —
// ver docs/agent-index/media-and-webrtc.md e .claude/docs/arquitetura.md.

test("expõe os três modos de supressão (Desligado/Padrão/Forte) no menu rápido e nas configurações", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const voiceSettings = await readFile(new URL("app/voice-settings.ts", root), "utf8");

  assert.match(voiceSettings, /NOISE_SUPPRESSION_ORDER: NoiseSuppressionProfile\[\] = \["light", "balanced", "strong"\]/);
  assert.match(voiceSettings, /light: "Desligado"/);
  assert.match(voiceSettings, /balanced: "Padrão"/);
  assert.match(voiceSettings, /strong: "Forte"/);

  // As duas superfícies (menu rápido do dock e aba "Voz e vídeo" das
  // configurações) usam a mesma fonte de rótulos/ordem — nunca uma lista
  // duplicada e possivelmente divergente.
  const occurrences = workspace.match(/NOISE_SUPPRESSION_ORDER\.map\(/g) ?? [];
  assert.equal(occurrences.length, 2, "o seletor de 3 modos precisa existir no menu rápido e nas configurações completas");
  assert.match(workspace, /role="radiogroup" aria-label="Nível de supressão de ruído"/);

  // O clique no menu rápido não pode fechar sobre a variável do laço do
  // .map() diretamente numa chamada a uma função com efeitos colaterais
  // (setVoiceSettings/localStorage/replaceTrack) — isso reintroduz um bug
  // de análise do React Compiler nesta base de código (arquivo mega-componente)
  // que gera falsos positivos de pureza/refs em outros pontos do arquivo.
  // dataset.mode evita capturar `mode` no fechamento.
  assert.match(workspace, /onClick=\{\(event\) => void setNoiseSuppressionMode\(event\.currentTarget\.dataset\.mode as NoiseSuppressionProfile\)\}/);
});

test("troca de modo de supressão nunca renegocia nem cria um segundo pipeline", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const enableMicSource = room.slice(room.indexOf("async function enableMic("), room.indexOf("function activePlayerElement"));

  assert.doesNotMatch(enableMicSource, /renegotiatePeer/, "trocar de perfil de supressão não pode disparar renegociação WebRTC");
  // Uma única faixa processada é criada e reaproveitada em TODOS os
  // remetentes já existentes (nunca uma faixa por peer).
  assert.match(enableMicSource, /await Promise\.all\(\[\.\.\.voiceMeshMicSendersRef\.current\.values\(\)\]\.map\(async \(sender\) => \{ await sender\.replaceTrack\(newTrack\); await tuneMicEncoding\(sender\); \}\)\);/);
  // Mudo e ganho sobrevivem à troca de pipeline. Com grafo Web Audio (há
  // suppressor), a track fica sempre "enabled" — o mute real é o
  // micMuteGain criado dentro de createVoiceSuppressor (ver teste próprio
  // abaixo), não track.enabled; só no fallback nativo (sem suppressor,
  // sem gain pra mutar) é que track.enabled ainda reflete o mudo.
  assert.match(enableMicSource, /newTrack\.enabled = nextSuppressor \? true : !micMutedRef\.current;/);
});

test("mutar o microfone silencia só a contribuição do mic (micMuteGain), não a track inteira", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const suppressorSource = room.slice(room.indexOf("async function createVoiceSuppressor"), room.indexOf("function workletUrl"));
  assert.match(suppressorSource, /micMuteGain = context\.createGain\(\);/);
  assert.match(suppressorSource, /micMuteGain\.gain\.value = micMutedRef\.current \? 0 : 1;/);
  // O gain de mute tem que estar ENTRE o fim da cadeia (o limiter, em todos
  // os perfis — ver buildVoiceChain) e o destino final, nunca bypassado.
  assert.match(suppressorSource, /chain\.output\.connect\(micMuteGain\)\.connect\(destination\);/);
  const chain = await readFile(new URL("app/room-client/voice-chain.ts", root), "utf8");
  assert.equal((chain.match(/output: limiter/g) ?? []).length, 2, "os dois retornos (Desligado e com supressor) terminam no limiter");

  const muteSource = room.slice(room.indexOf("function setMicrophoneMuted"), room.indexOf("function mediaTitle"));
  assert.match(muteSource, /suppressor\.micMuteGain\.gain\.setTargetAtTime\(muted \? 0 : 1, suppressor\.context\.currentTime, 0\.01\);/);
  // Fallback nativo (sem suppressor/sem gain) continua mutando pela track —
  // é o único caminho possível ali.
  assert.match(muteSource, /micStreamRef\.current\?\.getAudioTracks\(\)\.forEach\(\(track\) => \{ track\.enabled = !muted; \}\);/);
});

test("preserva o ganho de entrada configurado pelo usuário ao recriar o supressor", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const suppressorSource = room.slice(room.indexOf("async function createVoiceSuppressor"), room.indexOf("function workletUrl"));
  assert.match(suppressorSource, /inputGain: micGainRef\.current,/);
  const chain = await readFile(new URL("app/room-client/voice-chain.ts", root), "utf8");
  assert.match(chain, /inputGain\.gain\.value = options\.inputGain;/);
  assert.match(room, /voiceSuppressorRef\.current\.chain\.inputGain\.gain\.value = micGain;/);
});

test("falha do AudioWorklet/WASM cai de volta para o stream nativo sem derrubar a chamada", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const enableMicSource = room.slice(room.indexOf("async function enableMic("), room.indexOf("function activePlayerElement"));

  // createVoiceSuppressor (que carrega o worklet/WASM do RNNoise) roda dentro
  // de um try/catch interno: qualquer falha (AudioWorklet indisponível, WASM
  // não carrega, SIMD ausente) recaptura getUserMedia só com o processamento
  // nativo do navegador — nunca deixa o usuário sem microfone.
  const innerTry = enableMicSource.slice(enableMicSource.indexOf("let outgoingStream = capturedStream;"), enableMicSource.indexOf("const newTrack = outgoingStream"));
  assert.match(innerTry, /nextSuppressor = await createVoiceSuppressor\(capturedStream, settings\);/);
  assert.match(innerTry, /\} catch \{/);
  assert.match(innerTry, /audio: microphoneConstraints\(deviceId, settings, true\)/, "fallback deve reforçar o processamento nativo (fallbackToNativeOnly)");
  assert.match(innerTry, /setVoiceSuppressionMode\("browser"\)/);

  // E uma falha em QUALQUER etapa (inclusive fora do bloco acima) restaura
  // a UI para um estado seguro em vez de travar sem microfone.
  assert.match(enableMicSource, /setVoiceSuppressionMode\("off"\)/);
  assert.match(enableMicSource, /Permissão do microfone negada ou dispositivo indisponível\./);
});

test("usa AudioWorklet (nunca ScriptProcessorNode, obsoleto/thread principal) para o RNNoise", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const chain = await readFile(new URL("app/room-client/voice-chain.ts", root), "utf8");
  const worklet = await readFile(new URL("app/room-client/voice-rnnoise-worklet.ts", root), "utf8");
  assert.doesNotMatch(room + chain, /ScriptProcessorNode/);
  assert.match(worklet, /context\.audioWorklet\.addModule/);
  // Processador próprio (rodada 3, 2026-10-28): o do pacote descartava o VAD.
  assert.match(chain, /createVoiceRnnoiseNode\(context, \{ wasmBinary,/);
  assert.doesNotMatch(room + chain, /RnnoiseWorkletNode|rnnoiseWorklet\.js/);
  // GTCRN saiu (2026-10-28): roda a 16 kHz por dentro, voz abafada.
  assert.doesNotMatch(room + chain, /GtcrnWorkletNode|gtcrn/i);
});

test("supressão neural roda no cliente, antes do Opus: RNNoise de banda cheia nos dois perfis, assets da própria origem", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const nodeSource = room.slice(room.indexOf("async function loadRnnoiseWasm"), room.indexOf("function disposeVoiceSuppressor"));
  // WASM via `?url` do Vite (servido pela própria origem), nunca CDN.
  assert.match(nodeSource, /import\("@sapphi-red\/web-noise-suppressor\/rnnoise\.wasm\?url"\)/);
  assert.match(nodeSource, /import\("@sapphi-red\/web-noise-suppressor\/rnnoise_simd\.wasm\?url"\)/);
  assert.doesNotMatch(nodeSource, /https?:\/\//, "o supressor não pode ser carregado de CDN");
  // Se o WASM falhar dentro do worklet o processador emite silêncio —
  // validar antes é o que garante a queda pro fallback.
  assert.equal((nodeSource.match(/if \(!WebAssembly\.validate\(wasmBinary\)\) throw/g) ?? []).length, 1);

  const suppressorSource = room.slice(room.indexOf("async function createVoiceSuppressor"), room.indexOf("function workletUrl"));
  const chain = await readFile(new URL("app/room-client/voice-chain.ts", root), "utf8");
  assert.match(suppressorSource, /isSuppressorBroken: \(kind\) => brokenNeuralSuppressorsRef\.current\.has\(kind\),/);
  assert.match(chain, /if \(options\.isSuppressorBroken\?\.\(neural\)\) throw/);
  assert.match(chain, /suppressor\.onprocessorerror = \(\) => options\.onSuppressorError\?\.\(runningKind\);/);
  assert.match(suppressorSource, /onSuppressorError: \(kind\) => \{/);
  // Rebuild após travar mantém o MESMO microfone (não cai pro dispositivo padrão).
  assert.match(suppressorSource, /void enableMic\(rawStream\.getAudioTracks\(\)\[0\]\?\.getSettings\(\)\.deviceId, voiceSettingsRef\.current, true\);/);

  const enableMicSource = room.slice(room.indexOf("async function enableMic("), room.indexOf("function activePlayerElement"));
  assert.match(enableMicSource, /Não foi possível carregar a supressão de ruído neste navegador\. Usando o filtro nativo\./);
  assert.doesNotMatch(enableMicSource, /GTCRN/);
});

test("limite de atenuação e gate por VAD vivem no processador do RNNoise, com os parâmetros do perfil", async () => {
  const chain = await readFile(new URL("app/room-client/voice-chain.ts", root), "utf8");
  assert.match(chain, /dryGain: dryMixGain\(settings\.noiseSuppression\) \?\? 0, vad: VOICE_ACTIVITY, gate: voiceVadGateParams\(settings\.noiseSuppression, settings\.noiseGate\), lookaheadFrames: VOICE_VAD_LOOKAHEAD_FRAMES/);
  // O gate de energia depois do compressor saiu (cortava a voz) e o dry-mix
  // num segundo worklet também (o alinhamento agora é por construção).
  assert.doesNotMatch(chain, /createVoiceGateNode|createVoiceDryMixNode|RNNOISE_LATENCY_SAMPLES/);
  // O compressor não sobe mais o ruído: o makeup automático é desfeito.
  assert.match(chain, /makeup\.gain\.value = Math\.pow\(10, -MIC_COMPRESSOR_MAKEUP_DB \/ 20\);/);
  assert.match(chain, /chainEnd\.connect\(compressor\)\.connect\(makeup\)\.connect\(limiter\);/);
  assert.match(chain, /const disconnect = \(\) => \{ suppressor\?\.destroy\(\); nodes\.forEach\(\(node\) => node\.disconnect\(\)\); listeners\.clear\(\); \};/);
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  assert.match(room.slice(room.indexOf("function disposeVoiceSuppressor"), room.indexOf("function startMicrophoneMeter")), /handle\.chain\.disconnect\(\);/);
});

test("o round-trip de aprimoramento no servidor fica desligado por padrão (o Forte é local)", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  assert.match(room, /const CLOUD_VOICE_ENHANCE_ENABLED = false;/);
  // O código do round-trip continua lá, só atrás do flag.
  assert.match(room, /if \(!CLOUD_VOICE_ENHANCE_ENABLED \|\| settings\.noiseSuppression !== "strong"/);
});

test("Desligado é só o filtro nativo (cadeia própria mínima) e o nivelador só mede com voz (VAD do RNNoise)", async () => {
  const chain = await readFile(new URL("app/room-client/voice-chain.ts", root), "utf8");
  // "light": só ganho de entrada → limitador. Nada de passa-altas, compressor ou nivelador.
  assert.match(chain, /if \(!neural\) \{\s*inputGain\.connect\(limiter\);\s*return \{ inputGain, limiter, output: limiter,/);
  assert.match(chain, /let speaking = !suppressor;\s*listeners\.add\(\(value\) => \{ speaking = value; \}\);/);
  assert.match(chain, /levelerTick = \(\) => \{\s*if \(!speaking\) return;/);
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  assert.match(room, /\.\.\.nativeMicProcessing\(settings, fallbackToNativeOnly\),/);
  assert.doesNotMatch(room, /gateAnalyser|gateTimer|loadVoiceGateWorkletModule/);
});

test("o medidor visual não roda a cada frame de áudio nem trava a UI por RNNoise, e continua transmitindo presença com a aba em segundo plano", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  // O grafo de áudio (AudioWorkletNode) processa fora da thread principal e
  // independe deste timer — só a UI (medidor/anel de presença) usa este
  // loop. Bug corrigido em 2026-10-14: com requestAnimationFrame, o
  // navegador pausa/quase zera o rAF em aba oculta/sem foco, e é esse loop
  // quem chama broadcastVoiceActivity — então a presença "quente" de quem
  // saía de foco da aba congelava pros outros participantes (reportado como
  // "o anel verde só aparece quando o outro está com a aba aberta"). Por
  // isso o loop usa setInterval, que continua rodando em segundo plano.
  const meterSource = room.slice(room.indexOf("function startMicrophoneMeter"), room.indexOf("function stopMicrophoneMeter"));
  assert.match(meterSource, /window\.setInterval\(update, 80\)/);
  assert.doesNotMatch(meterSource, /requestAnimationFrame/);
  assert.match(meterSource, /timestamp - lastActivitySentRef\.current > 80/, "presença é agregada/limitada, não enviada por amostra de áudio");
});

test("libera todos os nós de áudio, tracks, workletnode e o AudioContext ao trocar/encerrar o supressor", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const disposeSource = room.slice(room.indexOf("function disposeVoiceSuppressor"), room.indexOf("function startMicrophoneMeter"));
  assert.match(disposeSource, /outputStream\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(disposeSource, /rawStream\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(disposeSource, /void handle\.context\.close\(\)/);
});

test("o aprimoramento de voz no servidor só é tentado no perfil Forte, nunca em Padrão/Desligado", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const suppressorSource = room.slice(room.indexOf("async function createVoiceSuppressor"), room.indexOf("function workletUrl"));
  // A tentativa de round-trip fica dentro do mesmo bloco condicionado a
  // usesRnnoise(settings.noiseSuppression), mas com uma guarda adicional e
  // explícita por settings.noiseSuppression === "strong" — nunca em
  // "balanced"/"light".
  // CLOUD_VOICE_ENHANCE_ENABLED (room-client.tsx) é um kill switch de
  // emergência pro round-trip — ligado desde que o desempenho do backend
  // foi corrigido em 2026-10-14 (FFT própria + ONNX single-threaded, ver
  // arquitetura.md); a guarda abaixo continua existindo no código, só
  // precedida por esse flag.
  const cloudAttempt = suppressorSource.slice(suppressorSource.indexOf('|| settings.noiseSuppression !== "strong" || voiceEnhanceDegradedRef.current'), suppressorSource.indexOf("chain.output.connect(micMuteGain)"));
  assert.match(cloudAttempt, /new VoiceEnhanceConnection\(/);
  assert.match(cloudAttempt, /new AudioWorkletNode\(context, VOICE_ENHANCE_CAPTURE_WORKLET_NAME/);
  assert.match(cloudAttempt, /new AudioWorkletNode\(context, VOICE_ENHANCE_PLAYBACK_WORKLET_NAME/);
  // Falha na montagem do round-trip cai pro RNNoise local de sempre, sem
  // deixar nenhum dos três objetos pendurado.
  assert.match(cloudAttempt, /} catch \{\s*enhance\.connection\?\.close\(\);\s*enhance\.capture\?\.disconnect\(\);\s*enhance\.playback\?\.disconnect\(\);/);
});

test("degradar o round-trip de aprimoramento reconstrói a cadeia pelo caminho local, de forma permanente nesta chamada", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const suppressorSource = room.slice(room.indexOf("async function createVoiceSuppressor"), room.indexOf("function workletUrl"));
  assert.match(suppressorSource, /connection\.onDegraded\(\(\) => \{/);
  assert.match(suppressorSource, /voiceEnhanceDegradedRef\.current = true;/);
  assert.match(suppressorSource, /void enableMic\(undefined, voiceSettingsRef\.current, true\);/);
});

test("fechar/trocar o supressor encerra o WebSocket de aprimoramento e os dois worklet nodes simetricamente ao RNNoise", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  const disposeSource = room.slice(room.indexOf("function disposeVoiceSuppressor"), room.indexOf("function startMicrophoneMeter"));
  assert.match(disposeSource, /handle\.enhanceConnection\?\.close\(\);/);
  assert.match(disposeSource, /handle\.enhanceCaptureNode\?\.disconnect\(\);/);
  assert.match(disposeSource, /handle\.enhancePlaybackNode\?\.disconnect\(\);/);
});

test("a saída da sala/troca de canal reseta a degradação permanente — a próxima chamada tem uma chance nova de usar o servidor", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  assert.match(room, /function leaveVoice\(\) \{\s*voiceEnhanceDegradedRef\.current = false;/);
  assert.match(room, /localSessionIdRef\.current = "";\s*voiceEnhanceDegradedRef\.current = false;/);
});

test("o teste de microfone deixa ouvir a própria voz processada com aviso de fone e libera o áudio ao fechar", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const roomTypes = await readFile(new URL("app/room-client/types.ts", root), "utf8");

  assert.match(roomTypes, /getMicMonitorStream\(\): MediaStream \| null;/);
  // o retorno sai antes do mudo do microfone: dá para se ouvir mutado, como no Discord
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");
  assert.match(room, /chain\.output\.connect\(monitorDestination\);/);
  assert.match(room, /getMicMonitorStream: \(\) => voiceSuppressorRef\.current\?\.monitorStream \?\? micStreamRef\.current \?\? null,/);
  // o medidor do teste lê o estado por ref (o RoomClient guarda o callback antigo) e mostra o nível mesmo mutado
  assert.match(workspace, /if \(micTestActiveRef\.current\) setLocalVoiceLevel\(rawLevel\);/);
  assert.match(workspace, /Ouvir minha voz processada/);
  assert.match(workspace, /Use fones de ouvido: ouvir pela caixa de som pode causar eco\./);
  // O efeito que liga a monitoração sempre limpa (pause + solta srcObject),
  // tanto ao reexecutar (troca de modo/objetivo) quanto ao desmontar.
  const monitorEffect = workspace.slice(workspace.indexOf("const audio = micMonitorAudioRef.current;") - 40, workspace.indexOf("const audio = micMonitorAudioRef.current;") + 700);
  assert.match(monitorEffect, /audio\.pause\(\); audio\.srcObject = null;/);
  // Fechar o menu do microfone (mudar de aba do popover) também encerra o teste.
  assert.match(workspace, /setMicTestActive\(false\); setMicListenEnabled\(false\); setLocalVoiceLevel\(0\);/);
});

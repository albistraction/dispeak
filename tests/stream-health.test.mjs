import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { streamMinimizedMessage, withSourceMinimized, BOTTLENECK_NOTICE_IDLE, BOTTLENECK_PERSIST_MS, BOTTLENECK_REPEAT_MS, CAPTURE_ADAPTATION_IDLE, CAPTURE_ADAPT_AFTER_MS, SCREEN_BOTTLENECK_NOTICES, captureFpsBetween, diagnoseScreenBottleneck, markBottleneckAnnounced, pushScreenSample, stepBottleneckNotice, stepCaptureAdaptation, streamStallMessage, streamStallPhase, nativeSourceExpectsMotion, NATIVE_CAPTURE_STATS_STALE_MS } from "../frontend/app/room-client/stream-health.ts";
import { readVideoStats } from "../frontend/app/room-client/stream-stats.ts";
import { VOICE_GATE_WORKLET_SOURCE } from "../frontend/app/room-client/voice-gate-worklet.ts";

const root = new URL("../", import.meta.url);

// Uma leitura do getStats() do sender de vídeo da tela, como o Edge entrega (medido em 30/10/2026: CS2, i5-7400, NVENC).
const report = ({ at, sourceFrames, framesEncoded, encodeS, bytes, target = 15_000_000, limitation = "none" }) => [
  { id: "MS", type: "media-source", kind: "video", frames: sourceFrames, framesPerSecond: 99 },
  { id: "OT", type: "outbound-rtp", kind: "video", timestamp: at, bytesSent: bytes, framesEncoded, totalEncodeTime: encodeS, targetBitrate: target, qualityLimitationReason: limitation, frameWidth: 1920, frameHeight: 1080 },
];
// Leituras a cada 700 ms, com fps de captura/codificação, ms por quadro e taxa enviada constantes.
function series({ count = 7, captureFps = 60, encodedFps = captureFps, encodeMs = 10, sendKbps = 12_000, target, limitation } = {}) {
  let samples = [];
  for (let i = 0; i < count; i++) {
    const seconds = i * 0.7;
    const snapshot = readVideoStats(report({ at: 1000 + seconds * 1000, sourceFrames: Math.round(captureFps * seconds), framesEncoded: Math.round(encodedFps * seconds), encodeS: (encodedFps * seconds * encodeMs) / 1000, bytes: Math.round((sendKbps * 1000 * seconds) / 8), target, limitation: typeof limitation === "function" ? limitation(i) : limitation }));
    samples = pushScreenSample(samples, snapshot);
  }
  return samples;
}

test("o sender expõe o que o diagnóstico precisa: quadros da captura, tempo de codificação e alvo de banda", () => {
  const snapshot = readVideoStats(report({ at: 5, sourceFrames: 120, framesEncoded: 100, encodeS: 1.2, bytes: 10 }));
  assert.equal(snapshot.sourceFrames, 120);
  assert.equal(snapshot.totalEncodeTime, 1.2);
  assert.equal(snapshot.targetBitrate, 15_000_000);
  const later = readVideoStats(report({ at: 1005, sourceFrames: 150, framesEncoded: 130, encodeS: 1.5, bytes: 20 }));
  assert.equal(captureFpsBetween(snapshot, later), 30, "pelo contador media-source.frames, não pelo framesPerSecond");
  assert.equal(captureFpsBetween(later, snapshot), 99, "contador que voltou: cai para o framesPerSecond");
});

test("janela das leituras: guarda ~4 s e recomeça quando a faixa troca (contador volta)", () => {
  const samples = series({ count: 10 });
  assert.ok(samples.at(-1).timestamp - samples[0].timestamp <= 4000);
  const restarted = pushScreenSample(samples, readVideoStats(report({ at: 99_000, sourceFrames: 1, framesEncoded: 1, encodeS: 0, bytes: 1 })));
  assert.equal(restarted.length, 1);
});

test("diagnóstico: captura (medição real do CS2) → codificação → rede → nada", () => {
  // CS2: captura entregando 1–35 fps com 60 pedidos, encoder folgado (9–16 ms por quadro)
  assert.equal(diagnoseScreenBottleneck(series({ captureFps: 22, encodeMs: 14 }), 60, 15_000_000), "capture");
  assert.equal(diagnoseScreenBottleneck(series({ captureFps: 37, encodeMs: 14 }), 60, 15_000_000), null, "acima de 60% do pedido não é gargalo de captura");
  assert.equal(diagnoseScreenBottleneck(series({ captureFps: 5 }), 30, 8_000_000, false), null, "Nitidez a 30 fps: tela parada não gera quadro e não é julgada");
  // codificar um quadro leva mais que o intervalo entre quadros: 18 ms × 60 fps = 1,08
  assert.equal(diagnoseScreenBottleneck(series({ encodeMs: 18 }), 60, 15_000_000), "encode");
  assert.equal(diagnoseScreenBottleneck(series({ encodeMs: 16 }), 60, 15_000_000), null, "16 ms × 60 = 0,96 ainda cabe");
  // rede: alvo do WebRTC abaixo de 85% do teto e o envio colado no alvo, sem limitação de CPU
  assert.equal(diagnoseScreenBottleneck(series({ target: 5_000_000, sendKbps: 4_500 }), 60, 15_000_000), "network");
  assert.equal(diagnoseScreenBottleneck(series({ target: 5_000_000, sendKbps: 2_000 }), 60, 15_000_000), null, "envio bem abaixo do alvo: o conteúdo é que pede pouco");
  assert.equal(diagnoseScreenBottleneck(series({ target: 5_000_000, sendKbps: 4_500, limitation: (i) => i < 4 ? "cpu" : "none" }), 60, 15_000_000), null, "3 leituras com limitação de CPU: não é a rede");
  assert.equal(diagnoseScreenBottleneck(series({ target: 13_500_000, sendKbps: 12_000 }), 60, 15_000_000), null, "alvo perto do teto");
  assert.equal(diagnoseScreenBottleneck(series({ count: 2, captureFps: 5 }), 60, 15_000_000), null, "menos de 1,5 s de leituras não decide nada");
});

test("captura abaixo de 60% do pedido por 5 s seguidos baixa 60 → 30 fps, uma vez, e nunca sobe sozinha", () => {
  let state = CAPTURE_ADAPTATION_IDLE;
  let lowered = 0;
  for (let at = 0; at <= CAPTURE_ADAPT_AFTER_MS; at += 700) {
    const step = stepCaptureAdaptation(state, at, 20, 60);
    state = step.state;
    if (step.lower) lowered++;
  }
  assert.equal(lowered, 0, "4,9 s ainda não");
  assert.equal(stepCaptureAdaptation(state, CAPTURE_ADAPT_AFTER_MS + 600, 20, 60).lower, true);
  // uma leitura boa no meio zera a contagem
  let broken = stepCaptureAdaptation(CAPTURE_ADAPTATION_IDLE, 0, 20, 60).state;
  broken = stepCaptureAdaptation(broken, 3000, 50, 60).state;
  assert.equal(broken.lowSince, null);
  assert.equal(stepCaptureAdaptation(broken, 6000, 20, 60).lower, false);
  // leitura sem fps não decide nem zera
  assert.deepEqual(stepCaptureAdaptation({ lowSince: 100 }, 900, null, 60).state, { lowSince: 100 });
  // já em 30 fps (ou pedido de 30): nada a baixar, e nada sobe de volta
  assert.equal(stepCaptureAdaptation({ lowSince: 0 }, 60_000, 5, 30).lower, false);
});

test("aviso de gargalo: só depois de persistir, só quando muda e sem repetir o mesmo dentro de 1 min", () => {
  let state = BOTTLENECK_NOTICE_IDLE;
  const announced = [];
  const changes = [];
  const feed = (diagnosis, from, to) => { for (let at = from; at <= to; at += 700) { const step = stepBottleneckNotice(state, diagnosis, at); state = step.state; if (step.changed) changes.push(step.state.stable); if (step.announce) announced.push([step.announce, at]); } };
  feed("capture", 0, BOTTLENECK_PERSIST_MS - 100);
  assert.deepEqual(announced, [], "ainda não persistiu");
  feed("capture", BOTTLENECK_PERSIST_MS + 100, 20_000);
  assert.deepEqual(announced.map(([kind]) => kind), ["capture"], "avisa uma vez só");
  feed("encode", 20_700, 21_400);
  feed("capture", 22_100, 40_000);
  assert.deepEqual(announced.map(([kind]) => kind), ["capture"], "oscilação curta não vira aviso, e captura de novo dentro de 1 min não repete");
  feed(null, 40_700, 47_000);
  feed("capture", 47_700, 55_000);
  assert.equal(announced.length, 1, "voltou a ser captura a menos de 1 min do aviso: não repete");
  feed(null, 55_700, 70_000);
  assert.equal(state.stable, null);
  feed("capture", 70_700, 70_000 + BOTTLENECK_REPEAT_MS);
  assert.deepEqual(announced.map(([kind]) => kind), ["capture", "capture"], "depois de 1 min o mesmo gargalo pode avisar de novo");
  assert.deepEqual(changes, ["capture", null, "capture", null, "capture"]);
  const marked = markBottleneckAnnounced(BOTTLENECK_NOTICE_IDLE, "capture", 0);
  assert.equal(stepBottleneckNotice({ ...marked, candidate: "capture", since: 0 }, "capture", BOTTLENECK_PERSIST_MS).announce, null, "o aviso de 30 fps já explicou a captura");
  assert.match(SCREEN_BOTTLENECK_NOTICES.capture.description, /fps_max 120/);
  assert.equal(SCREEN_BOTTLENECK_NOTICES.encode.title, "Seu computador não está dando conta de codificar a transmissão.");
  assert.equal(SCREEN_BOTTLENECK_NOTICES.network.title, "Sua internet não está dando conta da transmissão.");
});

test("quem assiste: sem quadro novo > 1,5 s = carregando; > 4 s = travou, com o nome de quem transmite", () => {
  assert.equal(streamStallPhase(500), "playing");
  // imagem parada (vídeo pausado na tela transmitida): o navegador manda 1 quadro/s e isso não é carregando (2026-11-13)
  assert.equal(streamStallPhase(1_100), "playing");
  assert.equal(streamStallPhase(1_501), "loading");
  assert.equal(streamStallPhase(4001), "stalled");
  assert.equal(streamStallMessage("Ana"), "A transmissão travou — aguardando imagem de Ana");
  assert.equal(streamStallMessage(" "), "A transmissão travou — aguardando imagem");
});

test("room-client: a saúde da transmissão roda no reajuste, baixa a captura uma vez e não mexe na captura do Concord Desktop", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /const sfuReport = sfuSender \? await senderStats\(sfuSender\) : null;/);
  assert.match(room, /checkScreenHealth\(sfuSender, sfuReport\)/);
  assert.match(room, /if \(!healthChecked\) \{ healthChecked = true; checkScreenHealth\(senders\.video, report\); \}/);
  assert.match(room, /if \(!desktopGameCaptureActiveRef\.current && samples\.length > 1\) \{/);
  assert.match(room, /track\.applyConstraints\(\{ \.\.\.track\.getConstraints\(\), frameRate: \{ ideal: CAPTURE_FALLBACK_FPS, max: CAPTURE_FALLBACK_FPS \} \}\)/);
  assert.match(room, /screenTargetFpsRef\.current = CAPTURE_FALLBACK_FPS;/);
  assert.match(room, /if \(step\.changed\) setScreenBottleneck\(step\.state\.stable\);/);
  assert.match(room, /bottleneck=\{selectedBroadcastId === "local-screen" \? screenBottleneck : undefined\}/);
  assert.match(room, /<StreamStallIndicator videoRef=\{streamVideoRef\}/);
  const grid = await readFile(new URL("frontend/app/room-client/call-grid.tsx", root), "utf8");
  assert.match(grid, /stallName=\{tile\.source\.kind === "screen" && !tile\.source\.local \? tile\.source\.displayName : undefined\}/);
  const stall = await readFile(new URL("frontend/app/room-client/stream-stall.tsx", root), "utf8");
  assert.match(stall, /requestVideoFrameCallback/);
  assert.match(stall, /video\.cancelVideoFrameCallback\(handle\)/);
  assert.match(stall, /let active = true;/);
  assert.match(stall, /<Spinner size=\{compact \? "md" : "lg"\} \/>/);
  assert.match(stall, /motion-reduce:not-sr-only/);
});

// Custo do próprio Concord numa chamada: o medidor (80 ms) e os relatórios do gate (~15/s) não re-renderizam nada.
test("custo da chamada: nível do microfone em ref e relatórios do gate só com o medidor aberto", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.doesNotMatch(room, /setMicLevel\(/, "o nível cru a cada 80 ms re-renderizava a sala inteira");
  assert.match(room, /micLevelRef\.current = level;/);
  assert.match(room, /reportGateLevels: false,/);
  assert.match(room, /getVoiceGateLevel: readVoiceGateLevel,/);
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  assert.match(workspace, /if \(localVoiceRef\.current\.muted !== muted\) setVoiceMuted\(muted\);/);
  // o processador do gate: relatórios ligados por padrão (bancada, teste) e desligáveis por mensagem
  let registered = null;
  const messages = [];
  vm.runInNewContext(VOICE_GATE_WORKLET_SOURCE, { sampleRate: 48000, AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (message) => messages.push(message) }; } }, registerProcessor: (_name, processorClass) => { registered = processorClass; } });
  const quiet = new registered({ processorOptions: { apply: true, auto: true, manualThresholdRms: 0.008, reportLevels: false } });
  const block = () => quiet.process([[new Float32Array(128).fill(0.01)]], [[new Float32Array(128)]]);
  for (let i = 0; i < 400; i++) block();
  assert.equal(messages.filter((message) => message.type === "level").length, 0, "desligado: nenhum relatório");
  quiet.port.onmessage({ data: { type: "report", enabled: true } });
  for (let i = 0; i < 400; i++) block();
  assert.ok(messages.filter((message) => message.type === "level").length >= 5, "ligado pelo medidor: volta a relatar");
  quiet.port.onmessage({ data: { type: "config", apply: true, auto: false, manualThresholdRms: 0.01 } });
  assert.equal(quiet.reportLevels, true, "mudar a sensibilidade não desliga o medidor");
});

test("captura nativa: jogo em segundo plano (fonte entregando pouco) não vira aviso de captura", () => {
  const now = 100_000;
  // Fonte a 12 fps com 60 pedidos: o Windows não tem quadro novo — não é o computador falhando.
  const idle = nativeSourceExpectsMotion({ at: now - 500, sourceFps: 12 }, now, 60);
  assert.equal(idle, false);
  assert.equal(diagnoseScreenBottleneck(series({ captureFps: 12, encodeMs: 9 }), 60, 15_000_000, idle), null);
  // Fonte a 60 fps mas a página recebe 22: aí sim a captura não está dando conta.
  const busy = nativeSourceExpectsMotion({ at: now - 500, sourceFps: 60 }, now, 60);
  assert.equal(busy, true);
  assert.equal(diagnoseScreenBottleneck(series({ captureFps: 22, encodeMs: 9 }), 60, 15_000_000, busy), "capture");
});

test("captura nativa sem leitura recente (app antigo) mantém o critério anterior", () => {
  assert.equal(nativeSourceExpectsMotion(null, 1000, 60), true);
  assert.equal(nativeSourceExpectsMotion({ at: 0, sourceFps: 5 }, NATIVE_CAPTURE_STATS_STALE_MS + 1, 60), true);
});

test("janela minimizada no desktop: aviso com o nome em vez de carregando", () => {
  assert.equal(streamMinimizedMessage(" Ana "), "Ana minimizou a janela transmitida");
  assert.equal(streamMinimizedMessage(""), "A janela transmitida foi minimizada");
});

test("janela minimizada: o conjunto por sessão só muda quando o estado muda", () => {
  const empty = new Set();
  const minimized = withSourceMinimized(empty, "s1", true);
  assert.deepEqual([...minimized], ["s1"]);
  assert.equal(withSourceMinimized(minimized, "s1", true), minimized, "repetido: mesmo Set, sem re-render");
  assert.equal(withSourceMinimized(empty, "s1", false), empty);
  assert.deepEqual([...withSourceMinimized(minimized, "s1", false)], []);
  assert.deepEqual([...minimized], ["s1"], "não muta o anterior");
});

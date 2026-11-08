#!/usr/bin/env node
// Bancada de medição da cadeia de voz do microfone (npm run voice-bench).
//
// Roda a MESMA buildVoiceChain de app/room-client/voice-chain.ts num
// OfflineAudioContext do Chromium de verdade (Edge/Chrome do sistema via
// DevTools Protocol pelo WebSocket global do Node, sem dependência), com o WASM real
// do RNNoise do @sapphi-red/web-noise-suppressor e o nosso worklet do
// supressor (voice-rnnoise-worklet.ts) + gate de atividade de voz (voice-gate-worklet.ts).
// Mede, por supressor (Desligado/Gate/Speex/RNNoise/GTCRN, ou ":studio") × nível de entrada ×
// tipo de ruído:
//   - cortes: quadros de fala em que a saída cai > 10 dB abaixo da
//     referência limpa alinhada, por ≥ 30 ms (contagem e ms totais);
//   - redução de ruído nos silêncios (absoluta e relativa à fala);
//   - distorção: distância log-espectral nos quadros de fala e balanço > 4 kHz;
//   - transições do gate.
// Não faz parte do `npm test` (precisa de navegador). Uso:
//   npm run voice-bench                      # tabela completa
//   npm run voice-bench -- --quick           # só ventilador, entrada baixa
//   npm run voice-bench -- --native          # + mede o filtro nativo do navegador (getUserMedia)
//   npm run voice-bench -- --profiles off,rnnoise,rnnoise:studio --levels -24 --noises limpo,teclado --verbose
//   npm run voice-bench -- --wav --out <pasta> # grava os WAVs de cada cenário para ouvir (padrão da pasta: %TEMP%/concord-voice-bench)
//   npm run voice-bench -- --app-root <pasta> # mede a cadeia de outra cópia de app/ (ex.: git show de um commit antigo)
//   npm run voice-bench -- --tune '{"VOICE_RNNOISE_TUNING":{"strong":{"passes":2}}}' # experimenta parâmetros sem editar o código
//   npm run voice-bench -- --summary         # só a tabela-resumo por perfil (soma de cortes, média de redução)
// As falas de teste são geradas uma vez com o TTS do Windows em
// tests/fixtures/voice/ (ignoradas pelo git); ruídos são sintetizados aqui.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SAMPLE_RATE, align, classifyFrames, decodeWav, dropouts, encodeWav, estimateDelay, noiseReduction, speechDistortion } from "./voice-bench-metrics.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback; };
const outDir = resolve(option("--out", join(tmpdir(), "concord-voice-bench")));
const fixtureDir = join(root, "tests", "fixtures", "voice");
// --app-root: mede outra cópia da cadeia (ex.: o código de um commit anterior, para o "antes").
const appRoot = resolve(option("--app-root", root));
mkdirSync(outDir, { recursive: true });
mkdirSync(fixtureDir, { recursive: true });

// ————— áudio de teste —————

const SPEECH_TEXT = [
  ["Oi, pessoal. Vocês estão me ouvindo bem?", 700],
  ["Então, vamos começar o filme daqui a pouco.", 1000],
  ["Alguém quer pausar pra pegar pipoca?", 450],
  ["Sim, sim, pode ir.", 1200],
  ["Eu acho que essa cena é a mais famosa da série inteira.", 600],
  ["Fala sério, ficou incrível.", 900],
  ["Shh, silêncio, está começando!", 800],
  ["Fiquei com frio aqui, vou fechar a janela e já volto.", 600],
];
const BABBLE_TEXT = "Ontem no jornal falaram que a previsão do tempo para o fim de semana é de chuva forte em boa parte do estado, com risco de alagamento nas regiões mais baixas da cidade. O trânsito continua lento na marginal, e a prefeitura promete uma solução até o fim do mês. No esporte, o time da casa venceu por dois a um e segue na liderança do campeonato.";

function synthesizeTts(path, voice, segments) {
  const ps = [
    "Add-Type -AssemblyName System.Speech",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
    `try { $s.SelectVoice('${voice}') } catch { }`,
    "$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)",
    `$s.SetOutputToWaveFile('${path.replace(/'/g, "''")}', $fmt)`,
    "$p = New-Object System.Speech.Synthesis.PromptBuilder",
    ...segments.flatMap(([text, pauseMs]) => [`$p.AppendText('${text.replace(/'/g, "''")}')`, ...(pauseMs ? [`$p.AppendBreak([TimeSpan]::FromMilliseconds(${pauseMs}))`] : [])]),
    "$s.Speak($p)", "$s.Dispose()",
  ].join("\n");
  const script = join(outDir, "tts.ps1");
  writeFileSync(script, "\ufeff" + ps, "utf8");
  const result = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script], { stdio: "inherit" });
  if (result.status !== 0 || !existsSync(path)) throw new Error(`TTS falhou para ${path} (precisa do Windows com System.Speech).`);
}

function loadFixture(name, voice, segments) {
  const path = join(fixtureDir, name);
  if (!existsSync(path)) { console.log(`gerando ${path} (TTS do Windows, ${voice})…`); synthesizeTts(path, voice, segments); }
  const { sampleRate, samples } = decodeWav(readFileSync(path));
  if (sampleRate !== SAMPLE_RATE) throw new Error(`${name} precisa ser 48 kHz (é ${sampleRate}).`);
  return samples;
}

// Gerador determinístico (mulberry32) — a bancada é reprodutível.
function random(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rmsOf = (signal) => Math.sqrt(signal.reduce((sum, value) => sum + value * value, 0) / signal.length);
const peakOf = (signal) => signal.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
const scaleTo = (signal, target) => { const out = new Float32Array(signal); for (let i = 0; i < out.length; i++) out[i] *= target; return out; };
const dbToLinear = (db) => Math.pow(10, db / 20);

// Ventilador: ruído rosa (filtro de Paul Kellet) + leve zumbido de motor.
function fanNoise(length, rmsDb) {
  const rand = random(1);
  const out = new Float32Array(length);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = rand() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179; b1 = 0.99332 * b1 + white * 0.0750759; b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856; b4 = 0.55 * b4 + white * 0.5329522; b5 = -0.7616 * b5 - white * 0.016898;
    out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362 + 0.15 * Math.sin((2 * Math.PI * 97 * i) / SAMPLE_RATE);
    b6 = white * 0.115926;
  }
  return scaleTo(out, dbToLinear(rmsDb) / rmsOf(out));
}

// Teclado: rajadas de digitação (6-10 teclas/s) com cliques de 4-12 ms,
// ruído filtrado com ressonância (1,5-5 kHz) e decaimento exponencial.
function keyboardNoise(length, peakDb) {
  const rand = random(2);
  const out = new Float32Array(length);
  let t = Math.round(0.2 * SAMPLE_RATE);
  while (t < length) {
    const burstEnd = t + Math.round((1 + rand() * 2.5) * SAMPLE_RATE);
    while (t < Math.min(burstEnd, length)) {
      const clickLength = Math.round((0.004 + rand() * 0.008) * SAMPLE_RATE);
      const freq = 1500 + rand() * 3500, amp = 0.5 + rand() * 0.5;
      let y1 = 0, y2 = 0;
      const r = 0.97, c = 2 * r * Math.cos((2 * Math.PI * freq) / SAMPLE_RATE);
      for (let i = 0; i < clickLength * 4 && t + i < length; i++) {
        const excitation = i < clickLength ? (rand() * 2 - 1) * Math.exp(-i / (clickLength / 3)) : 0;
        const y = excitation + c * y1 - r * r * y2; y2 = y1; y1 = y;
        out[t + i] += amp * y;
      }
      t += Math.round((0.1 + rand() * 0.1) * SAMPLE_RATE);
    }
    t += Math.round((0.4 + rand() * 1.2) * SAMPLE_RATE);
  }
  return scaleTo(out, dbToLinear(peakDb) / peakOf(out));
}

// Falatório/TV: 4 vozes contínuas defasadas, abafadas (passa-baixas 1º ordem em ~3 kHz, como TV em outro canto da sala).
function babbleNoise(source, length, rmsDb) {
  const out = new Float32Array(length);
  [0, 0.37, 0.61, 0.83].forEach((phase, voice) => {
    const offset = Math.round(phase * source.length);
    const gain = [1, 0.8, 0.7, 0.6][voice];
    for (let i = 0; i < length; i++) out[i] += gain * source[(i + offset) % source.length];
  });
  const a = Math.exp((-2 * Math.PI * 3000) / SAMPLE_RATE);
  let y = 0;
  for (let i = 0; i < length; i++) { y = (1 - a) * out[i] + a * y; out[i] = y; }
  return scaleTo(out, dbToLinear(rmsDb) / rmsOf(out));
}

// ————— cenários —————

const LEAD_IN_S = 0.6;
const speechRaw = loadFixture("speech-pt-br.wav", "Microsoft Maria Desktop", SPEECH_TEXT);
const babbleRaw = loadFixture("babble-pt-br.wav", "Microsoft Daniel", [[BABBLE_TEXT, 0]]);
const length = speechRaw.length + Math.round(LEAD_IN_S * SAMPLE_RATE);
const withLeadIn = (signal) => { const out = new Float32Array(length); out.set(signal.subarray(0, length - Math.round(LEAD_IN_S * SAMPLE_RATE)), Math.round(LEAD_IN_S * SAMPLE_RATE)); return out; };
const speechNorm = withLeadIn(scaleTo(speechRaw, 1 / peakOf(speechRaw)));

const NOISES = {
  limpo: null,
  ventilador: () => fanNoise(length, -45),
  teclado: () => keyboardNoise(length, -26),
  tv: () => babbleNoise(babbleRaw, length, -42),
};
const LEVELS = { "-12": -12, "-24": -24, "-36": -36 };
// Chiado do próprio microfone/pré-amp (−75 dBFS RMS) em TODOS os cenários,
// "limpo" incluso: microfone de verdade nunca entrega silêncio digital.
const MIC_HISS_DB = -75;
function micHiss(length) { const rand = random(9); const out = Float32Array.from({ length }, () => rand() * 2 - 1); return scaleTo(out, dbToLinear(MIC_HISS_DB) / rmsOf(out)); }
const hiss = micHiss(length);
// Chaves "supressor[:modo]" (modo voice por padrão; "studio" = sem processamento).
const PROFILE_KEY = option("--profiles", "off,gate,speex,rnnoise,gtcrn").split(",");

const tune = option("--tune", null) ? JSON.parse(option("--tune", null)) : null;
const quick = flag("--quick");
const onlyLevels = option("--levels", null)?.split(",");
const onlyNoises = option("--noises", null)?.split(",");
const scenarios = [];
for (const [levelName, peakDb] of Object.entries(LEVELS)) {
  if ((quick && levelName !== "-24") || (onlyLevels && !onlyLevels.includes(levelName))) continue;
  for (const [noiseName, makeNoise] of Object.entries(NOISES)) {
    if ((quick && noiseName !== "ventilador" && noiseName !== "limpo") || (onlyNoises && !onlyNoises.includes(noiseName))) continue;
    const clean = scaleTo(speechNorm, dbToLinear(peakDb));
    const noiseOnly = makeNoise ? makeNoise() : new Float32Array(length);
    for (let i = 0; i < length; i++) noiseOnly[i] += hiss[i];
    const input = new Float32Array(clean);
    for (let i = 0; i < length; i++) input[i] += noiseOnly[i];
    for (const key of PROFILE_KEY) {
      const [profile, gate = "voice"] = key.split(":");
      scenarios.push({ id: `${profile}${key.includes(":") ? "-" + gate : ""}_${noiseName}_${levelName}dB`, profile, gate, levelName, noiseName, clean, input, noise: noiseOnly });
    }
  }
}

// ————— servidor estático + página —————

const PKG = join(root, "node_modules", "@sapphi-red", "web-noise-suppressor", "dist");
const PAGE = `<!doctype html><meta charset="utf-8"><title>voice-bench</title><script type="module">
import { buildVoiceChain } from "/app/room-client/voice-chain.ts";
import { RnnoiseWorkletNode, loadRnnoise } from "/pkg/index.js";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// --tune: mescla um JSON nos objetos exportados de voice-settings.ts (ex.:
// {"VOICE_RNNOISE_TUNING":{"strong":{"passes":2}}}) para experimentar sem editar o código.
const merge = (target, patch) => { for (const [key, value] of Object.entries(patch)) { if (value && typeof value === "object" && target[key] && typeof target[key] === "object") merge(target[key], value); else target[key] = value; } };
window.runScenario = async ({ id, settings, length, tune }) => {
  if (tune) merge(await import("/app/voice-settings.ts"), tune);
  const input = new Float32Array(await (await fetch("/input/" + id)).arrayBuffer());
  const ctx = new OfflineAudioContext(1, length, 48000);
  const buffer = ctx.createBuffer(1, length, 48000);
  buffer.copyToChannel(input, 0);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const chain = await buildVoiceChain(ctx, source, settings, {
    inputGain: 1,
    loadSuppressorWasm: async (kind) => {
      const wasmBinary = kind === "rnnoise" ? await loadRnnoise({ url: "/pkg/rnnoise.wasm", simdUrl: "/pkg/rnnoise_simd.wasm" }) : await (await fetch("/pkg/" + kind + ".wasm")).arrayBuffer();
      if (!WebAssembly.validate(wasmBinary)) throw new Error("wasm inválido");
      return wasmBinary;
    },
    loadPackageWorklet: (kind, c) => c.audioWorklet.addModule("/pkg/" + (kind === "gate" ? "noiseGate" : kind) + "/workletProcessor.js"),
    onSuppressorError: (kind) => console.warn("supressor falhou na bancada:", kind),
    // Só para a cadeia antiga (--app-root com código de antes da v4).
    loadRnnoiseWasm: async () => {
      const wasmBinary = await loadRnnoise({ url: "/pkg/rnnoise.wasm", simdUrl: "/pkg/rnnoise_simd.wasm" });
      if (!WebAssembly.validate(wasmBinary)) throw new Error("wasm inválido");
      return wasmBinary;
    },
    // Só para medir a cadeia antiga (--app-root com o código de antes): ela
    // usava o processador do próprio pacote.
    createNeuralSuppressor: async (c) => {
      const wasmBinary = await loadRnnoise({ url: "/pkg/rnnoise.wasm", simdUrl: "/pkg/rnnoise_simd.wasm" });
      await c.audioWorklet.addModule("/pkg/rnnoise/workletProcessor.js");
      return new RnnoiseWorkletNode(c, { wasmBinary, maxChannels: 1 });
    },
  });
  chain.output.connect(ctx.destination);
  let gateTransitions = 0;
  chain.onVoiceActivity?.(() => { gateTransitions++; });
  // Gate de atividade de voz (v4): conta as vezes que o nível cruza o limiar nos relatórios (~15/s).
  let aboveThreshold = null;
  chain.gate?.port.addEventListener("message", (event) => {
    if (event.data?.type !== "level") { if (typeof event.data === "boolean") gateTransitions++; return; }
    const above = event.data.rms >= event.data.thresholdRms;
    if (aboveThreshold !== null && above !== aboveThreshold) gateTransitions++;
    aboveThreshold = above;
  });
  // O processador do RNNoise instancia o WASM de forma assíncrona: segura o
  // primeiro quantum até ele ficar pronto (ao vivo isso leva poucos ms).
  ctx.suspend(256 / 48000).then(async () => { await sleep(400); await ctx.resume(); });
  // Nivelador: mesmo passo do setInterval do app, a cada MIC_LEVELER_POLL_MS.
  if (chain.levelerTick) for (let t = 0.3; t < length / 48000 - 0.01; t += 0.3) ctx.suspend(Math.round(t * 375) / 375).then(async () => { await sleep(0); chain.levelerTick(); await ctx.resume(); });
  source.start(0);
  const rendered = await ctx.startRendering();
  await sleep(50);
  const output = rendered.getChannelData(0);
  await fetch("/output/" + id, { method: "POST", body: output });
  return { gateTransitions, nodes: Object.keys(chain).filter((key) => chain[key] && typeof chain[key] === "object" && "connect" in chain[key]) };
};
// Filtro nativo do navegador (getUserMedia), com o WAV de --use-file-for-fake-audio-capture.
window.captureNative = async ({ id, noiseSuppression, autoGainControl, seconds }) => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression, autoGainControl, channelCount: 1, sampleRate: 48000 } });
  const ctx = new AudioContext({ sampleRate: 48000 });
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob(["class R extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice());return true}}registerProcessor('rec',R)"], { type: "application/javascript" })));
  const node = new AudioWorkletNode(ctx, "rec");
  const chunks = [];
  node.port.onmessage = (e) => chunks.push(e.data);
  ctx.createMediaStreamSource(stream).connect(node);
  await sleep(seconds * 1000);
  stream.getTracks().forEach((t) => t.stop());
  await ctx.close();
  const out = new Float32Array(chunks.length * 128);
  chunks.forEach((c, i) => out.set(c, i * 128));
  await fetch("/output/" + id, { method: "POST", body: out });
  return { samples: out.length, settings: stream.getAudioTracks()[0]?.getSettings?.() ?? null };
};
window.benchReady = true;
</script>`;

const inputs = new Map(scenarios.map((s) => [s.id, s.input]));
const outputs = new Map();
const tsCache = new Map();
function serveTs(path) {
  if (!tsCache.has(path)) {
    // Imports sem extensão do app (`../voice-settings`) viram `.ts` aqui.
    const code = stripTypeScriptTypes(readFileSync(path, "utf8"), { mode: "strip" }).replace(/(from\s+["'])(\.{1,2}\/[^"']+?)(["'])/g, (m, a, spec, b) => extname(spec) ? m : `${a}${spec}.ts${b}`);
    tsCache.set(path, code);
  }
  return tsCache.get(path);
}
const server = createServer((request, response) => {
  const url = new URL(request.url, "http://x");
  const send = (status, type, body) => { response.writeHead(status, { "content-type": type, "cache-control": "no-store" }); response.end(body); };
  try {
    if (url.pathname === "/" ) return send(200, "text/html", PAGE);
    if (url.pathname.startsWith("/input/")) { const data = inputs.get(decodeURIComponent(url.pathname.slice(7))); return data ? send(200, "application/octet-stream", Buffer.from(data.buffer, data.byteOffset, data.byteLength)) : send(404, "text/plain", ""); }
    if (url.pathname.startsWith("/output/") && request.method === "POST") {
      const chunks = [];
      request.on("data", (chunk) => chunks.push(chunk));
      request.on("end", () => { const buffer = Buffer.concat(chunks); outputs.set(decodeURIComponent(url.pathname.slice(8)), new Float32Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength))); send(204, "text/plain", ""); });
      return;
    }
    if (url.pathname.startsWith("/pkg/")) { const file = join(PKG, url.pathname.slice(5)); return send(200, file.endsWith(".wasm") ? "application/wasm" : "text/javascript", readFileSync(file)); }
    if (url.pathname.startsWith("/app/") && url.pathname.endsWith(".ts")) return send(200, "text/javascript", serveTs(join(appRoot, url.pathname)));
    send(404, "text/plain", "");
  } catch (error) { send(500, "text/plain", String(error)); }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

// ————— navegador (CDP cru) —————

function findBrowser() {
  const candidates = [process.env.VOICE_BENCH_BROWSER, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error("Nenhum Chrome/Edge encontrado. Defina VOICE_BENCH_BROWSER.");
  return found;
}

async function launch(extraArgs = []) {
  const profileDir = join(outDir, `profile-${process.pid}-${Date.now()}`);
  const port = 9300 + Math.floor(Math.random() * 500);
  const child = spawn(findBrowser(), ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", ...extraArgs, "about:blank"], { stdio: "ignore" });
  let version = null;
  for (let attempt = 0; attempt < 100 && !version; attempt++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await new Promise((ok) => setTimeout(ok, 100)); }
  }
  if (!version) { child.kill(); rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); throw new Error("O navegador não abriu a porta de depuração."); }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((target) => target.type === "page");
  // WebSocket global do Node (22+): nenhuma dependência para falar CDP.
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.addEventListener("open", ok, { once: true }); socket.addEventListener("error", fail, { once: true }); });
  let nextId = 1;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data));
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") console.error("[página]", message.params.args.map((a) => a.value ?? a.description).join(" "));
    if (message.method === "Runtime.exceptionThrown") console.error("[página]", message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
  });
  const send = (method, params = {}) => new Promise((ok) => { const id = nextId++; pending.set(id, ok); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const reply = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? reply.result.exceptionDetails.text);
    return reply.result?.result?.value;
  };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `${origin}/` });
  for (let attempt = 0; attempt < 100 && !(await evaluate("window.benchReady === true")); attempt++) await new Promise((ok) => setTimeout(ok, 100));
  if (!(await evaluate("window.benchReady === true"))) throw new Error("A página da bancada não carregou (veja os erros acima).");
  // Perfil temporário do navegador (centenas de MB cada) é apagado ao fechar.
  const close = async () => {
    socket.close();
    const exited = new Promise((ok) => child.once("exit", ok));
    // No Windows o kill só derruba o processo pai; os filhos seguram o perfil aberto.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill();
    await Promise.race([exited, new Promise((ok) => setTimeout(ok, 5000))]);
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); }
    catch (error) { console.warn(`não consegui apagar ${profileDir}: ${error.code ?? error}`); }
  };
  return { evaluate, version: version.Browser, close };
}

// ————— execução —————

const fmt = (value, digits = 1) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const rows = [];
const browser = await launch();
console.log(`Navegador: ${browser.version} · ${scenarios.length} cenários · WAVs em ${outDir}`);
const cleanFrames = new Map();
for (const scenario of scenarios) {
  const settings = { processingMode: scenario.gate, suppressor: scenario.profile, echoCancellation: true, autoGainControl: true, autoSensitivity: true, sensitivity: 50, version: 4 };
  const result = await browser.evaluate(`window.runScenario(${JSON.stringify({ id: scenario.id, settings, length, tune })})`);
  const raw = outputs.get(scenario.id);
  if (!raw) throw new Error(`Sem saída para ${scenario.id}`);
  const delay = estimateDelay(scenario.input, raw);
  const output = align(raw, delay, length);
  if (!cleanFrames.has(scenario.levelName)) cleanFrames.set(scenario.levelName, classifyFrames(scenario.clean));
  const { speech } = cleanFrames.get(scenario.levelName);
  const drop = dropouts(scenario.clean, output, { frames: speech, noise: scenario.noise });
  const noise = noiseReduction(scenario.clean, scenario.input, output);
  const distortion = speechDistortion(scenario.clean, output, { gainDb: drop.gainDb, frames: speech });
  // WAVs (4 MB cada, 60 cenários = 240 MB) só com --wav, para ouvir.
  if (flag("--wav")) writeFileSync(join(outDir, `${scenario.id}.wav`), encodeWav(output));
  if (flag("--wav") && scenario.profile === PROFILE_KEY[0].split(":")[0]) writeFileSync(join(outDir, `input_${scenario.noiseName}_${scenario.levelName}dB.wav`), encodeWav(scenario.input));
  rows.push({ scenario, delay, drop, noise, distortion, gateTransitions: result.gateTransitions });
  if (flag("--verbose") && drop.events.length) console.log(`
${scenario.id}: ${drop.events.map((e) => `${(e.atMs / 1000).toFixed(2)}s/${e.ms.toFixed(0)}ms`).join(" ")}`);
  else process.stdout.write(".");
}
await browser.close();
console.log("\n");

const header = ["cenário", "atraso ms", "cortes", "ms cortados", "ganho dB", "ruído in", "ruído out", "redução abs", "redução rel. à fala", "LSD dB", ">4 kHz dB", "gate ±"];
const table = rows.map(({ scenario, delay, drop, noise, distortion, gateTransitions }) => [
  scenario.id, fmt((delay * 1000) / SAMPLE_RATE), String(drop.count), fmt(drop.totalMs, 0), fmt(drop.gainDb), fmt(noise.noiseInDb), fmt(noise.noiseOutDb), fmt(noise.absoluteDb), fmt(noise.relativeDb), fmt(distortion.lsdDb, 2), fmt(distortion.highBandDb), scenario.profile === "off" && scenario.gate === "studio" ? "—" : String(gateTransitions),
]);
const widths = header.map((title, column) => Math.max(title.length, ...table.map((row) => row[column].length)));
const line = (cells) => "| " + cells.map((cell, column) => cell.padEnd(widths[column])).join(" | ") + " |";
const report = [line(header), "|" + widths.map((w) => "-".repeat(w + 2)).join("|") + "|", ...table.map(line)].join("\n");
if (!flag("--summary")) console.log(report);
writeFileSync(join(outDir, "report.md"), report + "\n");
// Resumo por perfil: soma de cortes e média da redução relativa à fala por ruído.
const summary = new Map();
for (const { scenario, drop, noise, distortion } of rows) {
  const key = scenario.id.split("_")[0];
  const entry = summary.get(key) ?? { cuts: 0, ms: 0, lsd: [], byNoise: {}, byLevel: {} };
  entry.cuts += drop.count; entry.ms += drop.totalMs; entry.lsd.push(distortion.lsdDb);
  entry.byLevel[scenario.levelName] = (entry.byLevel[scenario.levelName] ?? 0) + drop.count;
  (entry.byNoise[scenario.noiseName] ??= []).push(noise.relativeDb);
  summary.set(key, entry);
}
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
console.log("\nResumo (redução rel. à fala = média dos níveis):");
for (const [key, entry] of summary) console.log(`  ${key.padEnd(18)} cortes ${String(entry.cuts).padStart(3)} (${fmt(entry.ms, 0).padStart(4)} ms; por nível ${Object.entries(entry.byLevel).map(([level, count]) => `${level}:${count}`).join(" ")}) · ${Object.entries(entry.byNoise).map(([name, values]) => `${name} ${fmt(mean(values))} dB`).join(" · ")} · LSD ${fmt(mean(entry.lsd), 2)}`);
writeFileSync(join(outDir, "report.json"), JSON.stringify(rows.map(({ scenario, delay, drop, noise, distortion, gateTransitions }) => ({ id: scenario.id, delay, drop, noise, distortion, gateTransitions })), null, 2));

// Filtro nativo do navegador (o que o "Desligado" usa): o Chromium só
// injeta áudio de arquivo pelo dispositivo falso, em tempo real.
if (flag("--native")) {
  const noisy = scenarios.find((s) => s.noiseName === "ventilador" && s.levelName === "-24") ?? scenarios.find((s) => s.noiseName !== "limpo");
  const wavPath = join(outDir, "native-input.wav");
  writeFileSync(wavPath, encodeWav(noisy.input));
  const seconds = Math.ceil(length / SAMPLE_RATE) + 1;
  console.log(`\nFiltro nativo (getUserMedia, ${noisy.noiseName} ${noisy.levelName} dB, ${seconds} s em tempo real cada):`);
  for (const noiseSuppression of [false, true]) {
    const native = await launch(["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wavPath}`]);
    const id = `native-ns-${noiseSuppression ? "on" : "off"}`;
    await native.evaluate(`window.captureNative(${JSON.stringify({ id, noiseSuppression, autoGainControl: false, seconds })})`);
    await native.close();
    // O dispositivo falso toca o WAV em loop e a captura começa num ponto
    // qualquer dele: acha a rotação (raw[n] ≈ entrada[n + d]) e desfaz.
    const raw = outputs.get(id);
    const twice = new Float32Array(length * 2); twice.set(noisy.input); twice.set(noisy.input, length);
    const rotation = estimateDelay(raw.subarray(0, length), twice, length);
    const output = new Float32Array(length);
    for (let m = 0; m < length; m++) { const n = m - rotation < 0 ? m - rotation + length : m - rotation; output[m] = n < raw.length ? raw[n] : 0; }
    const noise = noiseReduction(noisy.clean, noisy.input, output);
    const drop = dropouts(noisy.clean, output, { noise: noisy.noise });
    writeFileSync(join(outDir, `${id}.wav`), encodeWav(output));
    console.log(`  noiseSuppression: ${noiseSuppression} → redução abs ${fmt(noise.absoluteDb)} dB, relativa à fala ${fmt(noise.relativeDb)} dB, cortes ${drop.count} (${fmt(drop.totalMs, 0)} ms)`);
  }
}
server.close();

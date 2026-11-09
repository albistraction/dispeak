// Banco de testes de WebRTC em navegador real (auditoria de transmissão de 2026-11-09).
//
// O que `node --test` não alcança: codificar e decodificar de verdade. Aqui um Chrome/Edge sem janela (DevTools
// Protocol pelo WebSocket global do Node, sem dependência — mesmo padrão de scripts/voice-bench.mjs) roda
// conexões WebRTC locais com a câmera e o microfone falsos do navegador e mede pelo getStats():
//
//   e2ee-h264 / e2ee-vp8   o MESMO worker de criptografia do app (E2EE_WORKER_SOURCE): quem tem a chave decodifica;
//                          quem recebe os mesmos quadros sem decifrar não decodifica (prova de que a cifra é real);
//                          a rotação de chave não congela quem ficou e corta quem saiu.
//   simulcast              a oferta de duas camadas (f/h) com H.264 que o SFU recebe é aceita pelo navegador.
//   call                   uma chamada de voz+vídeo; com --netem (Linux + sudo), repetida sob atraso, perda,
//                          jitter e banda limitada (tc/netem na interface de loopback), comparando as métricas.
//   relay-tls              com DISPEAK_ICE_SERVERS (o JSON de /api/calls/{id}/ice-servers), força o relay e só a
//                          rota TLS 443 que pickTurnUrls escolhe: prova que o firewall "só HTTPS" conecta.
//
// Uso: npm run test:webrtc [-- --only e2ee-h264,call] [-- --netem] [-- --json relatorio.json]
// Navegador: DISPEAK_BROWSER, ou o primeiro Chrome/Edge encontrado. Sai com código 1 se algum critério falhar.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { E2EE_WORKER_SOURCE } from "../app/room-client/e2ee.ts";
import { safeTurnServers } from "../app/room-client/rtc-config.ts";
import { simulcastLowLayer } from "../app/screen-quality.ts";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => { const index = args.indexOf(`--${name}`); return index >= 0 ? args[index + 1] : null; };
const only = option("only")?.split(",").map((item) => item.trim()).filter(Boolean) ?? null;
const wants = (name) => !only || only.includes(name);

// Perfis de rede (tc netem na loopback). A ordem importa: cada um substitui o anterior.
const NETEM_PROFILES = [
  { id: "base", netem: null, label: "sem degradação" },
  { id: "latencia", netem: "delay 150ms 30ms distribution normal", label: "150 ms ± 30 ms" },
  { id: "perda-3", netem: "loss 3%", label: "3 % de perda" },
  { id: "perda-10", netem: "loss 10%", label: "10 % de perda" },
  { id: "banda-1m", netem: "rate 1mbit", label: "1 Mbps" },
  { id: "oscilacao", netem: "delay 80ms 60ms loss 2% 25%", label: "jitter alto + perda em rajada" },
];

const PAGE = String.raw`<!doctype html><meta charset="utf-8"><title>dispeak webrtc harness</title><body>
<script>
const SUPPORT = typeof RTCRtpScriptTransform === "function" ? "script" : ("createEncodedStreams" in RTCRtpSender.prototype ? "legacy" : null);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let nextTransformId = 1;
function attach(worker, target, options) {
  const withId = Object.assign({}, options, { id: nextTransformId++ });
  if (SUPPORT === "script") { target.transform = new RTCRtpScriptTransform(worker, withId); return; }
  const streams = target.createEncodedStreams();
  worker.postMessage({ type: "stream", readable: streams.readable, writable: streams.writable, options: withId }, [streams.readable, streams.writable]);
}
function peer(config, transformed) { return new RTCPeerConnection(Object.assign({}, config, transformed && SUPPORT === "legacy" ? { encodedInsertableStreams: true } : {})); }
async function connect(a, b) {
  a.onicecandidate = (event) => { if (event.candidate) b.addIceCandidate(event.candidate).catch(() => {}); };
  b.onicecandidate = (event) => { if (event.candidate) a.addIceCandidate(event.candidate).catch(() => {}); };
  const offer = await a.createOffer();
  await a.setLocalDescription(offer);
  await b.setRemoteDescription(offer);
  const answer = await b.createAnswer();
  await b.setLocalDescription(answer);
  await a.setRemoteDescription(answer);
}
function preferCodec(transceiver, mime) {
  const codecs = RTCRtpReceiver.getCapabilities(transceiver.sender.track.kind).codecs;
  const preferred = codecs.filter((codec) => codec.mimeType.toLowerCase() === mime.toLowerCase());
  if (!preferred.length) throw new Error("codec indisponível: " + mime);
  transceiver.setCodecPreferences([...preferred, ...codecs.filter((codec) => !preferred.includes(codec))]);
}
function sink(track) { const element = document.createElement(track.kind); element.muted = true; element.autoplay = true; element.srcObject = new MediaStream([track]); document.body.append(element); element.play().catch(() => {}); return element; }
// Luminância da metade de cima de um <video> (as faixas de cor estáticas de patternTrack), reduzida a 64×18: compara
// o que chegou com a fonte local sem depender do atraso entre as duas (o xadrez de baixo se mexe). framesDecoded não prova a
// cifra — o decodificador H.264 transforma fatias embaralhadas em imagem lixo sem erro —, a imagem prova.
function luma(video) {
  const canvas = document.createElement("canvas"); canvas.width = 64; canvas.height = 18;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(video, 0, 0, video.videoWidth, video.videoHeight / 2, 0, 0, 64, 18);
  const data = context.getImageData(0, 0, 64, 18).data, out = new Float32Array(64 * 18);
  for (let index = 0; index < out.length; index++) out[index] = 0.299 * data[index * 4] + 0.587 * data[index * 4 + 1] + 0.114 * data[index * 4 + 2];
  return out;
}
function snapshot(video) { const canvas = document.createElement("canvas"); canvas.width = 480; canvas.height = 270; canvas.getContext("2d").drawImage(video, 0, 0, 480, 270); return canvas.toDataURL("image/png"); }
function lumaDiff(a, b) { let sum = 0; for (let index = 0; index < a.length; index++) sum += Math.abs(a[index] - b[index]); return sum / a.length; }
async function inbound(pc) {
  const out = {};
  const report = await pc.getStats();
  const codecs = new Map();
  report.forEach((stat) => { if (stat.type === "codec") codecs.set(stat.id, stat.mimeType); });
  report.forEach((stat) => {
    if (stat.type !== "inbound-rtp") return;
    out[stat.kind] = { codec: codecs.get(stat.codecId) || null, packetsReceived: stat.packetsReceived || 0, packetsLost: stat.packetsLost || 0, framesDecoded: stat.framesDecoded || 0, framesDropped: stat.framesDropped || 0, freezeCount: stat.freezeCount || 0, fps: stat.framesPerSecond || 0, width: stat.frameWidth || 0, jitterMs: (stat.jitter || 0) * 1000, concealed: stat.totalSamplesReceived ? (stat.concealedSamples || 0) / stat.totalSamplesReceived : null };
  });
  return out;
}
async function selectedRoute(pc) {
  const report = await pc.getStats();
  let pair = null;
  report.forEach((stat) => { if (stat.type === "transport" && stat.selectedCandidatePairId) pair = report.get(stat.selectedCandidatePairId); });
  const local = pair && report.get(pair.localCandidateId);
  return local ? { candidateType: local.candidateType, protocol: local.protocol, relayProtocol: local.relayProtocol || null, url: local.url || null, rttMs: (pair.currentRoundTripTime || 0) * 1000 } : null;
}
// Fonte de vídeo de alto contraste em movimento (faixas de cor + xadrez que anda). A câmera falsa do Chrome é um
// fundo verde liso, e H.264 corrompido também decodifica verde: compará-las não provaria nada.
function patternTrack() {
  const canvas = document.createElement("canvas"); canvas.width = 1280; canvas.height = 720;
  const context = canvas.getContext("2d");
  const colors = ["#ffffff", "#ffff00", "#00ffff", "#00ff00", "#ff00ff", "#ff0000", "#0000ff", "#000000"];
  let frame = 0;
  const paint = () => {
    frame++;
    colors.forEach((color, index) => { context.fillStyle = color; context.fillRect(index * 160, 0, 160, 360); });
    for (let y = 0; y < 6; y++) for (let x = 0; x < 20; x++) { context.fillStyle = (x + y + Math.floor(frame / 10)) % 2 ? "#000" : "#fff"; context.fillRect(x * 64 + (frame % 64), 360 + y * 60, 64, 60); }
  };
  paint();
  const timer = setInterval(paint, 33);
  const track = canvas.captureStream(30).getVideoTracks()[0];
  track.addEventListener("ended", () => clearInterval(timer));
  return track;
}
function keyBytes(seed) { return new Uint8Array(16).map((_, index) => (index * 37 + seed) & 255); }

window.scenarios = {
  // A cifra é real, decodifica com a chave, não decodifica sem ela, e a rotação não congela quem ficou.
  async e2ee(mime) {
    if (!SUPPORT) return { skipped: "navegador sem Encoded Transform" };
    const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    const media = new MediaStream([patternTrack(), ...microphone.getAudioTracks()]);
    const worker = new Worker("/e2ee-worker.js");
    let workerStats = null;
    worker.onmessage = (event) => { if (event.data && event.data.type === "stats") workerStats = event.data.counters; };
    worker.postMessage({ type: "send-key", keyId: 1, raw: keyBytes(1) });
    worker.postMessage({ type: "recv-key", sender: "ficou", keyId: 1, raw: keyBytes(1) });
    worker.postMessage({ type: "recv-key", sender: "saiu", keyId: 1, raw: keyBytes(1) });
    const legs = { ficou: "decifra", saiu: "decifra", semChave: "cru" };
    const pcs = {}, videos = {};
    const local = sink(media.getVideoTracks()[0]);
    for (const [name, mode] of Object.entries(legs)) {
      const sender = peer({}, true), receiver = peer({}, mode === "decifra");
      for (const track of media.getTracks()) {
        const transceiver = sender.addTransceiver(track, { direction: "sendonly" });
        if (track.kind === "video") preferCodec(transceiver, mime);
        attach(worker, transceiver.sender, { mode: "send", kind: track.kind });
      }
      receiver.ontrack = (event) => {
        if (mode === "decifra") attach(worker, event.receiver, { mode: "recv", kind: event.track.kind, sender: name, requireEncrypted: true });
        const element = sink(event.track);
        if (event.track.kind === "video") videos[name] = element;
      };
      await connect(sender, receiver);
      pcs[name] = receiver;
    }
    await sleep(5000);
    const before = { ficou: await inbound(pcs.ficou), saiu: await inbound(pcs.saiu) };
    // Rotação como no app: a chave nova chega a quem ficou, e só depois quem transmite passa a cifrar com ela.
    worker.postMessage({ type: "recv-key", sender: "ficou", keyId: 2, raw: keyBytes(2) });
    await sleep(300);
    worker.postMessage({ type: "send-key", keyId: 2, raw: keyBytes(2) });
    await sleep(5000);
    const after = { ficou: await inbound(pcs.ficou), saiu: await inbound(pcs.saiu), semChave: await inbound(pcs.semChave) };
    // Média de 5 amostras da diferença para a fonte (0 = idêntica; a fonte se mexe, então o normal não é zero).
    const image = { ficou: 0, semChave: 0 };
    for (let sample = 0; sample < 5; sample++) {
      const source = luma(local);
      image.ficou += lumaDiff(source, luma(videos.ficou)) / 5;
      image.semChave += lumaDiff(source, luma(videos.semChave)) / 5;
      await sleep(150);
    }
    const snapshots = { fonte: snapshot(local), ficou: snapshot(videos.ficou), semChave: snapshot(videos.semChave) };
    media.getTracks().forEach((track) => track.stop());
    Object.values(pcs).forEach((pc) => pc.close());
    worker.terminate();
    return { support: SUPPORT, before, after, image, workerStats, snapshots };
  },
  async simulcast() {
    const media = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, frameRate: 30 } });
    const pc = new RTCPeerConnection();
    const transceiver = pc.addTransceiver(media.getVideoTracks()[0], { direction: "sendonly", sendEncodings: [
      { rid: "f", maxBitrate: 2500000, maxFramerate: 30, scaleResolutionDownBy: 1 },
      { rid: "h", maxBitrate: 625000, maxFramerate: 30, scaleResolutionDownBy: 2 },
    ] });
    preferCodec(transceiver, "video/H264");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const encodings = transceiver.sender.getParameters().encodings.map((encoding) => ({ rid: encoding.rid, scale: encoding.scaleResolutionDownBy, maxBitrate: encoding.maxBitrate }));
    media.getTracks().forEach((track) => track.stop());
    pc.close();
    return { simulcastLine: (offer.sdp.match(/a=simulcast:[^\r\n]+/) || [null])[0], rids: offer.sdp.match(/a=rid:[^\r\n]+/g) || [], encodings };
  },
  // Codifica de verdade as duas camadas (não só a oferta): a resposta do receptor ganha a=simulcast:recv, o truque
  // usado para testar simulcast sem SFU. Mede, por rid, a resolução, o fps e o encoder de cada camada.
  async simulcastEncode(mime, layers, contentHint) {
    const track = patternTrack();
    track.contentHint = contentHint;
    const sender = new RTCPeerConnection(), receiver = new RTCPeerConnection();
    const transceiver = sender.addTransceiver(track, { direction: "sendonly", sendEncodings: layers });
    preferCodec(transceiver, mime);
    sender.onicecandidate = (event) => { if (event.candidate) receiver.addIceCandidate(event.candidate).catch(() => {}); };
    receiver.onicecandidate = (event) => { if (event.candidate) sender.addIceCandidate(event.candidate).catch(() => {}); };
    const offer = await sender.createOffer();
    await sender.setLocalDescription(offer);
    // o receptor (Chrome não recebe simulcast) vê uma oferta sem rid/simulcast; o transmissor vê a resposta com eles
    const CRLF = String.fromCharCode(13, 10);
    const stripSimulcast = (sdp) => sdp.split(CRLF).filter((line) => !line.startsWith("a=rid:") && !line.startsWith("a=simulcast:")).join(CRLF);
    await receiver.setRemoteDescription({ type: "offer", sdp: stripSimulcast(offer.sdp) });
    const answer = await receiver.createAnswer();
    await receiver.setLocalDescription(answer);
    const rids = layers.map((layer) => layer.rid);
    const lines = answer.sdp.split(CRLF);
    const videoAt = lines.findIndex((line) => line.startsWith("m=video"));
    let insertAt = lines.findIndex((line, index) => index > videoAt && line.startsWith("m="));
    if (insertAt < 0) insertAt = lines.length - 1; // a última linha é vazia (SDP termina em CRLF)
    lines.splice(insertAt, 0, ...rids.map((rid) => "a=rid:" + rid + " recv"), "a=simulcast:recv " + rids.join(";"));
    const munged = lines.join(CRLF);
    await sender.setRemoteDescription({ type: "answer", sdp: munged });
    await sleep(8000);
    const report = await sender.getStats();
    const out = [];
    report.forEach((stat) => { if (stat.type === "outbound-rtp" && stat.kind === "video") out.push({ rid: stat.rid || null, width: stat.frameWidth || 0, height: stat.frameHeight || 0, fps: stat.framesPerSecond || 0, framesEncoded: stat.framesEncoded || 0, kbps: Math.round((stat.targetBitrate || 0) / 1000), encoder: stat.encoderImplementation || null, limitation: stat.qualityLimitationReason || null }); });
    track.stop(); sender.close(); receiver.close();
    return out.sort((a, b) => String(a.rid).localeCompare(String(b.rid)));
  },
  async call(seconds) {
    const media = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, frameRate: 30 }, audio: true });
    const a = new RTCPeerConnection(), b = new RTCPeerConnection();
    media.getTracks().forEach((track) => a.addTrack(track, media));
    b.ontrack = (event) => sink(event.track);
    const started = performance.now();
    await connect(a, b);
    while (b.connectionState !== "connected" && performance.now() - started < 10000) await sleep(50);
    const connectMs = Math.round(performance.now() - started);
    await sleep(seconds * 1000);
    const stats = await inbound(b);
    const route = await selectedRoute(b);
    media.getTracks().forEach((track) => track.stop());
    a.close(); b.close();
    return { connectMs, route, stats };
  },
  async relay(iceServers) {
    const media = await navigator.mediaDevices.getUserMedia({ audio: true });
    const config = { iceServers, iceTransportPolicy: "relay" };
    const a = new RTCPeerConnection(config), b = new RTCPeerConnection(config);
    media.getTracks().forEach((track) => a.addTrack(track, media));
    b.ontrack = (event) => sink(event.track);
    const started = performance.now();
    await connect(a, b);
    while (b.connectionState !== "connected" && b.connectionState !== "failed" && performance.now() - started < 20000) await sleep(100);
    const state = b.connectionState;
    await sleep(3000);
    const result = { state, connectMs: Math.round(performance.now() - started) - 3000, route: await selectedRoute(a), stats: await inbound(b) };
    media.getTracks().forEach((track) => track.stop());
    a.close(); b.close();
    return result;
  },
};
window.harnessReady = true;
</script>`;

const server = createServer((request, response) => {
  const url = new URL(request.url, "http://x");
  const send = (status, type, body) => { response.writeHead(status, { "content-type": type, "cache-control": "no-store" }); response.end(body); };
  if (url.pathname === "/") return send(200, "text/html", PAGE);
  if (url.pathname === "/e2ee-worker.js") return send(200, "text/javascript", E2EE_WORKER_SOURCE);
  send(404, "text/plain", "");
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

function findBrowser() {
  const candidates = [process.env.DISPEAK_BROWSER, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error("Nenhum Chrome/Edge encontrado. Defina DISPEAK_BROWSER.");
  return found;
}

async function launch() {
  const profileDir = join(tmpdir(), `dispeak-webrtc-${process.pid}-${Date.now()}`);
  mkdirSync(profileDir, { recursive: true });
  const port = 9300 + Math.floor(Math.random() * 500);
  const child = spawn(findBrowser(), ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "about:blank"], { stdio: "ignore" });
  let version = null;
  for (let attempt = 0; attempt < 100 && !version; attempt++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await new Promise((ok) => setTimeout(ok, 100)); }
  }
  if (!version) { child.kill(); throw new Error("O navegador não abriu a porta de depuração."); }
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((target) => target.type === "page");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.addEventListener("open", ok, { once: true }); socket.addEventListener("error", fail, { once: true }); });
  let nextId = 1;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data));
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
  for (let attempt = 0; attempt < 100 && !(await evaluate("window.harnessReady === true").catch(() => false)); attempt++) await new Promise((ok) => setTimeout(ok, 100));
  const close = async () => {
    socket.close();
    const exited = new Promise((ok) => child.once("exit", ok));
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill();
    await Promise.race([exited, new Promise((ok) => setTimeout(ok, 5000))]);
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch { /* perfil temporário: o SO limpa */ }
  };
  return { evaluate, version: version.Browser, close };
}

// tc/netem na loopback (precisa de root sem senha: sudo -n). Só Linux.
function netem(rule) {
  const run = (command) => spawnSync("sudo", ["-n", "tc", ...command], { encoding: "utf8" });
  if (!rule) { run(["qdisc", "del", "dev", "lo", "root"]); return true; }
  const result = run(["qdisc", "replace", "dev", "lo", "root", "netem", ...rule.split(" ")]);
  if (result.status !== 0) throw new Error(`tc netem falhou (${rule}): ${result.stderr.trim()}`);
  return true;
}

const results = { browser: null, startedAt: new Date().toISOString(), scenarios: {} };
const failures = [];
const check = (scenario, condition, message) => { if (!condition) failures.push(`${scenario}: ${message}`); };

const browser = await launch();
results.browser = browser.version;
console.log(`Navegador: ${browser.version}`);
try {
  for (const [name, mime] of [["e2ee-h264", "video/H264"], ["e2ee-vp8", "video/VP8"]]) {
    if (!wants(name)) continue;
    const result = await browser.evaluate(`window.scenarios.e2ee(${JSON.stringify(mime)})`);
    results.scenarios[name] = result;
    if (result.skipped) { console.log(`${name}: pulado (${result.skipped})`); continue; }
    const { before, after, image, workerStats, snapshots } = result;
    delete result.snapshots; // não vai para o JSON (grande); --snapshots <pasta> salva os PNGs
    const snapshotDir = option("snapshots");
    if (snapshotDir) { mkdirSync(snapshotDir, { recursive: true }); for (const [label, url] of Object.entries(snapshots)) writeFileSync(join(snapshotDir, `${name}-${label}.png`), Buffer.from(url.split(",")[1], "base64")); }
    const stayedGrowth = after.ficou.video.framesDecoded - before.ficou.video.framesDecoded;
    const leftGrowth = after.saiu.video.framesDecoded - before.saiu.video.framesDecoded;
    console.log(`${name} (${result.support}): com chave ${after.ficou.video.framesDecoded} quadros (${after.ficou.video.codec}, ${after.ficou.video.width}px, ${after.ficou.video.fps} fps), +${stayedGrowth} depois da rotação, ${after.ficou.video.freezeCount} congelamento(s) · quem saiu +${leftGrowth} · sem decifrar ${after.semChave.video.framesDecoded} · diferença de imagem para a fonte: com chave ${image.ficou.toFixed(1)}, sem decifrar ${image.semChave.toFixed(1)} (0–255)`);
    console.log(`  worker: ${JSON.stringify(workerStats)}`);
    check(name, after.ficou.video.framesDecoded > 100, `quem tem a chave decodificou só ${after.ficou.video.framesDecoded} quadros`);
    check(name, (after.ficou.video.codec ?? "").toLowerCase() === mime.toLowerCase(), `codec negociado ${after.ficou.video.codec}, esperado ${mime}`);
    check(name, stayedGrowth > 60, `a rotação de chave congelou quem ficou (+${stayedGrowth} quadros em 5 s)`);
    check(name, leftGrowth < 15, `quem saiu continuou decodificando depois da rotação (+${leftGrowth} quadros)`);
    // A prova da cifra é a imagem: sem decifrar ela não se parece com a fonte; com a chave, parece.
    check(name, image.ficou < 25, `a imagem decifrada não se parece com a fonte (diferença ${image.ficou.toFixed(1)})`);
    check(name, image.semChave > image.ficou * 2 + 15, `sem decifrar a imagem ainda se parece com a fonte (diferença ${image.semChave.toFixed(1)} contra ${image.ficou.toFixed(1)}): a cifra não está valendo?`);
    check(name, (after.ficou.audio.concealed ?? 1) < 0.1, `áudio com chave reconstruído demais (${pct(after.ficou.audio.concealed)})`);
    check(name, (workerStats?.droppedInvalid ?? 0) === 0, `${workerStats?.droppedInvalid} quadro(s) não autenticaram`);
  }

  if (wants("simulcast")) {
    const result = await browser.evaluate("window.scenarios.simulcast()");
    results.scenarios.simulcast = result;
    console.log(`simulcast: ${result.simulcastLine} · ${result.rids.join(" | ")} · ${JSON.stringify(result.encodings)}`);
    check("simulcast", result.simulcastLine === "a=simulcast:send f;h", `linha de simulcast ${result.simulcastLine}`);
    check("simulcast", result.encodings.length === 2 && result.encodings[1].scale === 2, "o navegador não manteve as duas camadas");
  }

  if (wants("simulcast-encode")) {
    // Nitidez: camada de reserva na MESMA resolução e com menos fps (texto legível); movimento: metade da resolução.
    const variants = {
      "nitidez (h = resolução cheia, poucos fps)": { hint: "detail", layers: [{ rid: "f", maxBitrate: 8000000, maxFramerate: 30, scaleResolutionDownBy: 1 }, { rid: "h", ...simulcastLowLayer(8000000, 30, false) }] },
      "movimento (h = metade da resolução)": { hint: "motion", layers: [{ rid: "f", maxBitrate: 4500000, maxFramerate: 30, scaleResolutionDownBy: 1 }, { rid: "h", ...simulcastLowLayer(4500000, 30, true) }] },
    };
    results.scenarios["simulcast-encode"] = {};
    for (const [label, variant] of Object.entries(variants)) {
      const layers = await browser.evaluate(`window.scenarios.simulcastEncode("video/H264", ${JSON.stringify(variant.layers)}, "${variant.hint}")`);
      results.scenarios["simulcast-encode"][label] = layers;
      console.log(`simulcast-encode [${label}]: ${layers.map((layer) => `${layer.rid} ${layer.width}x${layer.height} ${layer.fps} fps ${layer.kbps} kbps ${layer.encoder} (${layer.limitation})`).join(" · ")}`);
      const [full, low] = layers;
      check("simulcast-encode", layers.length === 2 && full.framesEncoded > 0 && low.framesEncoded > 0, `[${label}] o navegador não codificou as duas camadas (${JSON.stringify(layers)})`);
      if (variant.hint === "detail") check("simulcast-encode", low.width === full.width && low.fps <= 10, `[${label}] a camada de reserva não ficou na resolução cheia com fps baixo (${low.width}px, ${low.fps} fps)`);
      else check("simulcast-encode", low.width > 0 && low.width <= full.width / 2 + 2, `[${label}] a camada de reserva não ficou na metade da resolução (${low.width}px)`);
    }
  }

  if (wants("call")) {
    const profiles = flag("netem") ? NETEM_PROFILES : NETEM_PROFILES.slice(0, 1);
    if (flag("netem") && process.platform !== "linux") throw new Error("--netem só existe no Linux (tc/netem).");
    results.scenarios.call = {};
    try {
      for (const profile of profiles) {
        if (flag("netem")) netem(profile.netem);
        const result = await browser.evaluate("window.scenarios.call(12)");
        results.scenarios.call[profile.id] = { label: profile.label, ...result };
        const video = result.stats.video ?? {}, audio = result.stats.audio ?? {};
        console.log(`call [${profile.label}]: conectou em ${result.connectMs} ms · vídeo ${video.fps} fps ${video.width}px, ${video.freezeCount} congelamento(s), ${video.framesDropped} descartado(s) · áudio jitter ${Math.round(audio.jitterMs ?? 0)} ms, reconstruído ${pct(audio.concealed)}`);
        if (profile.id === "base") {
          check("call", result.connectMs < 5000, `demorou ${result.connectMs} ms para conectar`);
          check("call", (audio.concealed ?? 1) < 0.02, `áudio reconstruído ${pct(audio.concealed)} sem degradação nenhuma`);
          check("call", video.freezeCount === 0, `${video.freezeCount} congelamento(s) sem degradação nenhuma`);
        }
        // A voz é a prioridade: inteligível (≤ 15 % reconstruído) mesmo nos perfis ruins, exceto banda abaixo do vídeo.
        if (profile.id === "perda-3" || profile.id === "latencia") check(`call/${profile.id}`, (audio.concealed ?? 1) < 0.15, `áudio reconstruído ${pct(audio.concealed)}`);
      }
    } finally { if (flag("netem")) netem(null); }
  }

  if (wants("relay-tls") && process.env.DISPEAK_ICE_SERVERS) {
    // O mesmo filtro do app: só as URLs que pickTurnUrls escolhe, e dessas só a TLS — o firewall "só HTTPS".
    const raw = JSON.parse(existsSync(process.env.DISPEAK_ICE_SERVERS) ? (await import("node:fs")).readFileSync(process.env.DISPEAK_ICE_SERVERS, "utf8") : process.env.DISPEAK_ICE_SERVERS);
    const turn = safeTurnServers(Array.isArray(raw) ? raw : raw.iceServers);
    const tlsOnly = turn.map((server) => ({ ...server, urls: server.urls.filter((url) => url.startsWith("turns:")) })).filter((server) => server.urls.length);
    const result = await browser.evaluate(`window.scenarios.relay(${JSON.stringify(tlsOnly)})`);
    results.scenarios["relay-tls"] = { urls: tlsOnly.flatMap((server) => server.urls), ...result };
    console.log(`relay-tls: ${tlsOnly.flatMap((server) => server.urls).join(", ")} → ${result.state} em ${result.connectMs} ms, rota ${JSON.stringify(result.route)}`);
    check("relay-tls", tlsOnly.some((server) => server.urls.some((url) => /:443\?/.test(url))), "pickTurnUrls não escolheu a rota TLS 443");
    check("relay-tls", result.state === "connected" && result.route?.relayProtocol === "tls", `não conectou pelo relay TLS (${result.state}, ${result.route?.relayProtocol})`);
  } else if (wants("relay-tls") && only?.includes("relay-tls")) console.log("relay-tls: pulado (defina DISPEAK_ICE_SERVERS com a resposta de /api/calls/{id}/ice-servers)");
} finally {
  await browser.close();
  server.close();
}

function pct(value) { return value === null || value === undefined ? "—" : `${(value * 100).toFixed(1)} %`; }

const jsonPath = option("json");
if (jsonPath) writeFileSync(jsonPath, JSON.stringify({ ...results, failures }, null, 2));
if (failures.length) { console.error(`\n${failures.length} critério(s) falharam:\n- ${failures.join("\n- ")}`); process.exit(1); }
console.log("\nTodos os critérios passaram.");

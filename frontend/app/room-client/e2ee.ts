// Criptografia ponta a ponta da mídia que passa pelo Cloudflare Realtime SFU (ADR 0004).
//
// O SFU termina o SRTP: sem isto a tela e a webcam ficam decifradas dentro da Cloudflare. Aqui cada quadro
// codificado é cifrado no navegador de quem transmite (AES-GCM, chave entregue pelo datachannel P2P, que o
// backend e a Cloudflare não leem) e decifrado no navegador de quem assiste. O SFU encaminha bytes que não
// consegue ler.
//
// Três partes:
// - E2EE_WORKER_SOURCE: o código que roda no worker das transformações (string JS carregada por Blob, mesmo
//   padrão dos worklets de voz). Exportado para os testes executarem o MESMO código em Node
//   (tests/e2ee.test.mjs) e o banco de testes em navegador real (frontend/scripts/webrtc-harness.mjs).
// - E2eeKeyStore: as chaves (a minha e as de cada participante), sem DOM. Sobrevive à troca de sessão do SFU.
// - FrameCryptor: liga um worker às faixas de uma RTCPeerConnection (RTCRtpScriptTransform; no Chromium
//   antigo, createEncodedStreams).

/** Desliga a criptografia das faixas do SFU (reversão do ADR 0004). */
export const SFU_E2EE_ENABLED = true;
/** Quem transmite só passa a cifrar com a chave nova depois disso: tempo para ela chegar a todos pelo datachannel. */
export const E2EE_ROTATION_DELAY_MS = 1_500;
/** Chaves guardadas por participante (a atual e as anteriores ainda em trânsito). */
export const E2EE_KEYS_PER_SENDER = 4;
/** Intervalo mínimo entre dois pedidos de chave ao mesmo participante. */
export const E2EE_KEY_REQUEST_COOLDOWN_MS = 2_000;
export const E2EE_KEY_BYTES = 16;

export const E2EE_WORKER_SOURCE = String.raw`"use strict";
const MAGIC0 = 0xd1, MAGIC1 = 0x5e, MODE_H264 = 0x41, MODE_PREFIX = 0x42;
// [IV 12][keyId 1][bytes em claro 1][modo 1][MAGIC0][MAGIC1]
const TRAILER = 17, TAG = 16, SLICE_CLEAR = 4, KEEP_KEYS = ${E2EE_KEYS_PER_SENDER};
// SPS, PPS, AUD, extensão de SPS e subset SPS: parâmetros do codificador, sem imagem. Ficam em claro porque
// o depacketizador H.264 do receptor os lê ANTES de decifrar.
const CLEAR_NAL_TYPES = new Set([7, 8, 9, 13, 15]);
const PAD = Uint8Array.of(0x80);

function concat(parts) {
  let size = 0;
  for (const part of parts) size += part.length;
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

// Emulation prevention do H.264: depois de dois zeros, um byte <= 3 ganha um 0x03 antes. O texto cifrado é
// aleatório e formaria códigos de início (00 00 01) no meio do quadro, que o empacotador leria como NAL nova.
function escapeRbsp(src) {
  const out = new Uint8Array(src.length + (src.length >> 1) + 1);
  let o = 0, zeros = 0;
  for (let i = 0; i < src.length; i++) {
    const b = src[i];
    if (zeros >= 2 && b <= 3) { out[o++] = 3; zeros = 0; }
    out[o++] = b;
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return out.slice(0, o);
}

function unescapeRbsp(src) {
  const out = new Uint8Array(src.length);
  let o = 0, zeros = 0;
  for (let i = 0; i < src.length; i++) {
    const b = src[i];
    if (zeros >= 2 && b === 3) { zeros = 0; continue; }
    out[o++] = b;
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return out.slice(0, o);
}

function isAnnexB(d) {
  return d.length > 4 && d[0] === 0 && d[1] === 0 && (d[2] === 1 || (d[2] === 0 && d[3] === 1));
}

// Unidades NAL de um quadro Annex B: sc = início do código de início, start = byte de cabeçalho, end = fim.
function findNalus(d) {
  const starts = [];
  for (let i = 0; i + 2 < d.length;) {
    if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 1) {
      starts.push([i > 0 && d[i - 1] === 0 ? i - 1 : i, i + 3]);
      i += 3;
    } else i++;
  }
  return starts.map(([sc, start], k) => ({ sc, start, end: k + 1 < starts.length ? starts[k + 1][0] : d.length }));
}

function encryptedNal(d, nalu) { return nalu.end > nalu.start && !CLEAR_NAL_TYPES.has(d[nalu.start] & 0x1f); }

function nalIv(iv, index) {
  const out = iv.slice();
  out[8] ^= (index >>> 24) & 0xff; out[9] ^= (index >>> 16) & 0xff; out[10] ^= (index >>> 8) & 0xff; out[11] ^= index & 0xff;
  return out;
}

function trailer(iv, keyId, clear, mode) { return concat([iv, Uint8Array.of(keyId & 0xff, clear & 0xff, mode, MAGIC0, MAGIC1)]); }

function readTrailer(bytes) {
  const n = bytes.length;
  if (n < TRAILER || bytes[n - 1] !== MAGIC1 || bytes[n - 2] !== MAGIC0) return null;
  return { iv: bytes.slice(n - TRAILER, n - 5), keyId: bytes[n - 5], clear: bytes[n - 4], mode: bytes[n - 3] };
}

async function gcm(op, key, iv, aad, data) {
  const params = { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 };
  return new Uint8Array(op === "encrypt" ? await crypto.subtle.encrypt(params, key, data) : await crypto.subtle.decrypt(params, key, data));
}

// H.264: cada NAL de imagem é cifrada à parte. Ficam em claro o byte de cabeçalho (tipo da NAL: o SFU acha
// quadro-chave e camada por ele) e, nas fatias, os 4 primeiros bytes do slice header (o depacketizador do
// Chromium lê o pps_id dali antes de decifrar e descarta o IDR se não conseguir). O trailer vai no fim da
// última NAL cifrada; as outras ganham um 0x80 final (byte final nunca zero, senão viraria parte do código
// de início seguinte).
async function encryptH264(d, key, keyId) {
  const nalus = findNalus(d);
  if (!nalus.length || nalus[0].sc !== 0) return undefined;
  const targets = nalus.filter((nalu) => encryptedNal(d, nalu));
  if (!targets.length) return null;
  const last = targets[targets.length - 1];
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const parts = [];
  let index = 0;
  for (const nalu of nalus) {
    parts.push(d.subarray(nalu.sc, nalu.start));
    if (!encryptedNal(d, nalu)) { parts.push(d.subarray(nalu.start, nalu.end)); continue; }
    const header = d.subarray(nalu.start, nalu.start + 1);
    const type = header[0] & 0x1f;
    const rbsp = unescapeRbsp(d.subarray(nalu.start + 1, nalu.end));
    const clear = type >= 1 && type <= 5 ? Math.min(SLICE_CLEAR, rbsp.length) : 0;
    const prefix = rbsp.subarray(0, clear);
    const cipher = await gcm("encrypt", key, nalIv(iv, index++), concat([header, prefix]), rbsp.subarray(clear));
    parts.push(header, escapeRbsp(concat([prefix, cipher, nalu === last ? trailer(iv, keyId, 0, MODE_H264) : PAD])));
  }
  return concat(parts);
}

async function decryptH264(d, getKey) {
  const nalus = findNalus(d);
  const targets = nalus.filter((nalu) => encryptedNal(d, nalu));
  if (!targets.length) return { status: "plain" };
  const last = targets[targets.length - 1];
  const lastRbsp = unescapeRbsp(d.subarray(last.start + 1, last.end));
  const info = readTrailer(lastRbsp);
  if (!info || info.mode !== MODE_H264) return { status: "plain" };
  const key = getKey(info.keyId);
  if (!key) return { status: "missing", keyId: info.keyId };
  const parts = [];
  let index = 0;
  try {
    for (const nalu of nalus) {
      parts.push(d.subarray(nalu.sc, nalu.start));
      if (!encryptedNal(d, nalu)) { parts.push(d.subarray(nalu.start, nalu.end)); continue; }
      const header = d.subarray(nalu.start, nalu.start + 1);
      const type = header[0] & 0x1f;
      let rbsp;
      if (nalu === last) rbsp = lastRbsp.subarray(0, lastRbsp.length - TRAILER);
      else {
        const body = unescapeRbsp(d.subarray(nalu.start + 1, nalu.end));
        if (body[body.length - 1] !== PAD[0]) return { status: "invalid" };
        rbsp = body.subarray(0, body.length - 1);
      }
      if (rbsp.length < TAG) return { status: "invalid" };
      const clear = type >= 1 && type <= 5 ? Math.min(SLICE_CLEAR, rbsp.length - TAG) : 0;
      const prefix = rbsp.subarray(0, clear);
      const plain = await gcm("decrypt", key, nalIv(info.iv, index++), concat([header, prefix]), rbsp.subarray(clear));
      parts.push(header, escapeRbsp(concat([prefix, plain])));
    }
  } catch { return { status: "invalid" }; }
  return { status: "ok", data: concat(parts), keyId: info.keyId };
}

async function encryptPrefix(d, key, keyId, clear) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const head = d.subarray(0, clear);
  const cipher = await gcm("encrypt", key, iv, head, d.subarray(clear));
  return concat([head, cipher, trailer(iv, keyId, clear, MODE_PREFIX)]);
}

async function decryptPrefix(d, info, getKey) {
  const key = getKey(info.keyId);
  if (!key) return { status: "missing", keyId: info.keyId };
  const body = d.subarray(0, d.length - TRAILER);
  if (body.length < info.clear + TAG) return { status: "invalid" };
  const head = body.subarray(0, info.clear);
  try {
    const plain = await gcm("decrypt", key, info.iv, head, body.subarray(info.clear));
    return { status: "ok", data: concat([head, plain]), keyId: info.keyId };
  } catch { return { status: "invalid" }; }
}

// Uint8Array cifrado; null = passa como veio (quadro H.264 só com parâmetros, sem imagem); undefined = não dá
// para cifrar com segurança (descartar, nunca mandar em claro).
async function encryptBytes(d, kind, mimeType, key, keyId) {
  if (kind === "audio") return encryptPrefix(d, key, keyId, Math.min(1, d.length));
  const mime = (mimeType || "").toLowerCase();
  if (mime.includes("h264") || (!mime && isAnnexB(d))) return isAnnexB(d) ? encryptH264(d, key, keyId) : undefined;
  if (mime.includes("vp8") || !mime) return encryptPrefix(d, key, keyId, Math.min((d[0] & 1) === 0 ? 10 : 3, d.length));
  if (mime.includes("av1")) return undefined; // o empacotador do AV1 lê as OBUs; não é usado no SFU
  return encryptPrefix(d, key, keyId, 0);
}

// O receptor não adivinha o codec: o modo vem no trailer. Sem trailer = quadro em claro.
async function decryptBytes(d, getKey) {
  const info = readTrailer(d);
  if (info && info.mode === MODE_PREFIX) return decryptPrefix(d, info, getKey);
  if (isAnnexB(d)) return decryptH264(d, getKey);
  return { status: "plain" };
}

const exported = { encryptBytes, decryptBytes, escapeRbsp, unescapeRbsp, findNalus, isAnnexB };
self.__dispeakE2ee = exported;

// ---- worker ----
const sendKey = { keyId: -1, key: null };
const recvKeys = new Map();
const streams = new Map();
const missingAt = new Map();
// videoMs: tempo total cifrando/decifrando quadros de vídeo; videoMaxMs e videoGapMaxMs (maior intervalo entre dois quadros
// de vídeo que CHEGARAM à transformação) zeram a cada envio de estatística. O intervalo separa engasgo que já chega assim
// (captura, envio, rede, SFU) de engasgo que nasce depois (decodificação, desenho).
// keyframe*: pedidos de quadro-chave do resgate (keyframe-rescue.ts) — feitos, sem API (createEncodedStreams) e recusados.
const counters = { encrypted: 0, decrypted: 0, passedPlain: 0, droppedNoKey: 0, droppedInvalid: 0, droppedPlain: 0, videoFrames: 0, videoMs: 0, videoMaxMs: 0, videoGapMaxMs: 0, keyframeRequests: 0, keyframeUnsupported: 0, keyframeFailed: 0 };
let countersDirty = false;

function importKey(raw) { return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); }
function count(name) { counters[name]++; countersDirty = true; }
function frameStarted(state) {
  if (state.kind !== "video") return 0;
  const now = performance.now();
  if (state.lastFrameAt) counters.videoGapMaxMs = Math.max(counters.videoGapMaxMs, now - state.lastFrameAt);
  state.lastFrameAt = now;
  return now;
}
function frameDone(started) {
  if (!started) return;
  const spent = performance.now() - started;
  counters.videoFrames++; counters.videoMs += spent; counters.videoMaxMs = Math.max(counters.videoMaxMs, spent);
}

async function handleMessage(message) {
  if (!message || typeof message !== "object") return;
  if (message.type === "send-key") { const key = await importKey(message.raw); sendKey.key = key; sendKey.keyId = message.keyId; }
  else if (message.type === "recv-key") {
    const key = await importKey(message.raw);
    let ring = recvKeys.get(message.sender);
    if (!ring) { ring = new Map(); recvKeys.set(message.sender, ring); }
    ring.delete(message.keyId);
    ring.set(message.keyId, key);
    while (ring.size > KEEP_KEYS) ring.delete(ring.keys().next().value);
  }
  else if (message.type === "drop-sender") recvKeys.delete(message.sender);
  else if (message.type === "retarget") { const current = streams.get(message.options.id); if (current) Object.assign(current, message.options); }
  else if (message.type === "stream") pipe(message.readable, message.writable, message.options);
  else if (message.type === "keyframe") requestKeyFrame(streams.get(message.id));
}

// Quem assiste pede quadro-chave a quem transmite (via SFU). Só o RTCRtpScriptTransformer tem essa API.
function requestKeyFrame(state) {
  countersDirty = true;
  const transformer = state && state.transformer;
  if (!transformer || typeof transformer.sendKeyFrameRequest !== "function") { counters.keyframeUnsupported++; return; }
  counters.keyframeRequests++;
  Promise.resolve().then(() => transformer.sendKeyFrameRequest()).catch(() => { counters.keyframeFailed++; countersDirty = true; });
}

function pipe(readable, writable, options, transformer) {
  const state = Object.assign({ sawEncrypted: false, transformer: transformer || null }, options);
  streams.set(options.id, state);
  readable
    .pipeThrough(new TransformStream({ transform: (frame, controller) => (state.mode === "send" ? sendFrame(frame, controller, state) : receiveFrame(frame, controller, state)) }))
    .pipeTo(writable)
    .catch(() => { /* faixa encerrada */ })
    .finally(() => streams.delete(options.id));
}

function mimeOf(frame) {
  try { return frame.getMetadata && frame.getMetadata().mimeType || ""; } catch { return ""; }
}

function setData(frame, bytes) { frame.data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); }

async function sendFrame(frame, controller, state) {
  const data = new Uint8Array(frame.data);
  if (!data.length) { controller.enqueue(frame); return; }
  if (!sendKey.key) { count("droppedNoKey"); return; }
  const started = frameStarted(state);
  const out = await encryptBytes(data, state.kind, mimeOf(frame), sendKey.key, sendKey.keyId);
  frameDone(started);
  if (out === undefined) { count("droppedInvalid"); return; }
  if (out) setData(frame, out);
  count("encrypted");
  controller.enqueue(frame);
}

// Quadro de vídeo descartado aqui (sem chave ou inválido) deixa o decodificador esperando um quadro-chave que o
// navegador só pede ~3 s depois (todos os pacotes chegaram, não há NACK). Pede na hora, no máximo um por segundo.
function keyFrameAfterDrop(state) {
  if (state.kind !== "video" || !state.transformer) return;
  const now = Date.now();
  if (now - (state.lastDropKeyFrameAt || 0) < 1000) return;
  state.lastDropKeyFrameAt = now;
  requestKeyFrame(state);
}

async function receiveFrame(frame, controller, state) {
  const data = new Uint8Array(frame.data);
  if (!data.length) { controller.enqueue(frame); return; }
  const ring = recvKeys.get(state.sender);
  const started = frameStarted(state);
  const result = await decryptBytes(data, (keyId) => (ring ? ring.get(keyId) : undefined));
  frameDone(started);
  if (result.status === "ok") { state.sawEncrypted = true; setData(frame, result.data); count("decrypted"); controller.enqueue(frame); return; }
  if (result.status === "plain") {
    // Depois do primeiro quadro cifrado (ou com E2EE anunciado), quadro em claro é injeção: descarta.
    if (state.sawEncrypted || state.requireEncrypted) { count("droppedPlain"); return; }
    count("passedPlain"); controller.enqueue(frame); return;
  }
  if (result.status === "missing") {
    count("droppedNoKey");
    keyFrameAfterDrop(state);
    const now = Date.now();
    if (now - (missingAt.get(state.sender) || 0) > 1000) { missingAt.set(state.sender, now); self.postMessage({ type: "missing-key", sender: state.sender, keyId: result.keyId }); }
    return;
  }
  count("droppedInvalid");
  keyFrameAfterDrop(state);
}

if (typeof self.postMessage === "function") {
  self.onmessage = (event) => { void handleMessage(event.data); };
  self.onrtctransform = (event) => { const transformer = event.transformer; pipe(transformer.readable, transformer.writable, transformer.options, transformer); };
  setInterval(() => {
    if (!countersDirty) return;
    countersDirty = false;
    self.postMessage({ type: "stats", counters: Object.assign({}, counters) });
    counters.videoMaxMs = 0; counters.videoGapMaxMs = 0;
  }, 1000);
}
`;

// ---------------------------------------------------------------------------------------------------------
// Chaves (sem DOM)

export type E2eeKey = { keyId: number; raw: Uint8Array };
export type E2eeCounters = { encrypted: number; decrypted: number; passedPlain: number; droppedNoKey: number; droppedInvalid: number; droppedPlain: number; videoFrames?: number; videoMs?: number; videoMaxMs?: number; videoGapMaxMs?: number; keyframeRequests?: number; keyframeUnsupported?: number; keyframeFailed?: number };
export type E2eeKeyMessage = { type: "e2ee_key"; keyId: number; key: string };

/** Quem aplica as chaves (um FrameCryptor por sessão do SFU). */
export interface E2eeKeySink {
  setSendKey(key: E2eeKey): void;
  setRecvKey(sender: string, key: E2eeKey): void;
  dropSender(sender: string): void;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch { return null; }
}

export function encodeKeyMessage(key: E2eeKey): E2eeKeyMessage {
  return { type: "e2ee_key", keyId: key.keyId, key: toBase64(key.raw) };
}

/** Valida uma mensagem `e2ee_key` vinda do datachannel; qualquer coisa fora do formato é descartada. */
export function parseKeyMessage(data: unknown): E2eeKey | null {
  if (!data || typeof data !== "object") return null;
  const message = data as { type?: unknown; keyId?: unknown; key?: unknown };
  if (message.type !== "e2ee_key" || typeof message.keyId !== "number" || !Number.isInteger(message.keyId) || message.keyId < 0 || message.keyId > 255 || typeof message.key !== "string" || message.key.length > 64) return null;
  const raw = fromBase64(message.key);
  return raw && raw.length === E2EE_KEY_BYTES ? { keyId: message.keyId, raw } : null;
}

/**
 * A minha chave e as dos outros participantes. Vive o tempo da chamada (não o da sessão do SFU, que pode ser
 * recriada pela recuperação): cada FrameCryptor novo se registra com `attach` e recebe tudo o que já existe.
 */
export class E2eeKeyStore {
  private active: E2eeKey | null = null;
  private pending: E2eeKey | null = null;
  private readonly remote = new Map<string, E2eeKey[]>();
  private readonly sinks = new Set<E2eeKeySink>();
  private readonly missingRequestedAt = new Map<string, number>();
  /** Chamado quando uma faixa assinada chega cifrada com uma chave que ainda não temos (room-client pede a chave). */
  onMissingKey: ((sender: string) => void) | null = null;

  private readonly random: (length: number) => Uint8Array;
  private readonly now: () => number;

  // Sem "parameter properties": o Node dos testes só remove tipos (tests/e2ee.test.mjs importa este arquivo).
  constructor(random: (length: number) => Uint8Array = (length) => crypto.getRandomValues(new Uint8Array(length)), now: () => number = () => Date.now()) {
    this.random = random;
    this.now = now;
  }

  /** A minha chave em uso (gera na primeira vez). */
  ensureActive(): E2eeKey {
    if (!this.active) {
      this.active = { keyId: 0, raw: this.random(E2EE_KEY_BYTES) };
      for (const sink of this.sinks) sink.setSendKey(this.active);
    }
    return this.active;
  }

  /** O que entregar a um participante: a chave em uso e, durante uma rotação, a próxima. */
  localKeys(): E2eeKey[] {
    const active = this.ensureActive();
    return this.pending ? [active, this.pending] : [active];
  }

  /** Começa uma rotação (alguém saiu): devolve a chave nova, que só passa a cifrar em `commitRotation`. */
  beginRotation(): E2eeKey {
    const active = this.ensureActive();
    const base = this.pending ?? active;
    this.pending = { keyId: (base.keyId + 1) & 0xff, raw: this.random(E2EE_KEY_BYTES) };
    return this.pending;
  }

  /** Passa a cifrar com a chave nova, se ela ainda for a pendente (uma rotação mais nova a substitui). */
  commitRotation(keyId: number): boolean {
    if (!this.pending || this.pending.keyId !== keyId) return false;
    this.active = this.pending;
    this.pending = null;
    for (const sink of this.sinks) sink.setSendKey(this.active);
    return true;
  }

  setRemote(sender: string, key: E2eeKey) {
    const ring = (this.remote.get(sender) ?? []).filter((item) => item.keyId !== key.keyId);
    ring.push(key);
    while (ring.length > E2EE_KEYS_PER_SENDER) ring.shift();
    this.remote.set(sender, ring);
    this.missingRequestedAt.delete(sender);
    for (const sink of this.sinks) sink.setRecvKey(sender, key);
  }

  hasRemote(sender: string): boolean { return (this.remote.get(sender)?.length ?? 0) > 0; }

  dropSender(sender: string) {
    this.remote.delete(sender);
    this.missingRequestedAt.delete(sender);
    for (const sink of this.sinks) sink.dropSender(sender);
  }

  /** Um FrameCryptor avisou que falta a chave de `sender`; repassa ao room-client no máximo a cada cooldown. */
  reportMissing(sender: string) {
    const now = this.now();
    if (now - (this.missingRequestedAt.get(sender) ?? -Infinity) < E2EE_KEY_REQUEST_COOLDOWN_MS) return;
    this.missingRequestedAt.set(sender, now);
    this.onMissingKey?.(sender);
  }

  attach(sink: E2eeKeySink): () => void {
    const active = this.ensureActive(); // antes de registrar: senão o sink novo recebia a chave duas vezes
    this.sinks.add(sink);
    sink.setSendKey(active);
    for (const [sender, ring] of this.remote) for (const key of ring) sink.setRecvKey(sender, key);
    return () => { this.sinks.delete(sink); };
  }

  /** Saída da chamada: esquece tudo (a próxima chamada começa com chave nova). */
  reset() {
    this.active = null;
    this.pending = null;
    this.remote.clear();
    this.missingRequestedAt.clear();
  }
}

// ---------------------------------------------------------------------------------------------------------
// Navegador

export type E2eeSupport = "script" | "legacy" | null;

/** RTCRtpScriptTransform (Chromium recente, Firefox 117+, Safari 15.4+); createEncodedStreams no Chromium antigo. */
export function detectE2eeSupport(): E2eeSupport {
  if (typeof Worker === "undefined" || typeof crypto === "undefined" || !crypto.subtle) return null;
  if (typeof (globalThis as { RTCRtpScriptTransform?: unknown }).RTCRtpScriptTransform === "function") return "script";
  if (typeof RTCRtpSender !== "undefined" && "createEncodedStreams" in RTCRtpSender.prototype) return "legacy";
  return null;
}

type TransformTarget = RTCRtpSender | RTCRtpReceiver;
type TransformOptions = { mode: "send"; kind: string } | { mode: "recv"; kind: string; sender: string; requireEncrypted: boolean };
type EncodedStreams = { readable: ReadableStream; writable: WritableStream };

/** Um worker de transformação por RTCPeerConnection do SFU. */
export class FrameCryptor implements E2eeKeySink {
  private readonly worker: Worker;
  private readonly url: string;
  private readonly attached = new WeakMap<TransformTarget, number>();
  private nextId = 1;
  stats: E2eeCounters | null = null;

  private readonly support: Exclude<E2eeSupport, null>;

  constructor(support: Exclude<E2eeSupport, null>, onMissingKey: (sender: string) => void) {
    this.support = support;
    this.url = URL.createObjectURL(new Blob([E2EE_WORKER_SOURCE], { type: "text/javascript" }));
    this.worker = new Worker(this.url, { name: "dispeak-e2ee" });
    this.worker.onmessage = (event: MessageEvent) => {
      const message = event.data as { type?: string; sender?: string; counters?: E2eeCounters };
      if (message?.type === "missing-key" && typeof message.sender === "string") onMissingKey(message.sender);
      else if (message?.type === "stats" && message.counters) this.stats = { ...message.counters };
    };
  }

  /** Liga a transformação a um sender (cifra) ou receiver (decifra). Antes de a mídia fluir. */
  attach(target: TransformTarget, options: TransformOptions) {
    const existing = this.attached.get(target);
    if (existing !== undefined) {
      // createEncodedStreams só pode ser chamado uma vez por sender/receiver; um transceiver reaproveitado pelo
      // SFU para outra faixa só troca o remetente das chaves.
      this.worker.postMessage({ type: "retarget", options: { ...options, id: existing } });
      return;
    }
    const id = this.nextId++;
    this.attached.set(target, id);
    const withId = { ...options, id };
    if (this.support === "script") {
      const Transform = (globalThis as unknown as { RTCRtpScriptTransform: new (worker: Worker, options: unknown) => unknown }).RTCRtpScriptTransform;
      (target as unknown as { transform: unknown }).transform = new Transform(this.worker, withId);
      return;
    }
    const streams = (target as unknown as { createEncodedStreams(): EncodedStreams }).createEncodedStreams();
    this.worker.postMessage({ type: "stream", readable: streams.readable, writable: streams.writable, options: withId }, [streams.readable as unknown as Transferable, streams.writable as unknown as Transferable]);
  }

  /** Pede quadro-chave a quem transmite por esta faixa recebida (keyframe-rescue.ts). Falso sem como pedir (createEncodedStreams). */
  requestKeyFrame(receiver: RTCRtpReceiver): boolean {
    const id = this.attached.get(receiver);
    if (id === undefined) return false;
    this.worker.postMessage({ type: "keyframe", id });
    return this.support === "script";
  }

  setSendKey(key: E2eeKey) { this.worker.postMessage({ type: "send-key", keyId: key.keyId, raw: key.raw.slice() }); }
  setRecvKey(sender: string, key: E2eeKey) { this.worker.postMessage({ type: "recv-key", sender, keyId: key.keyId, raw: key.raw.slice() }); }
  dropSender(sender: string) { this.worker.postMessage({ type: "drop-sender", sender }); }

  close() {
    this.worker.terminate();
    URL.revokeObjectURL(this.url);
  }
}

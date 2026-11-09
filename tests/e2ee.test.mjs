import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { E2EE_KEYS_PER_SENDER, E2EE_KEY_REQUEST_COOLDOWN_MS, E2EE_WORKER_SOURCE, E2eeKeyStore, encodeKeyMessage, parseKeyMessage } from "../frontend/app/room-client/e2ee.ts";

// Executa a MESMA string que vai para o worker das transformações (ADR 0004), com o WebCrypto real do Node.
// Sem `postMessage` no sandbox a parte de worker não liga; as funções puras ficam em self.__dispeakE2ee.
function loadWorker() {
  const sandbox = { crypto: globalThis.crypto, TransformStream, setInterval, Date };
  sandbox.self = sandbox;
  vm.runInNewContext(E2EE_WORKER_SOURCE, sandbox);
  return sandbox.__dispeakE2ee;
}
const e2ee = loadWorker();
const bytes = (value) => Buffer.from(value); // compara entre realms (o sandbox tem o próprio Uint8Array)

async function aesKey(seed = 1) {
  const raw = new Uint8Array(16).map((_, index) => (index * 31 + seed) & 0xff);
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// Gerador determinístico com MUITOS zeros (o pior caso para códigos de início emulados).
function rbspWithZeros(length, seed) {
  let state = seed;
  const out = new Uint8Array(length);
  for (let index = 0; index < length; index++) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    out[index] = state % 3 === 0 ? 0 : state & 0xff;
  }
  out[length - 1] = 0x80; // rbsp_stop_one_bit: o último byte de uma NAL real nunca é zero
  return out;
}

function nal(header, rbsp) { return [0, 0, 0, 1, header, ...e2ee.escapeRbsp(rbsp)]; }

// SPS + PPS + IDR + fatia comum, como o encoder H.264 do Chromium entrega (Annex B).
function h264Frame() {
  return Uint8Array.from([
    ...nal(0x67, Uint8Array.from([0x42, 0xe0, 0x1f, 0x8d, 0x68, 0x05, 0x00, 0x5b, 0xa1])),
    ...nal(0x68, Uint8Array.from([0xce, 0x3c, 0x80])),
    ...nal(0x65, rbspWithZeros(900, 7)),
    ...nal(0x41, rbspWithZeros(300, 11)),
  ]);
}

const nalTypes = (frame) => Array.from(e2ee.findNalus(frame), (nalu) => frame[nalu.start] & 0x1f);
const nalBody = (frame, index) => { const nalu = e2ee.findNalus(frame)[index]; return frame.subarray(nalu.start, nalu.end); };

test("escape/unescape da emulation prevention são inversos e nunca deixam código de início no meio", () => {
  for (let seed = 1; seed < 40; seed++) {
    const raw = rbspWithZeros(64 + seed * 7, seed);
    raw[raw.length - 1] = seed; // inclusive terminando em byte pequeno
    const escaped = e2ee.escapeRbsp(raw);
    assert.deepEqual(bytes(e2ee.unescapeRbsp(escaped)), bytes(raw));
    for (let index = 0; index + 2 < escaped.length; index++)
      assert.ok(!(escaped[index] === 0 && escaped[index + 1] === 0 && escaped[index + 2] <= 2), `00 00 0${escaped[index + 2]} na posição ${index}`);
  }
});

test("H.264: cifra as fatias, mantém SPS/PPS, cabeçalhos e o início do slice header, e volta byte a byte", async () => {
  const key = await aesKey();
  const frame = h264Frame();
  const encrypted = await e2ee.encryptBytes(frame, "video", "video/H264", key, 3);
  assert.ok(encrypted && encrypted.length > 0);
  assert.notDeepEqual(bytes(encrypted), bytes(frame));
  // o empacotador vê exatamente as mesmas NALs, na mesma ordem (nenhum código de início emulado no texto cifrado)
  assert.deepEqual(nalTypes(encrypted), [7, 8, 5, 1]);
  assert.deepEqual(bytes(nalBody(encrypted, 0)), bytes(nalBody(frame, 0)), "SPS em claro");
  assert.deepEqual(bytes(nalBody(encrypted, 1)), bytes(nalBody(frame, 1)), "PPS em claro");
  // os 4 primeiros bytes do RBSP da fatia (first_mb_in_slice, slice_type, pps_id) ficam legíveis para o depacketizador
  const plainSlice = e2ee.unescapeRbsp(nalBody(frame, 2).subarray(1));
  const cipherSlice = e2ee.unescapeRbsp(nalBody(encrypted, 2).subarray(1));
  assert.deepEqual(bytes(cipherSlice.subarray(0, 4)), bytes(plainSlice.subarray(0, 4)));
  assert.notDeepEqual(bytes(cipherSlice.subarray(4, 64)), bytes(plainSlice.subarray(4, 64)), "o resto da imagem sai cifrado");
  const result = await e2ee.decryptBytes(encrypted, (keyId) => (keyId === 3 ? key : undefined));
  assert.equal(result.status, "ok");
  assert.deepEqual(bytes(result.data), bytes(frame));
});

test("H.264 sem mimeType (Chromium sem metadado) é reconhecido pelo código de início", async () => {
  const key = await aesKey();
  const encrypted = await e2ee.encryptBytes(h264Frame(), "video", "", key, 0);
  assert.equal((await e2ee.decryptBytes(encrypted, () => key)).status, "ok");
});

test("quadro H.264 só com parâmetros passa como veio; H.264 fora do Annex B é descartado (nunca em claro)", async () => {
  const key = await aesKey();
  const params = Uint8Array.from([...nal(0x67, Uint8Array.from([0x42, 0xe0, 0x1f])), ...nal(0x68, Uint8Array.from([0xce, 0x3c, 0x80]))]);
  assert.equal(await e2ee.encryptBytes(params, "video", "video/H264", key, 0), null);
  assert.equal(await e2ee.encryptBytes(Uint8Array.from([1, 2, 3, 4, 5, 6]), "video", "video/H264", key, 0), undefined);
});

test("chave errada, chave ausente ou byte em claro adulterado: nada é entregue ao decoder", async () => {
  const key = await aesKey(1);
  const other = await aesKey(2);
  const encrypted = await e2ee.encryptBytes(h264Frame(), "video", "video/H264", key, 9);
  assert.equal((await e2ee.decryptBytes(encrypted, () => other)).status, "invalid");
  const missing = await e2ee.decryptBytes(encrypted, () => undefined);
  assert.equal(missing.status, "missing");
  assert.equal(missing.keyId, 9);
  const tampered = encrypted.slice();
  const slice = e2ee.findNalus(tampered)[2];
  tampered[slice.start + 2] ^= 0x01; // byte do slice header que ficou em claro (entra como AAD)
  assert.equal((await e2ee.decryptBytes(tampered, () => key)).status, "invalid");
});

test("VP8: 10 bytes em claro no quadro-chave, 3 nos demais; Opus: 1 byte (TOC)", async () => {
  const key = await aesKey();
  const keyframe = Uint8Array.from({ length: 400 }, (_, index) => (index === 0 ? 0x10 : (index * 7) & 0xff)); // bit 0 = 0: quadro-chave
  const delta = Uint8Array.from({ length: 200 }, (_, index) => (index === 0 ? 0x11 : (index * 5) & 0xff));
  const opus = Uint8Array.from({ length: 120 }, (_, index) => (index * 3 + 0x78) & 0xff);
  for (const [frame, kind, mime, clear] of [[keyframe, "video", "video/VP8", 10], [delta, "video", "video/VP8", 3], [opus, "audio", "audio/opus", 1]]) {
    const encrypted = await e2ee.encryptBytes(frame, kind, mime, key, 1);
    assert.deepEqual(bytes(encrypted.subarray(0, clear)), bytes(frame.subarray(0, clear)));
    assert.notDeepEqual(bytes(encrypted.subarray(clear, clear + 16)), bytes(frame.subarray(clear, clear + 16)));
    const result = await e2ee.decryptBytes(encrypted, () => key);
    assert.equal(result.status, "ok");
    assert.deepEqual(bytes(result.data), bytes(frame));
  }
});

test("quadro sem trailer é classificado como em claro (cliente antigo); a decisão de descartar é do worker", async () => {
  assert.equal((await e2ee.decryptBytes(Uint8Array.from([0x10, 1, 2, 3, 4, 5]), () => undefined)).status, "plain");
  assert.equal((await e2ee.decryptBytes(h264Frame(), () => undefined)).status, "plain");
});

test("E2eeKeyStore: chave própria, rotação só confirmada pela pendente, anel limitado por participante", () => {
  let counter = 0;
  const store = new E2eeKeyStore((length) => new Uint8Array(length).fill(++counter));
  const applied = [];
  const sink = { setSendKey: (key) => applied.push(["send", key.keyId]), setRecvKey: (sender, key) => applied.push(["recv", sender, key.keyId]), dropSender: (sender) => applied.push(["drop", sender]) };
  store.setRemote("par-a", { keyId: 4, raw: new Uint8Array(16) });
  store.attach(sink);
  assert.deepEqual(applied, [["send", 0], ["recv", "par-a", 4]], "quem se registra recebe o que já existe");
  const first = store.beginRotation();
  const second = store.beginRotation(); // outra saída antes da primeira confirmar
  assert.equal(first.keyId, 1);
  assert.equal(second.keyId, 2);
  assert.deepEqual(store.localKeys().map((key) => key.keyId), [0, 2], "durante a rotação, a atual e a próxima vão para quem entra");
  assert.equal(store.commitRotation(first.keyId), false, "rotação substituída não ativa");
  assert.equal(store.commitRotation(second.keyId), true);
  assert.deepEqual(applied.at(-1), ["send", 2]);
  for (let keyId = 10; keyId < 10 + E2EE_KEYS_PER_SENDER + 2; keyId++) store.setRemote("par-b", { keyId, raw: new Uint8Array(16) });
  store.dropSender("par-b");
  assert.equal(store.hasRemote("par-b"), false);
  assert.deepEqual(applied.at(-1), ["drop", "par-b"]);
  store.reset();
  assert.equal(store.localKeys()[0].keyId, 0, "chamada nova, chave nova");
});

test("E2eeKeyStore: o pedido de chave por faixa sem chave respeita o intervalo mínimo por participante", () => {
  let now = 1_000;
  const store = new E2eeKeyStore(undefined, () => now);
  const requested = [];
  store.onMissingKey = (sender) => requested.push(sender);
  store.reportMissing("par-a");
  store.reportMissing("par-a");
  store.reportMissing("par-b");
  now += E2EE_KEY_REQUEST_COOLDOWN_MS;
  store.reportMissing("par-a");
  assert.deepEqual(requested, ["par-a", "par-b", "par-a"]);
});

test("mensagem e2ee_key: ida e volta e rejeição de tudo fora do formato", () => {
  const key = { keyId: 200, raw: Uint8Array.from({ length: 16 }, (_, index) => index * 9) };
  const parsed = parseKeyMessage(JSON.parse(JSON.stringify(encodeKeyMessage(key))));
  assert.equal(parsed.keyId, 200);
  assert.deepEqual(Buffer.from(parsed.raw), Buffer.from(key.raw));
  for (const bad of [null, {}, { type: "e2ee_key", keyId: 256, key: encodeKeyMessage(key).key }, { type: "e2ee_key", keyId: 1.5, key: "AAAA" }, { type: "e2ee_key", keyId: 1, key: "AAAA" }, { type: "e2ee_key", keyId: 1, key: "%%%" }, { type: "outro", keyId: 1, key: encodeKeyMessage(key).key }])
    assert.equal(parseKeyMessage(bad), null);
});

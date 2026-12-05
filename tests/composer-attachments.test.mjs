import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MAX_MESSAGE_CHARS, formatAttachmentSize, isAttachableImage, isTextFile, mediaKindLabel, messageBecomesFile, outgoingMediaKind, pasteBecomesFile, planOutgoingMessages, remainingChars, textAttachmentFile, textByteLength } from "../frontend/app/room-client/composer-attachments.ts";

const root = new URL("../", import.meta.url);

test("o limite do frontend é o mesmo do backend", async () => {
  const rules = await readFile(new URL("backend/Domain/ChatAttachmentRules.cs", root), "utf8");
  assert.match(rules, new RegExp(`MaxMessageChars = ${MAX_MESSAGE_CHARS};`));
  assert.match(rules, /MaxTextBytes = 1024 \* 1024;/);
});

test("texto acima do limite vira mensagem.txt em vez de ser recusado", async () => {
  assert.equal(messageBecomesFile("a".repeat(MAX_MESSAGE_CHARS)), false);
  assert.equal(messageBecomesFile("a".repeat(MAX_MESSAGE_CHARS + 1)), true);
  assert.equal(pasteBecomesFile("a".repeat(990), "b".repeat(10)), false);
  assert.equal(pasteBecomesFile("a".repeat(990), "b".repeat(11)), true);
  assert.equal(pasteBecomesFile("qualquer", ""), false);
  const long = "linha 1\nlinha 2 com acentuação\n".repeat(100);
  const file = textAttachmentFile(long);
  assert.equal(file.name, "mensagem.txt");
  assert.match(file.type, /^text\/plain/);
  assert.equal(await file.text(), long, "o arquivo guarda o texto inteiro, com as quebras de linha");
  assert.equal(file.size, textByteLength(long));
});

test("cada anexo vira uma mensagem e o texto vai junto do primeiro", () => {
  assert.deepEqual(planOutgoingMessages("oi", []), [{ body: "oi", mediaUrl: null, mediaKind: null }]);
  assert.deepEqual(planOutgoingMessages("", []), []);
  const media = [{ url: "https://cdn/a.png", mediaKind: "image" }, { url: "https://cdn/b.gif", mediaKind: "gif" }, { url: "https://cdn/c.txt", mediaKind: "file" }];
  assert.deepEqual(planOutgoingMessages("legenda", media).map((item) => [item.body, item.mediaUrl, item.mediaKind]), [["legenda", "https://cdn/a.png", "image"], ["", "https://cdn/b.gif", "gif"], ["", "https://cdn/c.txt", "file"]]);
});

test("tipos aceitos e tipo de mídia de cada anexo", () => {
  assert.equal(isAttachableImage({ type: "image/png" }), true);
  assert.equal(isAttachableImage({ type: "image/svg+xml" }), false);
  assert.equal(isTextFile({ type: "text/plain;charset=utf-8", name: "x" }), true);
  assert.equal(isTextFile({ type: "", name: "NOTAS.TXT" }), true);
  assert.equal(isTextFile({ type: "application/pdf", name: "a.pdf" }), false);
  assert.equal(outgoingMediaKind("image", "https://cdn/x.gif"), "gif");
  assert.equal(outgoingMediaKind("image", "https://cdn/x.webp"), "image");
  assert.equal(outgoingMediaKind("text", "https://cdn/x.txt"), "file");
});

test("rótulos curtos, tamanho e contador perto do limite", () => {
  assert.equal(mediaKindLabel("file"), "Arquivo de texto");
  assert.equal(mediaKindLabel("sticker"), "Figurinha");
  assert.equal(mediaKindLabel(null), "Mídia");
  assert.equal(formatAttachmentSize(340), "340 B");
  assert.equal(formatAttachmentSize(1536), "1,5 KB");
  assert.equal(remainingChars("a".repeat(800)), null);
  assert.equal(remainingChars("a".repeat(950)), 50);
  assert.equal(remainingChars("a".repeat(1005)), -5);
});

test("o campo de mensagem usa a fila de anexos com prévia, X e URLs de objeto revogadas", async () => {
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.doesNotMatch(room, /id="chat-input"[^>]*maxLength=\{1000\}/, "o campo não corta mais a colagem longa");
  assert.match(room, /pasteBecomesFile\(message, pasted\)\) \{ event\.preventDefault\(\); addPendingAttachment\(textAttachmentFile\(pasted\), "text"\)/);
  assert.match(room, /createAttachmentPreview\(file\)/);
  assert.match(room, /previews\.forEach\(\(url\) => revokeAttachmentPreview\(url\)\)/);
  assert.match(room, /removed\?\.previewUrl\) \{ revokeAttachmentPreview\(removed\.previewUrl\)/);
  assert.match(room, /aria-label=\{`Remover \$\{item\.name\}`\}/);
  assert.match(room, /item\.mediaKind === "file" \? <TextAttachmentCard/);
  // o visualizador lê o .txt no CDN e, se o CDN não mandar CORS, pelo proxy do backend (que aceita só .txt como texto)
  const viewer = await readFile(new URL("../frontend/app/room-client/media-viewer.tsx", import.meta.url), "utf8");
  assert.match(viewer, /catch \{ \/\* CDN sem CORS[^]*?\$\{PROXY_MARK\}url=\$\{encodeURIComponent\(url\)\}/);
  const proxy = await readFile(new URL("../backend/Integrations/MediaProxyService.cs", import.meta.url), "utf8");
  assert.match(proxy, /"text\/plain", StringComparison\.OrdinalIgnoreCase\) && ChatAttachmentRules\.IsTextAttachmentUrl\(rawUrl\)/);
  // o anexo sobe pelo mesmo upload de sempre (R2 pelo backend, ADR 0001)
  assert.match(room, /api<\{ media: \{ url: string; contentType: string; size: number \} \}>\("\/api\/media\/upload", \{ method: "POST", body: form \}\);\n?\r?\n?\s*persistedMediaUrlsRef\.current\.add\(result\.media\.url\);\r?\n\s*return result\.media\.url;/);
});

test("backend aceita o anexo de texto e a mensagem com mediaKind file", async () => {
  const [support, storage] = await Promise.all([
    readFile(new URL("backend/Endpoints/EndpointSupport.cs", root), "utf8"),
    readFile(new URL("backend/Integrations/CloudflareR2Service.cs", root), "utf8"),
  ]);
  assert.match(support, /"audio" or "file"/);
  assert.match(support, /ChatAttachmentRules\.IsTextAttachmentUrl\(mediaUrl\)/);
  // texto decidido pelo conteúdo, nunca pelo tipo declarado (invariante do teste do R2 em rendered-html)
  assert.match(storage, /Detect\(bytes\) is null && ChatAttachmentRules\.IsAcceptableText\(bytes\)/);
  assert.match(storage, /attachment; filename=\\"mensagem\.txt\\"/);
});

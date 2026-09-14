import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("enquadra avatares e capas localmente antes do upload", async () => {
  const crop = await readFile(new URL("app/ui/image-crop-dialog.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");

  assert.match(crop, /avatar: \{ width: 768, height: 768 \}/);
  assert.match(crop, /"profile-banner": \{ width: 1200, height: 400 \}/);
  assert.match(crop, /"server-banner": \{ width: 1200, height: 300 \}/);
  assert.match(crop, /context\.drawImage\(image, drawX, drawY, drawWidth, drawHeight\)/);
  assert.match(crop, /canvas\.toBlob/);
  assert.equal(workspace.match(/prepareProfileAsset\(file, "(?:avatar|banner|server-icon|server-banner)"\)/g)?.length, 4);
  assert.match(workspace, /<ImageCropDialog file=\{imageCrop\.file\}/);
});

test("limita a cor de destaque à capa do miniperfil", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");

  assert.doesNotMatch(workspace, /<article style=\{\{ background: profileView\.accentColor/);
  assert.match(workspace, /className="h-16 bg-cover bg-center" style=\{\{ backgroundColor: profileView\.accentColor/);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("enquadra avatares e capas localmente antes do upload", async () => {
  const crop = await readFile(new URL("app/ui/image-crop-dialog.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");
  const editor = await readFile(new URL("app/workspace-client/profile-editor.tsx", root), "utf8");

  assert.match(crop, /avatar: \{ width: 768, height: 768 \}/);
  assert.match(crop, /"profile-banner": \{ width: 1200, height: 400 \}/);
  assert.match(crop, /"server-banner": \{ width: 1200, height: 300 \}/);
  assert.match(crop, /context\.drawImage\(image, drawX, drawY, drawWidth, drawHeight\)/);
  assert.match(crop, /canvas\.toBlob/);
  // avatar e banner pessoais passam pelo editor de perfil (onPickAsset → prepareProfileAsset); ícone e banner do servidor continuam direto
  assert.equal(workspace.match(/prepareProfileAsset\(file, "(?:server-icon|server-banner)"\)/g)?.length, 2);
  assert.match(workspace, /onPickAsset=\{prepareProfileAsset\}/);
  assert.match(editor, /if \(file\) onPickAsset\(file, kind\);/);
  assert.match(workspace, /<ImageCropDialog file=\{imageCrop\.file\}/);
});

test("limita a cor de destaque à capa do miniperfil", async () => {
  // o card do popover e a prévia do editor são o mesmo ProfileCard: a cor só pinta a capa
  const card = await readFile(new URL("app/workspace-client/profile-card.tsx", root), "utf8");

  assert.doesNotMatch(card, /<article [^>]*style=\{\{ background/);
  assert.match(card, /className=\{`\$\{geometry\.banner\} bg-cover bg-center`\} style=\{\{ backgroundColor: profile\.accentColor/);
});

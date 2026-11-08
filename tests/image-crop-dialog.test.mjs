import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("enquadra avatares e capas localmente antes do upload", async () => {
  const crop = await readFile(new URL("frontend/app/ui/image-crop-dialog.tsx", root), "utf8");
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const editor = await readFile(new URL("frontend/app/workspace-client/profile-editor.tsx", root), "utf8");

  assert.match(crop, /avatar: \{ width: 768, height: 768 \}/);
  assert.match(crop, /"profile-banner": \{ width: 1200, height: 480 \}/);
  assert.match(crop, /"server-banner": \{ width: 960, height: 540 \}/);
  assert.match(crop, /context\.drawImage\(image, drawX, drawY, drawWidth, drawHeight\)/);
  assert.match(crop, /canvas\.toBlob/);
  // avatar e banner pessoais passam pelo editor de perfil e ícone/banner do servidor pelas configurações do servidor — os dois por onPickAsset → prepareProfileAsset
  // os campos e a prévia moraram para server-profile-form.tsx (os mesmos da criação do servidor)
  const serverLayer = await readFile(new URL("frontend/app/workspace-client/server-settings-layer.tsx", root), "utf8") + await readFile(new URL("frontend/app/workspace-client/server-profile-form.tsx", root), "utf8");
  assert.equal(workspace.match(/onPickAsset=\{prepareProfileAsset\}/g)?.length, 2);
  assert.match(serverLayer, /if \(file\) onPickAsset\(file, kind\);/);
  assert.match(serverLayer, /\{pickFile\("server-icon"\)\}[\s\S]*?\{pickFile\("server-banner"\)\}/);
  assert.match(workspace, /onPickAsset=\{prepareProfileAsset\}/);
  assert.match(editor, /if \(file\) onPickAsset\(file, kind\);/);
  assert.match(workspace, /<ImageCropDialog file=\{imageCrop\.file\}/);
});

test("limita a cor de destaque à capa do miniperfil", async () => {
  // o card do popover e a prévia do editor são o mesmo ProfileCard: a cor só pinta a capa
  const card = await readFile(new URL("frontend/app/workspace-client/profile-card.tsx", root), "utf8");

  assert.doesNotMatch(card, /<article [^>]*style=\{\{ background/);
  assert.match(card, /className=\{`\$\{geometry\.banner\} bg-cover bg-center`\} style=\{\{ backgroundColor: profile\.accentColor/);
});

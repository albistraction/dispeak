import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("criar servidor já monta o perfil inteiro com os mesmos campos e a mesma prévia das configurações", async () => {
  const dialog = await read("frontend/app/workspace-client/create-server-dialog.tsx");
  const form = await read("frontend/app/workspace-client/server-profile-form.tsx");
  const layer = await read("frontend/app/workspace-client/server-settings-layer.tsx");
  // um só conjunto de campos/prévia, usado nos dois lugares
  assert.match(form, /export function ServerProfileFields\(/);
  assert.match(form, /export function ServerProfilePreview\(/);
  assert.match(dialog, /<ServerProfileFields idPrefix="create-server" draft=\{draft\}/);
  assert.match(dialog, /<ServerProfilePreview [^>]*draft=\{draft\}/);
  assert.match(layer, /<ServerProfileFields idPrefix="server-settings"/);
  assert.match(layer, /<ServerProfilePreview /);
  assert.doesNotMatch(layer, /<TextArea|type="color"/, "os campos não ficam duplicados na camada de configurações");
  // duas colunas (campos | prévia de 300) a partir de md, uma coluna abaixo; só o nome é obrigatório
  assert.match(dialog, /grid gap-8 md:grid-cols-\[minmax\(0,1fr\)_300px\]/);
  assert.match(dialog, /const canCreate = draft\.name\.trim\(\)\.length >= 2 && !uploading && !creating;/);
  assert.match(form, /<TextInput id=\{`\$\{idPrefix\}-name`\} name="name" value=\{draft\.name\} minLength=\{2\} maxLength=\{60\}[^\n]*required \/>/);
  assert.equal((form.match(/\brequired\b/g) ?? []).length, 1, "só o nome é obrigatório");
  for (const label of ["Ícone", "Banner", "Cor do servidor", "Descrição", "Prévia"]) assert.match(form, new RegExp(`>${label}<`));
});

test("o workspace envia o perfil inteiro no POST e o recorte de imagem é o mesmo das configurações", async () => {
  const workspace = await read("frontend/app/workspace-client.tsx");
  assert.match(workspace, /api<\{ server: Server \}>\("\/api\/servers", \{ method: "POST", body: JSON\.stringify\(newServerDraft\) \}\)/);
  assert.match(workspace, /<CreateServerDialog open=\{dialog === "server"\}/);
  assert.match(workspace, /onPickAsset=\{\(file, kind\) => prepareProfileAsset\(file, kind === "server-icon" \? "new-server-icon" : "new-server-banner"\)\}/);
  assert.match(workspace, /else if \(target === "new-server-icon"\) setNewServerDraft/);
  assert.match(workspace, /imageCrop\.target === "new-server-icon"\s*\? "avatar"|imageCrop\.target === "server-icon" \|\| imageCrop\.target === "new-server-icon"/);
  // Esc com o recorte aberto fecha só o recorte, não o modal de criação por baixo
  assert.match(workspace, /useEscapeClose\(dialog !== null && !imageCrop,/);
  assert.ok(workspace.indexOf("<CreateServerDialog ") < workspace.indexOf("<ImageCropDialog "), "o recorte abre por cima do modal");
});

test("o backend cria o servidor com o perfil na mesma transação, validado pela mesma regra da edição", async () => {
  const program = await read("backend/Endpoints/ServerEndpoints.cs");
  const database = await read("backend/Data/Database.Communities.cs");
  const models = await read("backend/Contracts/Models.cs");
  assert.match(models, /public sealed record CreateServerRequest\(string Name, string\? Description = null, string\? IconUrl = null, string\? BannerUrl = null, string\? AccentColor = null\);/);
  assert.equal((program.match(/ServerProfileRules\.Normalize\(/g) ?? []).length, 2, "criar e editar usam a mesma validação");
  assert.match(database, /INSERT INTO community_servers \(id, name, owner_id, created_at, description, icon_url, banner_url, accent_color\)/);
  assert.match(database, /public async Task<CommunityServer> CreateServerAsync\(ServerProfileValues profile, Guid ownerId, CancellationToken ct\)/);
});

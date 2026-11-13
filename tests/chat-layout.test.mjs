import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("coluna de mensagens encolhe com a janela: nada de rolagem horizontal, palavra longa quebra", async () => {
  const room = await read("frontend/app/room-client.tsx");
  // trilha da grade com mínimo 0: um link enorme não alarga a lista além da coluna
  assert.match(room, /<ol className="grid grid-cols-\[minmax\(0,1fr\)\] /);
  assert.match(room, /chat-terminal primary-chat flex min-h-0 flex-1 flex-col min-w-0/);
  assert.match(room, /overflow-y-auto overflow-x-hidden min-w-0 bg-white pb-3 pt-1 dark:bg-stone-800`\} ref=\{chatLogRef\}/);
  // com a trilha travada, break-words basta para quebrar link e palavra longa na largura da coluna
  assert.match(room, /item\.body && <p className="whitespace-pre-wrap break-words /);
  // o campo de mensagem cabe sempre: o input encolhe, as ações não
  assert.match(room, /<TextInput className="min-w-0 flex-1 !border-0/);
  assert.match(room, /composer-actions flex shrink-0/);
});

test("lista de membros vira gaveta antes de espremer o chat; janela mínima do app cai no layout de gaveta", async () => {
  const [workspace, window] = await Promise.all([read("frontend/app/workspace-client.tsx"), read("desktop/Concord.Desktop/MainWindow.xaml")]);
  assert.match(workspace, /id="server-members-panel"/);
  assert.match(workspace, /fixed inset-y-0 right-0 z-50 flex w-72 max-w-\[85vw\] flex-col [^"]*lg:static/);
  assert.match(workspace, /community-content relative flex min-w-0 flex-1 flex-col overflow-hidden/);
  // 480 px fica abaixo do md (768): a lista de canais vira gaveta e o chat ocupa a largura toda
  const minWidth = Number(window.match(/MinWidth="(\d+)"/)?.[1]);
  assert.ok(minWidth > 0 && minWidth < 768);
});

test("botão Baixar o app no topo da barra de servidores, com o instalador do manifesto e fora do app desktop", async () => {
  const [rail, workspace] = await Promise.all([read("frontend/app/workspace-client/server-rail.tsx"), read("frontend/app/workspace-client.tsx")]);
  // antes do botão de Amigos (o primeiro ícone da barra)
  assert.ok(rail.indexOf('label="Baixar o app"') > 0 && rail.indexOf('label="Baixar o app"') < rail.indexOf('label="Amigos e conversas"'));
  assert.match(rail, /window\.open\(downloadUrl, "_blank", "noopener"\)/);
  // URL resolvida em runtime pelo backend (DESKTOP_FEED_URL), nunca fixa no frontend
  assert.match(workspace, /if \(isConcordDesktop\(\)\) return;\s*let active = true;\s*api<\{ downloadUrl\?: string \}>\("\/api\/desktop\/manifest"\)/);
  assert.match(workspace, /downloadUrl=\{desktopDownloadUrl\}/);
  assert.doesNotMatch(rail + workspace, /github\.com\/[^"]*releases/);
});

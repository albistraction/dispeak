import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("mantém interações de volume dentro dos popovers de áudio", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");

  assert.match(workspace, /memberVolumeMenu && <div className="member-context-menu /);
  assert.match(workspace, /memberVolumeMenu && !target\.closest\("\.member-context-menu"\)/);
  // classe com posição variável (sidebar ou centralizado acima da barra da chamada), mas sempre os mesmos dois menus
  assert.equal(workspace.match(/className=\{`voice-quick-menu absolute bottom-full \$\{dockPopoverPlacement\} /g)?.length, 2);
  // as opções de microfone e de áudio abrem pelo menu "Mais"; os itens levam a classe que o clique-fora ignora
  // setas do mic e do fone no cartão do painel: abrem os menus rápidos e não contam como "clique fora"
  assert.match(workspace, /const DOCK_CARET_CLASS = `voice-dock-shortcut-caret /);
  assert.equal(workspace.match(/className=\{`-ml-1 \$\{DOCK_CARET_CLASS\}`\}/g)?.length, 2);
  assert.match(workspace, /quickAudioMenu && !target\.closest\("\.voice-quick-menu, \.voice-dock-shortcut-caret"\)/);
});

test("ancora o controle da sidebar na própria divisória no desktop", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");

  assert.equal(workspace.match(/className="sidebar-edge-toggle /g)?.length, 1);
  // a divisória fica depois da barra de servidores (RAIL_WIDTH) e da lista de canais, ou só da barra quando a lista está recolhida
  assert.match(workspace, /style=\{\{ left: RAIL_WIDTH \+ \(sidebarCollapsed \? 0 : channelListWidth\) \}\}/);
  assert.match(workspace, /aria-controls="channel-list-drawer"/);
  assert.doesNotMatch(workspace, /<header[^>]*>[\s\S]{0,500}<IconButton className="hidden md:inline-flex" onClick=\{toggleSidebarCollapsed\}/);
});

test("substitui title nativo por hints globais do Concord", async () => {
  const [provider, buttons, layout, workspace, room, dialog] = await Promise.all([
    readFile(new URL("frontend/app/ui/tooltip-provider.tsx", root), "utf8"),
    readFile(new URL("frontend/app/ui/button.tsx", root), "utf8"),
    readFile(new URL("frontend/app/layout.tsx", root), "utf8"),
    readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8"),
    readFile(new URL("frontend/app/room-client.tsx", root), "utf8"),
    readFile(new URL("frontend/app/ui/dialog.tsx", root), "utf8"),
  ]);

  assert.match(provider, /const TOOLTIP_SELECTOR = "\[data-tooltip\]"/);
  assert.match(provider, /const TOOLTIP_DELAY_MS = 180/);
  assert.match(provider, /className="concord-tooltip /);
  assert.match(provider, /position|style=\{\{ left: tooltip\.x, top: tooltip\.y/);
  assert.match(provider, /new MutationObserver/);
  assert.equal(buttons.match(/data-tooltip=\{title\}/g)?.length, 1);
  assert.match(buttons, /data-tooltip=\{buttonProps\.disabled \? title : undefined\}/);
  assert.match(layout, /<TooltipProvider \/>/);
  // a lista recolhida só de ícones (que precisava do nome em hint) saiu com o layout de comunidade: recolher esconde a
  // lista inteira e os canais sempre mostram o nome em texto, então o hint de nome deixou de existir de propósito
  assert.match(workspace, /<RiHashtag className="h-5 w-5 shrink-0 opacity-70" \/><span className="truncate">\{item\.name\}<\/span>/);
  assert.match(workspace, /<RiVolumeUpFill className="h-5 w-5 shrink-0 opacity-70" \/><span className="truncate">\{item\.name\}<\/span>/);
  assert.doesNotMatch(workspace, /data-tooltip="Amigos"/);
  for (const source of [workspace, room, dialog]) {
    assert.doesNotMatch(source, /<[a-z][\w-]*\b[^>]*\btitle=/s);
  }
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("mantém interações de volume dentro dos popovers de áudio", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");

  assert.match(workspace, /memberVolumeMenu && <div className="member-context-menu /);
  assert.match(workspace, /memberVolumeMenu && !target\.closest\("\.member-context-menu"\)/);
  assert.equal(workspace.match(/className="voice-quick-menu /g)?.length, 2);
  assert.equal(workspace.match(/className="voice-dock-shortcut-caret"/g)?.length, 2);
  assert.match(workspace, /quickAudioMenu && !target\.closest\("\.voice-quick-menu, \.voice-dock-shortcut-caret"\)/);
});

test("ancora o controle da sidebar na própria divisória no desktop", async () => {
  const workspace = await readFile(new URL("app/workspace-client.tsx", root), "utf8");

  assert.equal(workspace.match(/className="sidebar-edge-toggle /g)?.length, 1);
  assert.match(workspace, /style=\{\{ left: sidebarCollapsed \? SIDEBAR_COLLAPSED_WIDTH : channelListWidth \}\}/);
  assert.match(workspace, /aria-controls="channel-list-drawer"/);
  assert.doesNotMatch(workspace, /<header[^>]*>[\s\S]{0,500}<IconButton className="hidden md:inline-flex" onClick=\{toggleSidebarCollapsed\}/);
});

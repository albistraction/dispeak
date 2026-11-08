import assert from "node:assert/strict";
import test from "node:test";
import { isNewerVersion } from "../frontend/app/workspace-client/desktop-version.ts";

test("versão do desktop: comparação numérica por parte, não de texto", () => {
  assert.equal(isNewerVersion("1.0.1", "1.0.0"), true); // 0.7.40 se apresenta como 1.0.0
  assert.equal(isNewerVersion("0.7.41", "0.7.9"), true);
  assert.equal(isNewerVersion("1.0.0", "1.0.0"), false);
  assert.equal(isNewerVersion("1.0.0", "1.0.1"), false);
  assert.equal(isNewerVersion("1.0", "1.0.0"), false);
  assert.equal(isNewerVersion("1.0.1+abc", "1.0.0"), true);
});

test("versão inválida nunca dispara o aviso de atualização", () => {
  assert.equal(isNewerVersion("", "1.0.0"), false);
  assert.equal(isNewerVersion("v2", "1.0.0"), false);
  assert.equal(isNewerVersion("2.0.0", ""), false);
});

test("faixa do instalador só para quem não se atualiza sozinho (anteriores à 1.0.3)", async () => {
  const { needsManualDesktopUpdate } = await import("../frontend/app/workspace-client/desktop-version.ts");
  assert.equal(needsManualDesktopUpdate("1.0.0"), true); // 0.7.40
  assert.equal(needsManualDesktopUpdate("1.0.1"), true);
  assert.equal(needsManualDesktopUpdate("1.0.2"), true);
  assert.equal(needsManualDesktopUpdate("1.0.3"), false);
  assert.equal(needsManualDesktopUpdate("1.1.0"), false);
});

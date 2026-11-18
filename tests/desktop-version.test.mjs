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

test("botão Baixar o app: Windows e Linux têm app; Android, ChromeOS, Mac e iPhone não", async () => {
  const { detectDesktopPlatform } = await import("../frontend/app/workspace-client/desktop-version.ts");
  assert.equal(detectDesktopPlatform("Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows");
  assert.equal(detectDesktopPlatform("Win32", ""), "windows");
  assert.equal(detectDesktopPlatform("Linux", "Mozilla/5.0 (X11; Linux x86_64)"), "linux");
  assert.equal(detectDesktopPlatform("Linux x86_64", "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"), "linux");
  assert.equal(detectDesktopPlatform("Linux armv8l", "Mozilla/5.0 (Linux; Android 14; Pixel 8)"), null);
  assert.equal(detectDesktopPlatform("Android", "Mozilla/5.0 (Linux; Android 14)"), null);
  assert.equal(detectDesktopPlatform("Chrome OS", "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)"), null);
  assert.equal(detectDesktopPlatform("macOS", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), null);
  assert.equal(detectDesktopPlatform("iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), null);
  assert.equal(detectDesktopPlatform("", ""), null);
});

test("modal Baixar o Dispeak: as duas opções, a do sistema detectado primeiro, só https", async () => {
  const { desktopDownloadOptions } = await import("../frontend/app/workspace-client/desktop-version.ts");
  const win = "https://feed/ConcordDesktop-win-Setup.exe", linux = "https://feed/Dispeak-linux-x86_64.tar.gz";
  assert.deepEqual(desktopDownloadOptions({ downloadUrl: win, linuxDownloadUrl: linux }, "windows"), { recommended: "windows", options: [{ platform: "windows", url: win }, { platform: "linux", url: linux }] });
  assert.deepEqual(desktopDownloadOptions({ downloadUrl: win, linuxDownloadUrl: linux }, "linux"), { recommended: "linux", options: [{ platform: "linux", url: linux }, { platform: "windows", url: win }] });
  assert.equal(desktopDownloadOptions({ downloadUrl: win, linuxDownloadUrl: linux }, null), null); // Mac/celular: sem botão
  assert.equal(desktopDownloadOptions({ downloadUrl: win }, "linux"), null); // backend antigo, sem link do Linux
  assert.deepEqual(desktopDownloadOptions({ downloadUrl: win, linuxDownloadUrl: "http://feed/x.tar.gz" }, "windows"), { recommended: "windows", options: [{ platform: "windows", url: win }] });
});

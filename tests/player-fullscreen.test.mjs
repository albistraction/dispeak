import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("abre o contêiner real de qualquer player em tela cheia", async () => {
  const [room, css] = await Promise.all([
    readFile(new URL("app/room-client.tsx", root), "utf8"),
    readFile(new URL("app/globals.css", root), "utf8"),
  ]);

  assert.match(room, /const playerShellRef = useRef<HTMLDivElement>\(null\)/);
  assert.match(room, /ref=\{playerShellRef\} className="player-shell /);
  assert.match(room, /playerShell\.requestFullscreen\(\)/);
  assert.match(room, /playerShell\.webkitRequestFullscreen\(\)/);
  assert.match(room, /activeVideo\.webkitEnterFullscreen\(\)/);
  assert.match(room, /fullscreenDocument\.webkitExitFullscreen\(\)/);
  assert.doesNotMatch(room, /closest<HTMLElement>\("\.retro-player"\)/);
  assert.match(css, /\.player-shell:fullscreen \{/);
  assert.match(css, /\.player-shell:-webkit-full-screen \{/);
});

test("acompanha entrada e saída de fullscreen padrão e Safari", async () => {
  const room = await readFile(new URL("app/room-client.tsx", root), "utf8");

  assert.match(room, /document\.addEventListener\("fullscreenchange", updateFullscreen\)/);
  assert.match(room, /document\.addEventListener\("webkitfullscreenchange", updateFullscreen\)/);
  assert.match(room, /addEventListener\("webkitbeginfullscreen", enterVideoFullscreen\)/);
  assert.match(room, /addEventListener\("webkitendfullscreen", leaveVideoFullscreen\)/);
});

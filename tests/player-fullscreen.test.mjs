import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("abre o contêiner real de qualquer player em tela cheia", async () => {
  const [room, css] = await Promise.all([
    readFile(new URL("frontend/app/room-client.tsx", root), "utf8"),
    readFile(new URL("frontend/app/globals.css", root), "utf8"),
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
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");

  assert.match(room, /document\.addEventListener\("fullscreenchange", updateFullscreen\)/);
  assert.match(room, /document\.addEventListener\("webkitfullscreenchange", updateFullscreen\)/);
  assert.match(room, /addEventListener\("webkitbeginfullscreen", enterVideoFullscreen\)/);
  assert.match(room, /addEventListener\("webkitendfullscreen", leaveVideoFullscreen\)/);
});

test("mostra mic/fone em tela cheia reaproveitando o mute já existente, sem canal de estado novo", async () => {
  const [room, types, workspace] = await Promise.all([
    readFile(new URL("frontend/app/room-client.tsx", root), "utf8"),
    readFile(new URL("frontend/app/room-client/types.ts", root), "utf8"),
    readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8"),
  ]);

  // A barra de chamada só existe dentro do .player-shell e só quando o navegador
  // realmente fullscreenou esse container E a chamada está conectada —
  // nunca aparece flutuando fora dele (fullscreen não "vaza" DOM irmão).
  // Substituiu a pílula do canto superior direito (ver rendered-html.test.mjs).
  assert.match(room, /const fullscreenCallBar = playerFullscreen && isConnectedToVoice;/);
  assert.match(room, /\{fullscreenCallBar && <div className=\{`fullscreen-call-bar /);
  assert.match(room, /onClick=\{\(\) => onToggleMic\?\.\(\)\}/);
  assert.match(room, /onClick=\{\(\) => onToggleOutput\?\.\(\)\}/);
  // O mute exibido/alternado é o mesmo estado local já usado pelo dock de
  // voz (micMuted/outputMuted, espelhados via setMuted/setOutputMuted no
  // ref) — não duplica em nova prop de estado.
  assert.match(room, /micMuted \? CALL_BAR_MUTED_CLASS : ""\}`\} disabled=\{outputMuted\} aria-pressed=\{micMuted\}/);
  assert.match(room, /outputMuted \? CALL_BAR_MUTED_CLASS : ""\}`\} aria-pressed=\{outputMuted\}/);
  assert.match(types, /onToggleMic\?\(\): void;/);
  assert.match(types, /onToggleOutput\?\(\): void;/);
  // workspace-client.tsx passa os mesmos toggles já usados pelo dock da
  // sidebar (toggleVoiceMute/toggleOutputMute) — mesma via, sem atalho novo.
  assert.match(workspace, /onToggleMic=\{toggleVoiceMute\} onToggleOutput=\{toggleOutputMute\}/);
});

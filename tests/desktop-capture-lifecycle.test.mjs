import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const bridge = await readFile(new URL("../frontend/app/concord-desktop.ts", import.meta.url), "utf8");
const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
const coordinator = await readFile(new URL("../desktop/Concord.Desktop/Capture/NativeCaptureCoordinator.cs", import.meta.url), "utf8");
const capture = await readFile(new URL("../desktop/Concord.Desktop/Capture/WgcWindowVideoCaptureEngine.cs", import.meta.url), "utf8");
const mainWindow = await readFile(new URL("../desktop/Concord.Desktop/MainWindow.xaml.cs", import.meta.url), "utf8");

test("captura Desktop só resolve o start depois do estado Capturing", () => {
  assert.match(bridge, /state\.state === "Capturing" && pendingStart/);
  assert.match(bridge, /pendingStart\.resolve\(\{ audioAvailable: state\.audioAvailable/);
  assert.match(bridge, /state\.state === "Failed" \|\| state\.state === "Idle"/);
});

test("duplo clique é travado por ref síncrona antes do primeiro await", () => {
  const guard = room.indexOf("if (desktopCaptureStartingRef.current) return;");
  const lock = room.indexOf("desktopCaptureStartingRef.current = true;", guard);
  const firstAwait = room.indexOf("await", guard);
  assert.ok(guard >= 0 && lock > guard && firstAwait > lock);
});

test("Idle ou Failed nativo retira a publicação fantasma uma única vez", () => {
  assert.match(room, /state\.state === "Idle" \|\| state\.state === "Failed"/);
  assert.match(room, /desktopNativeEndHandlingRef\.current/);
  assert.match(room, /stopCurrentScreenRef\.current\(true\)/);
});

// Regressão (2026-11-11): excluir a árvore do Dispeak.exe calava também o que o app abriu (o navegador padrão aberto
// por um link do chat nasce filho dele). Só a árvore do navegador do WebView2 (vozes da chamada) fica de fora.
test("tela inteira exclui só a árvore do WebView2 e falha de áudio não derruba vídeo", () => {
  assert.match(coordinator, /LoopbackActivationParams\.ExcludingProcessTree\(ScreenAudioExclusionProcessId\(\)\)/);
  assert.doesNotMatch(coordinator, /ExcludingProcessTree\(Environment\.ProcessId\)/);
  // sem o PID do WebView2, a exclusão ampla continua: nunca retransmitir a chamada vem antes
  assert.match(coordinator, /_callAudioProcessId > 0 \? _callAudioProcessId : Environment\.ProcessId/);
  assert.match(mainWindow, /callAudioProcessId: \(int\)core\.BrowserProcessId/);
  assert.match(coordinator, /O Windows não liberou o áudio desta fonte; o vídeo continua normalmente/);
  assert.match(coordinator, /CaptureStartResult\.Ok\(_audioAvailable, audioWarning\)/);
});

test("janela usa WGC isolado e minimizar só drena quadros", () => {
  assert.match(capture, /GraphicsCaptureItemInterop\.CreateForWindow\(windowHandle\)/);
  assert.match(capture, /if \(NativeMethods\.IsIconic\(_targetWindow\)\) return;/);
  assert.match(capture, /Ao restaurar a janela, os próximos quadros voltam/);
});

test("janela WGC desliga o contorno amarelo antes de começar, sem trocar de API", () => {
  const borderless = capture.indexOf("GraphicsCaptureItemInterop.TryDisableCaptureBorder(session");
  const start = capture.indexOf("session.StartCapture()", borderless);
  assert.ok(borderless >= 0 && start > borderless);
  assert.match(capture, /GraphicsCaptureItemInterop\.CreateForWindow\(windowHandle\)/);
});

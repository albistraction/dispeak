import assert from "node:assert/strict";
import test from "node:test";

// Ponte executada de verdade contra um WebView2 falso: o que ela posta e o que ela entrega.
const posted = [];
let deliver = () => {};
globalThis.window = {
  chrome: { webview: { postMessage: (message) => posted.push(message), addEventListener: (_type, listener) => { deliver = listener; } } },
  setTimeout, clearTimeout,
};
const { ensureConcordDesktopBridge } = await import("../frontend/app/concord-desktop.ts");
const bridge = ensureConcordDesktopBridge();

test("bandeja: estado do microfone/áudio/fala só é postado quando muda", () => {
  posted.length = 0;
  bridge.reportAudioState(false, false);
  bridge.reportAudioState(false, false);
  bridge.reportAudioState(true, false);
  bridge.reportAudioState(false, false, true);
  bridge.reportAudioState(false, false, true);
  assert.deepEqual(posted, [
    { type: "shell.audioState", payload: { micMuted: false, outputMuted: false, speaking: false } },
    { type: "shell.audioState", payload: { micMuted: true, outputMuted: false, speaking: false } },
    { type: "shell.audioState", payload: { micMuted: false, outputMuted: false, speaking: true } },
  ]);
});

test("menu da bandeja: só as duas ações conhecidas chegam a quem escuta", () => {
  const received = [];
  const stop = bridge.onAudioCommand((action) => received.push(action));
  deliver({ data: { type: "shell.audioCommand", payload: { action: "toggleMic" } } });
  deliver({ data: { type: "shell.audioCommand", payload: { action: "toggleOutput" } } });
  deliver({ data: { type: "shell.audioCommand", payload: { action: "leaveCall" } } });
  deliver({ data: { type: "shell.audioCommand" } });
  stop();
  deliver({ data: { type: "shell.audioCommand", payload: { action: "toggleMic" } } });
  assert.deepEqual(received, ["toggleMic", "toggleOutput"]);
});

test("captura nativa: capture.stats chega a quem escuta com os números e a janela minimizada", () => {
  const received = [];
  const stop = bridge.onCaptureStats((stats) => received.push(stats));
  deliver({ data: { type: "capture.stats", payload: { sourceFps: 12.5, publishedFps: 12 } } });
  deliver({ data: { type: "capture.stats", payload: { sourceFps: "60" } } });
  deliver({ data: { type: "capture.stats", payload: { sourceFps: 0, publishedFps: 0, sourceMinimized: true } } });
  deliver({ data: { type: "capture.stats", payload: { sourceFps: 0, publishedFps: 0, sourceMinimized: "sim" } } });
  stop();
  assert.deepEqual(received, [
    { sourceFps: 12.5, publishedFps: 12, sourceMinimized: false }, // app nativo antigo: sem o campo
    { sourceFps: 0, publishedFps: 0, sourceMinimized: true },
    { sourceFps: 0, publishedFps: 0, sourceMinimized: false },
  ]);
});

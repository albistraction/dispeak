import assert from "node:assert/strict";
import test from "node:test";
import {
  captureFpsCeiling,
  displayAudioConstraints,
  displayVideoConstraints,
  shareAudioIncludesCallVoices,
  shouldAcceptRemoteScreenStop,
} from "../frontend/app/screen-capture.ts";

test("captura web oferece 30 fps por padrão e 60 como opção sem exceder o pedido", () => {
  assert.deepEqual(displayVideoConstraints(30, true), {
    width: { ideal: 1920, max: 1920 },
    height: { ideal: 1080, max: 1080 },
    frameRate: { ideal: 30, max: 30 },
    displaySurface: "window",
  });
  assert.deepEqual(displayVideoConstraints(60, false).frameRate, { ideal: 60, max: 60 });
  assert.equal(captureFpsCeiling(30, 60), 30);
  assert.equal(captureFpsCeiling(60, 29.8), 30);
  assert.equal(captureFpsCeiling(30), 30);
});

// Regressão (2026-11-10): com restrictOwnAudio: true, o Chromium/Brave no Windows exclui o navegador inteiro do
// loopback — som de outra aba/janela do mesmo navegador chegava mudo a quem assiste, sem nenhum aviso.
test("não pede para tirar o som do próprio navegador (outra aba chegava muda) nem muta o filme local", () => {
  assert.deepEqual(displayAudioConstraints({ restrictOwnAudio: true, suppressLocalAudioPlayback: true }), {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    restrictOwnAudio: false,
    suppressLocalAudioPlayback: false,
  });
  assert.equal("restrictOwnAudio" in displayAudioConstraints({}), false);
});

test("avisa que as vozes da chamada vão junto em janela e tela inteira, nunca em aba", () => {
  assert.equal(shareAudioIncludesCallVoices("window"), true);
  assert.equal(shareAudioIncludesCallVoices("monitor"), true);
  assert.equal(shareAudioIncludesCallVoices(undefined), true);
  assert.equal(shareAudioIncludesCallVoices("browser"), false);
});

test("participante novo não pode encerrar a tela anunciada por outra pessoa", () => {
  assert.equal(shouldAcceptRemoteScreenStop("streamer-1", "streamer-1"), true);
  assert.equal(shouldAcceptRemoteScreenStop("streamer-1", "recem-chegado"), false);
  assert.equal(shouldAcceptRemoteScreenStop(null, "recem-chegado"), false);
});

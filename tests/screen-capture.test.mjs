import assert from "node:assert/strict";
import test from "node:test";
import {
  captureFpsCeiling,
  displayAudioConstraints,
  displayVideoConstraints,
  ownCallAudioIsolationConfirmed,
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

test("pede ao navegador para remover a voz da call sem mutar o filme local", () => {
  assert.deepEqual(displayAudioConstraints({ restrictOwnAudio: true, suppressLocalAudioPlayback: true }), {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    restrictOwnAudio: true,
    suppressLocalAudioPlayback: false,
  });
  assert.equal("restrictOwnAudio" in displayAudioConstraints({}), false);
});

test("só considera o isolamento confirmado quando o navegador realmente o aplicou", () => {
  assert.equal(ownCallAudioIsolationConfirmed({ restrictOwnAudio: true }), true);
  assert.equal(ownCallAudioIsolationConfirmed({}), false);
});

test("participante novo não pode encerrar a tela anunciada por outra pessoa", () => {
  assert.equal(shouldAcceptRemoteScreenStop("streamer-1", "streamer-1"), true);
  assert.equal(shouldAcceptRemoteScreenStop("streamer-1", "recem-chegado"), false);
  assert.equal(shouldAcceptRemoteScreenStop(null, "recem-chegado"), false);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  displayAudioConstraints,
  ownCallAudioIsolationConfirmed,
  shouldAcceptRemoteScreenStop,
} from "../app/screen-capture.ts";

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

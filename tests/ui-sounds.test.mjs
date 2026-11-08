import assert from "node:assert/strict";
import test from "node:test";
import { UI_SOUND_PROFILES } from "../frontend/app/ui-sounds.ts";

test("entrada sobe e saída desce com assinaturas claramente diferentes", () => {
  const enter = UI_SOUND_PROFILES["voice-enter"];
  const leave = UI_SOUND_PROFILES["voice-leave"];
  const enterFrequencies = enter.tones.map(([frequency]) => frequency);
  const leaveFrequencies = leave.tones.map(([frequency]) => frequency);

  assert.ok(enterFrequencies.every((frequency, index) => index === 0 || frequency > enterFrequencies[index - 1]));
  assert.ok(leaveFrequencies.every((frequency, index) => index === 0 || frequency < leaveFrequencies[index - 1]));
  assert.notEqual(enter.wave, leave.wave);
  assert.ok(leave.tones.at(-1)[1] + leave.tones.at(-1)[2] > enter.tones.at(-1)[1] + enter.tones.at(-1)[2]);
});

test("toque privado tem duas batidas e retorno diferente para quem liga", () => {
  const incoming = UI_SOUND_PROFILES["call-ring"];
  const outgoing = UI_SOUND_PROFILES["call-outgoing"];
  assert.equal(incoming.tones.length, 4);
  assert.equal(outgoing.tones.length, 4);
  assert.equal(incoming.tones[0][1], incoming.tones[1][1]);
  assert.ok(incoming.tones[2][1] > incoming.tones[0][1]);
  assert.notEqual(incoming.wave, outgoing.wave);
});

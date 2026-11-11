import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  DEFAULT_YOUTUBE_VOLUME,
  YOUTUBE_VOLUME_STORAGE_KEY,
  parseYoutubeVolume,
  serializeYoutubeVolume,
  toggledYoutubeVolume,
  youtubePlayerCommand,
  youtubeSliderValue,
  youtubeVolumeFromSlider,
} from "../frontend/app/room-client/youtube-volume.ts";

test("volume do YouTube: chave dispeak- e leitura tolerante a lixo", () => {
  assert.equal(YOUTUBE_VOLUME_STORAGE_KEY, "dispeak-youtube-volume");
  assert.deepEqual(parseYoutubeVolume(null), DEFAULT_YOUTUBE_VOLUME);
  assert.deepEqual(parseYoutubeVolume("lixo"), DEFAULT_YOUTUBE_VOLUME);
  assert.deepEqual(parseYoutubeVolume(JSON.stringify({ volume: 3 })), DEFAULT_YOUTUBE_VOLUME);
  assert.deepEqual(parseYoutubeVolume(JSON.stringify({ volume: 0.456, muted: true })), { volume: 0.46, muted: true });
  assert.deepEqual(parseYoutubeVolume(serializeYoutubeVolume({ volume: 0.3, muted: false })), { volume: 0.3, muted: false });
});

test("volume do YouTube: slider em 0 muta sem perder o volume; mexer de novo desmuta", () => {
  const muted = youtubeVolumeFromSlider({ volume: 0.7, muted: false }, 0);
  assert.deepEqual(muted, { volume: 0.7, muted: true });
  assert.equal(youtubeSliderValue(muted), 0);
  assert.deepEqual(youtubeVolumeFromSlider(muted, 0.4), { volume: 0.4, muted: false });
});

test("volume do YouTube: alto-falante alterna o mudo e desmutar nunca volta em 0", () => {
  assert.deepEqual(toggledYoutubeVolume({ volume: 0.5, muted: false }), { volume: 0.5, muted: true });
  assert.deepEqual(toggledYoutubeVolume({ volume: 0.5, muted: true }), { volume: 0.5, muted: false });
  assert.deepEqual(toggledYoutubeVolume({ volume: 0, muted: true }), { volume: 0.1, muted: false });
});

test("volume do YouTube: comando da IFrame API em 0–100, volume 0 também é mudo", () => {
  assert.deepEqual(youtubePlayerCommand({ volume: 0.35, muted: false }), { volume: 35, muted: false });
  assert.deepEqual(youtubePlayerCommand({ volume: 0, muted: false }), { volume: 0, muted: true });
  assert.deepEqual(youtubePlayerCommand({ volume: 1, muted: true }), { volume: 100, muted: true });
});

// Regressão (2026-11-10): quem não conduz o YouTube (controls: 0) não tinha controle de volume nenhum.
// O volume é local: aplicado no player desta pessoa, sem sinalização e sem mexer na sincronia.
test("volume do YouTube de quem assiste: local, aplicado no onReady e nunca enviado à sala", async () => {
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  assert.match(room, /applyYoutubeVolume\(event\.target\);\s*if \(!conductor\) startYoutubeFollowerCorrection\(\)/);
  assert.match(room, /function youtubeVolumeControl\(\): MediaVolume \{/);
  const commit = room.slice(room.indexOf("function commitYoutubeVolume"), room.indexOf("function youtubeVolumeControl"));
  assert.doesNotMatch(commit, /broadcastWire|sendSignal|announceSync/, "volume local nunca trafega");
  assert.match(room, /syncSession\?\.kind === "youtube" && playerActions\.volume && <StreamAudioControl [^>]*volume=\{youtubeVolumeControl\(\)\}/);
});

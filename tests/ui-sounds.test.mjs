import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import test from "node:test";
import { UI_SOUND_PROFILES, callConnectionSound, uiSoundLength } from "../frontend/app/ui-sounds.ts";

const frequencies = (sound) => UI_SOUND_PROFILES[sound].tones.map(([frequency]) => frequency);
const rising = (sound) => frequencies(sound).every((frequency, index, all) => index === 0 || frequency > all[index - 1]);
const falling = (sound) => frequencies(sound).every((frequency, index, all) => index === 0 || frequency < all[index - 1]);

test("entrada sobe e saída desce com assinaturas claramente diferentes", () => {
  assert.ok(rising("voice-enter"));
  assert.ok(falling("voice-leave"));
  assert.notEqual(UI_SOUND_PROFILES["voice-enter"].wave, UI_SOUND_PROFILES["voice-leave"].wave);
  assert.ok(uiSoundLength(UI_SOUND_PROFILES["voice-leave"]) > uiSoundLength(UI_SOUND_PROFILES["voice-enter"]));
});

test("o que começa sobe e o que termina desce, em pares", () => {
  for (const [start, end] of [["user-join", "user-leave"], ["mic-unmute", "mic-mute"], ["audio-unmute", "audio-mute"], ["stream-start", "stream-stop"], ["viewer-join", "viewer-leave"]]) {
    assert.ok(rising(start), `${start} deveria subir`);
    assert.ok(falling(end), `${end} deveria descer`);
  }
  assert.ok(falling("call-disconnected"));
});

test("eventos dos outros são mais discretos que os meus; ensurdecer é mais grave que mutar", () => {
  assert.ok(UI_SOUND_PROFILES["user-join"].tones.length < UI_SOUND_PROFILES["voice-enter"].tones.length);
  assert.ok(UI_SOUND_PROFILES["user-join"].volume < UI_SOUND_PROFILES["voice-enter"].volume);
  assert.ok(UI_SOUND_PROFILES["viewer-join"].volume < UI_SOUND_PROFILES["stream-start"].volume);
  assert.ok(Math.min(...frequencies("audio-mute")) < Math.min(...frequencies("mic-mute")));
});

test("mensagem, mensagem direta e menção são distinguíveis", () => {
  const signature = (sound) => frequencies(sound).join(",");
  assert.equal(new Set(["message", "message-direct", "mention"].map(signature)).size, 3);
  assert.ok(frequencies("message-direct").length > frequencies("message").length);
  // a menção repete a primeira nota (o "ei, você")
  assert.equal(frequencies("mention")[0], frequencies("mention")[1]);
});

test("família quente: nada de onda quadrada/dente de serra, volume baixo, passa-baixa e duração curta", () => {
  for (const [sound, profile] of Object.entries(UI_SOUND_PROFILES)) {
    assert.ok(["sine", "triangle"].includes(profile.wave), `${sound} usa ${profile.wave}`);
    assert.ok(profile.volume > 0 && profile.volume <= 0.06, `${sound} alto demais`);
    assert.ok((profile.cutoff ?? 2400) <= 3200, `${sound} sem filtro`);
    // a campainha repete a cada 3,2 s: precisa caber; o resto é um toque curto
    assert.ok(uiSoundLength(profile) < (sound.startsWith("call-") ? 3.2 : 1), `${sound} longo demais`);
    for (const [frequency] of profile.tones) assert.ok(frequency >= 100 && frequency <= 2000, `${sound}: ${frequency} Hz fora da faixa confortável`);
  }
});

test("toque recebido e retorno de quem liga são diferentes", () => {
  const incoming = UI_SOUND_PROFILES["call-ring"];
  const outgoing = UI_SOUND_PROFILES["call-outgoing"];
  assert.notEqual(incoming.wave, outgoing.wave);
  assert.ok(Math.max(...outgoing.tones.map(([frequency]) => frequency)) < Math.max(...incoming.tones.map(([frequency]) => frequency)), "o retorno é mais abafado");
});

test("som da conexão: caiu, voltou, e o primeiro conectar só na ligação privada", () => {
  assert.equal(callConnectionSound("connected", "recovering", false), "call-disconnected");
  assert.equal(callConnectionSound("degraded", "offline-retrying", false), "call-disconnected");
  assert.equal(callConnectionSound("recovering", "connected", false), "call-connected");
  assert.equal(callConnectionSound("offline-retrying", "connected", true), "call-connected");
  assert.equal(callConnectionSound("connecting", "connected", true), "call-connected");
  assert.equal(callConnectionSound("connecting", "connected", false), null);
  assert.equal(callConnectionSound("connected", "degraded", false), null);
  assert.equal(callConnectionSound("degraded", "connected", false), null);
  assert.equal(callConnectionSound("connected", "idle", false), null, "sair de propósito toca voice-leave, não queda");
  assert.equal(callConnectionSound("connected", "connected", false), null);
});

test("os sons são sintetizados: nenhum arquivo de áudio no frontend", async () => {
  const files = await readdir(new URL("../frontend/app/", import.meta.url), { recursive: true });
  assert.deepEqual(files.filter((file) => /\.(mp3|ogg|wav|m4a|flac)$/i.test(file)), []);
});

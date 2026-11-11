import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { applyOutputToContext, applyOutputToElement, getOutputDeviceId, onOutputDeviceChange, outputDeviceOptions, resolveOutputDevice, setOutputDeviceId } from "../frontend/app/audio-output.ts";

const root = new URL("../", import.meta.url);

test("lista só as saídas de áudio, com rótulo de reserva quando o navegador ainda não deu permissão", () => {
  const devices = [
    { kind: "audioinput", deviceId: "mic", label: "Microfone" },
    { kind: "audiooutput", deviceId: "default", label: "Padrão - Alto-falantes" },
    { kind: "audiooutput", deviceId: "fone", label: "" },
    { kind: "audiooutput", deviceId: "", label: "" },
  ];
  assert.deepEqual(outputDeviceOptions(devices), [{ deviceId: "default", label: "Padrão - Alto-falantes" }, { deviceId: "fone", label: "Saída 2" }]);
});

test("a escolha salva vale enquanto o dispositivo existir; se sumir, volta à padrão e avisa", () => {
  const options = [{ deviceId: "fone", label: "Fone" }];
  assert.deepEqual(resolveOutputDevice("", options), { deviceId: "", missing: false });
  assert.deepEqual(resolveOutputDevice("default", options), { deviceId: "", missing: false });
  assert.deepEqual(resolveOutputDevice("fone", options), { deviceId: "fone", missing: false });
  assert.deepEqual(resolveOutputDevice("caixa", options), { deviceId: "", missing: true });
  assert.deepEqual(resolveOutputDevice("caixa", []), { deviceId: "caixa", missing: false }, "sem lista (sem permissão) não dá para afirmar que sumiu");
});

test("trocar a saída avisa quem toca som e aplica setSinkId em elementos e AudioContexts", async () => {
  const seen = [];
  const stop = onOutputDeviceChange((deviceId) => seen.push(deviceId));
  setOutputDeviceId("fone");
  setOutputDeviceId("fone");
  stop();
  setOutputDeviceId("");
  assert.deepEqual(seen, ["fone"], "sem aviso repetido e nada depois de cancelar");
  assert.equal(getOutputDeviceId(), "");

  const calls = [];
  const element = { sinkId: "", setSinkId: async (id) => { calls.push(id); element.sinkId = id; } };
  assert.equal(await applyOutputToElement(element, "fone"), true);
  assert.equal(await applyOutputToElement(element, "fone"), true);
  assert.deepEqual(calls, ["fone"], "não reaplica a mesma saída");
  assert.equal(await applyOutputToElement({}, "fone"), false, "sem setSinkId (Firefox antigo/Safari) não quebra");
  assert.equal(await applyOutputToElement({ sinkId: "", setSinkId: async () => { throw new Error("NotAllowedError"); } }, "fone"), false);
  const context = { sinkId: "", setSinkId: async (id) => { context.sinkId = id; } };
  assert.equal(await applyOutputToContext(context, "fone"), true);
  assert.equal(context.sinkId, "fone");
  assert.equal(await applyOutputToContext({}, "fone"), false);
});

test("o seletor de saída espelha o do microfone e cobre vozes, transmissão, soundboard, teste do microfone e sons da interface", async () => {
  const workspace = await readFile(new URL("frontend/app/workspace-client.tsx", root), "utf8");
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  const sounds = await readFile(new URL("frontend/app/ui-sounds.ts", root), "utf8");
  assert.match(workspace, /aria-label="Dispositivo de saída"/);
  assert.match(workspace, />Saída de áudio\{devicesLoading \? <Skeleton[^>]*\/> : <Select/);
  assert.match(workspace, /Seu navegador não permite escolher a saída de áudio\./);
  assert.match(workspace, /O dispositivo de saída escolhido não está mais disponível\./);
  assert.match(workspace, /devices\.addEventListener\("devicechange", onChange\);/);
  assert.match(workspace, /localStorage\.setItem\(OUTPUT_DEVICE_STORAGE_KEY, deviceId\)/);
  assert.match(workspace, /configureUiSoundsOutput\(routedOutput\);/);
  assert.match(workspace, /void applyOutputToElement\(audio\);\s*audio\.srcObject = stream;/, "o retorno do teste do microfone também");
  assert.match(room, /voiceMeshAudiosRef\.current\.set\(targetSessionId, audio\);\s*void applyOutputToElement\(audio\);/, "cada <audio> novo da malha nasce na saída escolhida");
  assert.match(room, /for \(const element of \[\.\.\.screenAudiosRef\.current\.values\(\), videoRef\.current, streamVideoRef\.current\]\) void applyOutputToElement\(element, deviceId\);/);
  assert.match(room, /screenAudiosRef\.current\.set\(item\.id, audio\);[\s\S]{0,200}?const created = audio;\s*void applyOutputToElement\(created\)\.then\(\(\) => \{/, "cada <audio> de transmissão nasce na saída escolhida e toca de novo depois dela");
  assert.match(room, /soundboardOutputRef\.current \?\?= routedOutput\(context\);/);
  assert.match(sounds, /connect\(sharedOutput\?\.node \?\? context\.destination\)/);
});

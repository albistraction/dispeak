import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// A lógica de decisão da autorrecuperação (classificar estado de transporte,
// decidir se promove disconnected->failed, avaliar amostra de congelamento)
// é pura e mora em app/room-client/sfu-recovery.ts, sem import de
// api-client.ts — por isso é testada com fakes de verdade em
// tests/sfu-recovery.test.mjs. Aqui (module com import transitivo de
// api-client.ts, que usa sintaxe TS que o "type-stripping" do Node não
// executa) os testes travam por invariante de código-fonte que a classe
// realmente liga essas decisões a connectionstatechange/iceconnectionstatechange
// e expõe os eventos que o RoomClient precisa para recuperar a sessão.
test("CloudflareSfuSession monitora estado de conexão/ICE e expõe eventos tipados de recuperação", async () => {
  const source = await readFile(new URL("../frontend/app/cloudflare-sfu.ts", import.meta.url), "utf8");
  assert.match(source, /addEventListener\("connectionstatechange"/);
  assert.match(source, /addEventListener\("iceconnectionstatechange"/);
  assert.match(source, /onStateChange\(listener: \(phase: SfuConnectionPhase\)/);
  assert.match(source, /onFreeze\(listener: \(event: SfuFreezeEvent\)/);
  assert.match(source, /classifyTransportState\(this\.peer\.connectionState, this\.peer\.iceConnectionState\)/);
  assert.match(source, /stillDownAfterGracePeriod\(this\.peer\.connectionState, this\.peer\.iceConnectionState\)/);
});

test("CloudflareSfuSession roda um watchdog de quadro congelado baseado em getStats", async () => {
  const source = await readFile(new URL("../frontend/app/cloudflare-sfu.ts", import.meta.url), "utf8");
  assert.match(source, /setInterval\(\(\) => void this\.pollFreezeWatchdog\(\), FREEZE_POLL_MS\)/);
  assert.match(source, /this\.peer\.getStats\(\)/);
  assert.match(source, /evaluateFreezeSample\(/);
  assert.match(source, /framesDecoded/);
});

test("SFU fica atrás do backend e nunca inclui segredo no cliente", async () => {
  const source = await readFile(new URL("../frontend/app/cloudflare-sfu.ts", import.meta.url), "utf8");
  assert.match(source, /\/api\/calls\/\$\{this\.roomId\}\/sfu\/sessions/);
  assert.doesNotMatch(source, /CLOUDFLARE_SFU_APP_SECRET|Authorization\s*:/);
  assert.match(source, /sessionId.*trackName/s);
});

test("SFU respeita a taxa de quadros escolhida para compartilhamento", async () => {
  const source = await readFile(new URL("../frontend/app/cloudflare-sfu.ts", import.meta.url), "utf8");
  assert.match(source, /publish\(stream: MediaStream, options: SfuPublishOptions/);
  assert.match(source, /\? \[\{ maxBitrate, maxFramerate, scaleResolutionDownBy: 1 \}\]/);
  // simulcast (ADR 0003): a camada cheia tem o mesmo teto e a mesma cadência; a pequena só desce a resolução
  assert.match(source, /\{ rid: SFU_SIMULCAST_RIDS\[0\], maxBitrate, maxFramerate, scaleResolutionDownBy: 1 \}/);
  assert.match(source, /\{ rid: SFU_SIMULCAST_RIDS\[1\], \.\.\.low \}/);
  // a reserva nunca passa do teto nem da cadência da cheia
  assert.match(source, /maxBitrate: Math\.max\(150_000, Math\.min\(maxBitrate, /);
  assert.match(source, /maxFramerate: Math\.max\(1, Math\.min\(maxFramerate, /);
  assert.match(source, /parameters\.degradationPreference = options\.degradationPreference/);
  assert.doesNotMatch(source, /maxFramerate:\s*30/);
});

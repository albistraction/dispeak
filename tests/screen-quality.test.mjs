import assert from "node:assert/strict";
import test from "node:test";
import {
  CAMERA_MAX_BITRATE_BPS,
  SFU_SIMULCAST_LAYERS,
  SIMULCAST_LOW_MAX_KBPS,
  SIMULCAST_LOW_MIN_KBPS,
  simulcastLowBitrate,
  screenEncodingKey,
  GAME_LOSS_THRESHOLD,
  GAME_MAX_KBPS,
  GAME_MIN_KBPS,
  SCREEN_LOSS_PENALTY,
  SCREEN_LOSS_THRESHOLD,
  SCREEN_MAX_60FPS_KBPS,
  SCREEN_MAX_KBPS,
  SCREEN_MIN_KBPS,
  SCREEN_UPLOAD_BUDGET_KBPS,
  screenDegradationPreference,
  screenEncodingFor,
} from "../frontend/app/screen-quality.ts";

const kbps = (encoding) => encoding.maxBitrate / 1000;

test("divide o orçamento de upload entre os participantes", () => {
  // com poucos pares o teto por fluxo manda, não o orçamento
  assert.equal(kbps(screenEncodingFor(1, 0)), SCREEN_MAX_KBPS);
  assert.equal(kbps(screenEncodingFor(2, 0)), SCREEN_MAX_KBPS);
  assert.equal(kbps(screenEncodingFor(4, 0)), SCREEN_MAX_KBPS);

  // a partir daí o orçamento passa a apertar cada fluxo
  assert.equal(kbps(screenEncodingFor(5, 0)), Math.round(SCREEN_UPLOAD_BUDGET_KBPS / 5));
  assert.equal(kbps(screenEncodingFor(6, 0)), Math.round(SCREEN_UPLOAD_BUDGET_KBPS / 6));
});

// O orçamento vale enquanto couber acima do piso por fluxo. Passando disso, o
// piso vence de propósito: dividir mais só produziria vídeo inassistível para
// todo mundo. O ponto de virada é orçamento / piso.
const PARES_ATE_ONDE_O_ORCAMENTO_MANDA = Math.floor(SCREEN_UPLOAD_BUDGET_KBPS / SCREEN_MIN_KBPS);

test("o orçamento de upload é respeitado enquanto o piso permitir", () => {
  for (let peers = Math.ceil(SCREEN_UPLOAD_BUDGET_KBPS / SCREEN_MAX_KBPS); peers <= PARES_ATE_ONDE_O_ORCAMENTO_MANDA; peers += 1) {
    const total = kbps(screenEncodingFor(peers, 0)) * peers;
    // a folga de `peers` kbps absorve o arredondamento da divisão
    assert.ok(total <= SCREEN_UPLOAD_BUDGET_KBPS + peers, `com ${peers} pares o total foi ${total} kbps`);
  }
});

test("acima do ponto de virada o piso vence o orçamento, e isso é deliberado", () => {
  const acima = PARES_ATE_ONDE_O_ORCAMENTO_MANDA + 1;
  assert.equal(kbps(screenEncodingFor(acima, 0)), SCREEN_MIN_KBPS);
  assert.ok(kbps(screenEncodingFor(acima, 0)) * acima > SCREEN_UPLOAD_BUDGET_KBPS);
});

test("respeita o piso por fluxo mesmo com muita gente", () => {
  // O piso impede que grupos grandes recebam vídeo completamente inassistível.
  assert.equal(kbps(screenEncodingFor(20, 0)), SCREEN_MIN_KBPS);
  assert.equal(kbps(screenEncodingFor(100, 0)), SCREEN_MIN_KBPS);
});

test("penaliza apenas quem está perdendo pacote", () => {
  const saudavel = screenEncodingFor(4, 0);
  const noLimite = screenEncodingFor(4, SCREEN_LOSS_THRESHOLD);
  const perdendo = screenEncodingFor(4, SCREEN_LOSS_THRESHOLD + 0.01);

  // no limiar ainda não penaliza: a comparação é estritamente maior
  assert.equal(noLimite.maxBitrate, saudavel.maxBitrate);
  assert.ok(perdendo.maxBitrate < saudavel.maxBitrate, "perda acima do limiar deve reduzir o bitrate");
  assert.equal(kbps(perdendo), Math.round(kbps(saudavel) * SCREEN_LOSS_PENALTY));
});

test("a penalidade nunca derruba abaixo do piso", () => {
  assert.equal(kbps(screenEncodingFor(20, 0.5)), SCREEN_MIN_KBPS);
  assert.equal(kbps(screenEncodingFor(100, 1)), SCREEN_MIN_KBPS);
});

test("preserva Full HD mesmo quando o bitrate precisa baixar", () => {
  assert.equal(screenEncodingFor(1, 0).scaleResolutionDownBy, 1);
  assert.equal(screenEncodingFor(6, 0).scaleResolutionDownBy, 1);
  assert.equal(screenEncodingFor(30, 1).scaleResolutionDownBy, 1);
});

test("perfil de jogo prioriza fluidez e reduz resolução sob pressão", () => {
  const saudavel = screenEncodingFor(1, 0, "game");
  const doisEspectadores = screenEncodingFor(2, 0, "game");
  const perdendo = screenEncodingFor(4, GAME_LOSS_THRESHOLD + 0.01, "game");

  assert.equal(kbps(saudavel), GAME_MAX_KBPS);
  assert.equal(saudavel.degradationPreference, "maintain-framerate");
  assert.equal(saudavel.maxFramerate, 30);
  assert.equal(saudavel.scaleResolutionDownBy, 1);
  assert.equal(doisEspectadores.scaleResolutionDownBy, 1.5);
  assert.ok(kbps(perdendo) >= GAME_MIN_KBPS && kbps(perdendo) < GAME_MAX_KBPS);
  assert.equal(perdendo.scaleResolutionDownBy, 1.5);
});

test("perfil de nitidez nunca reduz a resolução e mantém prioridade visual", () => {
  for (const peers of [1, 4, 8, 20]) {
    const encoding = screenEncodingFor(peers, 0.5, "clarity");
    assert.equal(encoding.degradationPreference, "maintain-resolution");
    assert.equal(encoding.scaleResolutionDownBy, 1);
    assert.equal(encoding.maxFramerate, 30);
  }
});

test("entrar mais gente nunca aumenta o bitrate de cada fluxo", () => {
  let anterior = Infinity;
  for (let peers = 1; peers <= 30; peers += 1) {
    const atual = kbps(screenEncodingFor(peers, 0));
    assert.ok(atual <= anterior, `de ${peers - 1} para ${peers} pares o bitrate subiu`);
    anterior = atual;
  }
});

test("entradas inválidas de getStats caem no caso conservador", () => {
  const referencia = screenEncodingFor(1, 0);
  for (const invalido of [0, -3, NaN, Infinity, undefined, null]) {
    assert.deepEqual(screenEncodingFor(invalido, 0), referencia, `peerCount inválido: ${invalido}`);
  }
  for (const invalido of [NaN, Infinity, -1, undefined, null]) {
    assert.deepEqual(screenEncodingFor(4, invalido), screenEncodingFor(4, 0), `fractionLost inválido: ${invalido}`);
  }
});

test("maxFramerate respeita o fps pedido em vez de ficar fixo em 30", () => {
  assert.equal(screenEncodingFor(1, 0, "clarity", 60).maxFramerate, 60);
  assert.equal(screenEncodingFor(1, 0, "clarity", 15).maxFramerate, 15);
  assert.equal(screenEncodingFor(1, 0).maxFramerate, 30, "sem 4º argumento continua 30 (padrão)");
  assert.equal(screenEncodingFor(1, 0, "clarity", 0).maxFramerate, 30, "fps inválido cai no padrão");
  assert.equal(screenEncodingFor(1, 0, "clarity", NaN).maxFramerate, 30, "fps inválido cai no padrão");
});

// "Nitidez" segura o Full HD mesmo a 60 fps (antes 60 fps forçava
// maintain-framerate e a imagem encolhia); "Jogo" segura a cadência.
test("Nitidez segura a resolução em qualquer fps; Jogo e captura de jogo seguram a cadência", () => {
  assert.equal(screenDegradationPreference("clarity"), "maintain-resolution");
  assert.equal(screenDegradationPreference("game"), "maintain-framerate");
  assert.equal(screenDegradationPreference("clarity", true), "maintain-framerate", "captura de jogo do Concord Desktop");
  for (const fps of [30, 60]) assert.equal(screenEncodingFor(1, 0, "clarity", fps).scaleResolutionDownBy, 1, `Nitidez a ${fps} fps nunca reduz a resolução`);
});

test("Nitidez a 60 fps sobe o teto para 15 Mbps e o orçamento continua dividindo", () => {
  assert.equal(SCREEN_MAX_60FPS_KBPS, 15000);
  assert.equal(kbps(screenEncodingFor(1, 0, "clarity", 60)), 15000);
  assert.equal(kbps(screenEncodingFor(2, 0, "clarity", 60)), 15000);
  assert.equal(kbps(screenEncodingFor(4, 0, "clarity", 60)), SCREEN_UPLOAD_BUDGET_KBPS / 4);
  assert.equal(kbps(screenEncodingFor(1, 0, "clarity", 30)), SCREEN_MAX_KBPS, "30 fps continua em 8 Mbps");
  assert.equal(kbps(screenEncodingFor(1, 0, "game", 60)), GAME_MAX_KBPS, "Jogo mantém o próprio teto");
});

test("sempre devolve números utilizáveis pela WebRTC", () => {
  for (let peers = 1; peers <= 30; peers += 1) {
    for (const loss of [0, 0.02, 0.05, 0.3, 1]) {
      const { maxBitrate, scaleResolutionDownBy } = screenEncodingFor(peers, loss);
      assert.ok(Number.isInteger(maxBitrate) && maxBitrate > 0, `maxBitrate inválido em ${peers}/${loss}`);
      assert.equal(scaleResolutionDownBy, 1, `escala inválida em ${peers}/${loss}`);
      assert.ok(maxBitrate >= SCREEN_MIN_KBPS * 1000 && maxBitrate <= SCREEN_MAX_KBPS * 1000);
    }
  }
});

// Cada setParameters reconfigura o encoder (medido no Edge 156: chamado a cada
// 700 ms derrubava 1080p30 H.264 para 2–24 fps); o reajuste só aplica mudanças.
test("o reajuste periódico da tela só chama setParameters quando a codificação muda", async () => {
  const base = { maxBitrate: 8_000_000, maxFramerate: 30, scaleResolutionDownBy: 1, priority: "high", networkPriority: "high" };
  assert.equal(screenEncodingKey({ ...base }, "maintain-resolution"), screenEncodingKey({ ...base }, "maintain-resolution"));
  for (const change of [{ maxBitrate: 6_400_000 }, { maxFramerate: 60 }, { scaleResolutionDownBy: 1.5 }])
    assert.notEqual(screenEncodingKey({ ...base, ...change }, "maintain-resolution"), screenEncodingKey(base, "maintain-resolution"));
  assert.notEqual(screenEncodingKey(base, "maintain-framerate"), screenEncodingKey(base, "maintain-resolution"));
  const { readFile } = await import("node:fs/promises");
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  assert.ok(room.includes("if (appliedScreenEncodingRef.current.get(sender) === appliedKey) return;"));
  assert.ok(room.includes("appliedScreenEncodingRef.current.delete(sender);"), "falha no setParameters libera nova tentativa");
  assert.ok(room.includes("if (sfuSender) await applyScreenEncoding(sfuSender, 1, 0, true);"), "perda oscilando não reconfigura o encoder da publicação no SFU");
});

// ADR 0003: a camada cheia do simulcast é a codificação de sempre (nunca reduzida); a pequena é proporcional aos
// pixels (¼), com piso e teto, e nunca maior que a cheia.
test("simulcastLowBitrate: ¼ da cheia, entre o piso e o teto, nunca acima da cheia", () => {
  assert.equal(SFU_SIMULCAST_LAYERS, 2);
  assert.equal(simulcastLowBitrate(8_000_000), 2_000_000);
  assert.equal(simulcastLowBitrate(15_000_000), SIMULCAST_LOW_MAX_KBPS * 1000);
  assert.equal(simulcastLowBitrate(800_000), SIMULCAST_LOW_MIN_KBPS * 1000);
  assert.equal(simulcastLowBitrate(200_000), 200_000, "nunca acima da camada cheia");
  assert.equal(simulcastLowBitrate(CAMERA_MAX_BITRATE_BPS), 625_000);
});

test("simulcastLowBitrate: desligado (1 camada) ou entrada inválida = sem camada pequena", () => {
  assert.equal(simulcastLowBitrate(8_000_000, 1), null);
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(simulcastLowBitrate(bad), null);
});

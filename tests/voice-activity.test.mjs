import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SENSITIVITY,
  PLAYBACK_BOOST,
  PLAYBACK_BOOST_IDLE,
  SPEAKING_ANALYSER,
  SPEAKING_IDLE,
  SPEAKING_START_MS,
  SPEAKING_STOP_MS,
  gateThresholdToSensitivity,
  sensitivityToGateThreshold,
  sensitivityToSpeakingThreshold,
  speakingThresholdFor,
  stepPlaybackBoost,
  stepSpeaking,
  timeDomainRms,
} from "../frontend/app/voice-activity.ts";
import { DEFAULT_VOICE_SETTINGS } from "../frontend/app/voice-settings.ts";

const close = (actual, expected, epsilon = 1e-9) => assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} ≠ ${expected}`);

// Mapeamentos do controle de sensibilidade (0–100), iguais aos do Fluxer.
test("sensibilidade → limiar do gate: logarítmico até 50, linear até 0,04", () => {
  close(sensitivityToGateThreshold(0), 0.0003);
  close(sensitivityToGateThreshold(25), 0.0003 * Math.sqrt(0.008 / 0.0003));
  close(sensitivityToGateThreshold(50), 0.008);
  close(sensitivityToGateThreshold(75), 0.024);
  close(sensitivityToGateThreshold(100), 0.04);
  close(sensitivityToGateThreshold(-10), 0.0003, 0);
  close(sensitivityToGateThreshold(500), 0.04, 0);
  close(sensitivityToGateThreshold(Number.NaN), 0.008, 1e-12);
  for (let v = 1; v <= 100; v++) assert.ok(sensitivityToGateThreshold(v) > sensitivityToGateThreshold(v - 1), "monotônico");
});

test("o medidor usa a inversa exata do mapeamento do gate", () => {
  for (const v of [0, 1, 10, 33, 50, 51, 80, 100]) close(gateThresholdToSensitivity(sensitivityToGateThreshold(v)), v, 1e-6);
  assert.equal(gateThresholdToSensitivity(0), 0);
  assert.equal(gateThresholdToSensitivity(0.0001), 0);
  assert.equal(gateThresholdToSensitivity(1), 100);
});

test("sensibilidade → limiar do anel: linear 0,002–0,006 até 50 e 0,006–0,035 acima", () => {
  close(sensitivityToSpeakingThreshold(0), 0.002);
  close(sensitivityToSpeakingThreshold(25), 0.004);
  close(sensitivityToSpeakingThreshold(50), 0.006);
  close(sensitivityToSpeakingThreshold(100), 0.035);
  assert.equal(DEFAULT_SENSITIVITY, 50);
  assert.equal(DEFAULT_VOICE_SETTINGS.sensitivity, DEFAULT_SENSITIVITY, "voice-settings.ts repete o 50 sem import");
  // automático = posição padrão do controle; manual = o valor escolhido
  close(speakingThresholdFor({ autoSensitivity: true, sensitivity: 90 }), 0.006);
  close(speakingThresholdFor({ autoSensitivity: false, sensitivity: 100 }), 0.035);
});

test("anel: AnalyserNode de 512 com suavização 0,2 lido a cada 50 ms", () => {
  assert.deepEqual({ ...SPEAKING_ANALYSER }, { fftSize: 512, smoothingTimeConstant: 0.2, pollMs: 50 });
  assert.equal(timeDomainRms([]), 0);
  close(timeDomainRms([0.5, -0.5, 0.5, -0.5]), 0.5);
});

test("anel: acende depois de 30 ms acima do limiar e só apaga depois de 220 ms abaixo", () => {
  assert.equal(SPEAKING_START_MS, 30);
  assert.equal(SPEAKING_STOP_MS, 220);
  let state = SPEAKING_IDLE;
  state = stepSpeaking(state, 0.01, 0.006, 20);
  assert.equal(state.speaking, false, "20 ms ainda não basta");
  state = stepSpeaking(state, 0.01, 0.006, 20);
  assert.equal(state.speaking, true, "40 ms seguidos acima acendem");
  // uma leitura abaixo no meio da frase não apaga, e zera a contagem de cima
  state = stepSpeaking(state, 0.001, 0.006, 50);
  assert.equal(state.speaking, true);
  assert.equal(state.aboveMs, 0);
  for (let elapsed = 50; elapsed < 200; elapsed += 50) state = stepSpeaking(state, 0.001, 0.006, 50);
  assert.equal(state.speaking, true, "200 ms abaixo ainda segura");
  state = stepSpeaking(state, 0.001, 0.006, 50);
  assert.equal(state.speaking, false, "250 ms abaixo apagam");
  // acima interrompido antes de 30 ms recomeça do zero
  state = stepSpeaking(SPEAKING_IDLE, 0.01, 0.006, 20);
  state = stepSpeaking(state, 0.001, 0.006, 50);
  state = stepSpeaking(state, 0.01, 0.006, 20);
  assert.equal(state.speaking, false);
});

test("reforço de quem fala baixo: alvo 0,09/rms entre 1 e 3, sobe devagar e desce rápido", () => {
  const speaking = (rms, state = PLAYBACK_BOOST_IDLE, threshold = 0.006) => stepPlaybackBoost(state, { speaking: true, rms, threshold, elapsedMs: 50 });
  // fala baixa (rms 0,01 → alvo 9 → teto 3): sobe 8% da distância por leitura
  let step = speaking(0.01);
  close(step.state.boost, 1 + (3 - 1) * 0.08);
  assert.equal(step.apply, step.state.boost, "mudança > 3% é aplicada");
  // fala alta (alvo 1) desce 35% da distância
  const loud = speaking(0.2, { boost: 2, applied: 2, silentMs: 0 });
  close(loud.state.boost, 2 + (1 - 2) * 0.35);
  // abaixo de 0,0025 ou do limiar do anel não conta como fala
  assert.equal(speaking(0.002).state.boost, 1);
  assert.equal(speaking(0.004, PLAYBACK_BOOST_IDLE, 0.006).state.boost, 1);
  assert.equal(stepPlaybackBoost(PLAYBACK_BOOST_IDLE, { speaking: false, rms: 0.01, threshold: 0.006, elapsedMs: 50 }).state.boost, 1);
  // nunca passa de 3
  let state = PLAYBACK_BOOST_IDLE;
  for (let index = 0; index < 400; index++) state = speaking(0.003, state, 0.002).state;
  assert.ok(state.boost <= PLAYBACK_BOOST.max && state.boost > 2.9);
  assert.equal(state.applied <= PLAYBACK_BOOST.max, true);
});

test("reforço: só aplica mudança relativa acima de 3% e solta depois de 3 s de silêncio", () => {
  // 1,02 → não aplica (2%), mas o alvo interno anda
  const small = stepPlaybackBoost({ boost: 1, applied: 1, silentMs: 0 }, { speaking: true, rms: 0.09 / 1.25, threshold: 0.006, elapsedMs: 50 });
  close(small.state.boost, 1.02);
  assert.equal(small.apply, null);
  assert.equal(small.state.applied, 1);
  // silêncio: segura por 3 s, depois decai 1% por leitura até encaixar em 1
  let state = { boost: 2, applied: 2, silentMs: 0 };
  for (let elapsed = 0; elapsed < 2950; elapsed += 50) state = stepPlaybackBoost(state, { speaking: false, rms: 0, threshold: 0.006, elapsedMs: 50 }).state;
  assert.equal(state.boost, 2, "antes de 3 s nada muda");
  state = stepPlaybackBoost(state, { speaking: false, rms: 0, threshold: 0.006, elapsedMs: 50 }).state;
  close(state.boost, 1 + (2 - 1) * 0.99);
  let applied = null;
  for (let index = 0; index < 1000 && state.boost !== 1; index++) {
    const step = stepPlaybackBoost(state, { speaking: false, rms: 0, threshold: 0.006, elapsedMs: 50 });
    state = step.state;
    if (step.apply !== null) applied = step.apply;
  }
  assert.equal(state.boost, 1, "encaixa em 1 quando a diferença fica ≤ 0,01");
  assert.equal(applied, 1, "o 1 final sempre é aplicado");
  assert.equal(state.applied, 1);
});

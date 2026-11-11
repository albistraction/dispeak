import assert from "node:assert/strict";
import test from "node:test";
import {
  CATALOG_PROGRESS_SAVE_MS,
  catalogProgressBody,
  catalogProgressFinished,
  catalogResumeLabel,
  catalogResumePlan,
  formatResumePosition,
  shouldSaveCatalogProgress,
} from "../frontend/app/room-client/catalog-progress.ts";

const series = [
  { seasonNumber: 1, episodeNumber: 1, durationMinutes: 45, url: "s1e1" },
  { seasonNumber: 1, episodeNumber: 2, durationMinutes: 45, url: "s1e2" },
  { seasonNumber: 2, episodeNumber: 1, durationMinutes: 45, url: "s2e1" },
];
const movie = [{ seasonNumber: null, episodeNumber: null, durationMinutes: 120, url: "movie" }];

test("sem progresso salvo, o título começa do primeiro item, do zero", () => {
  assert.deepEqual(catalogResumePlan(series, null), { playback: series[0], positionSeconds: 0, resumed: false, reason: "start" });
  assert.equal(catalogResumePlan([], null), null);
});

test("série parada no meio retoma o mesmo episódio no minuto salvo", () => {
  const plan = catalogResumePlan(series, { titleId: "x", seasonNumber: 1, episodeNumber: 2, positionSeconds: 1421.6, durationSeconds: 2700 });
  assert.equal(plan.playback, series[1]);
  assert.equal(plan.positionSeconds, 1421);
  assert.equal(plan.resumed, true);
  assert.equal(plan.reason, "resume");
});

test("episódio quase no fim (>95%) avança para o próximo, inclusive trocando de temporada", () => {
  const plan = catalogResumePlan(series, { titleId: "x", seasonNumber: 1, episodeNumber: 2, positionSeconds: 2600, durationSeconds: 2700 });
  assert.equal(plan.playback, series[2]);
  assert.equal(plan.positionSeconds, 0);
  assert.equal(plan.reason, "next-episode");
});

test("último episódio terminado recomeça a série do primeiro", () => {
  const plan = catalogResumePlan(series, { titleId: "x", seasonNumber: 2, episodeNumber: 1, positionSeconds: 2699, durationSeconds: 2700 });
  assert.equal(plan.playback, series[0]);
  assert.equal(plan.reason, "restart");
});

test("filme perto do fim recomeça; no meio, retoma", () => {
  assert.deepEqual(catalogResumePlan(movie, { titleId: "m", positionSeconds: 7000, durationSeconds: 7200 }), { playback: movie[0], positionSeconds: 0, resumed: false, reason: "restart" });
  assert.deepEqual(catalogResumePlan(movie, { titleId: "m", positionSeconds: 3600, durationSeconds: 7200 }), { playback: movie[0], positionSeconds: 3600, resumed: true, reason: "resume" });
});

test("sem duração medida usa a do catálogo; sem nenhuma, nunca dá como terminado", () => {
  assert.equal(catalogResumePlan(series, { titleId: "x", seasonNumber: 1, episodeNumber: 1, positionSeconds: 2650 }).reason, "next-episode");
  assert.equal(catalogProgressFinished(99_999, null), false);
  assert.equal(catalogProgressFinished(100, 0), false);
});

test("menos de 30 s do começo não vale continuar, mas mantém o episódio certo", () => {
  const plan = catalogResumePlan(series, { titleId: "x", seasonNumber: 2, episodeNumber: 1, positionSeconds: 12, durationSeconds: 2700 });
  assert.equal(plan.playback, series[2]);
  assert.equal(plan.positionSeconds, 0);
  assert.equal(plan.resumed, false);
});

test("episódio que sumiu do catálogo cai no primeiro item", () => {
  assert.equal(catalogResumePlan(series, { titleId: "x", seasonNumber: 9, episodeNumber: 9, positionSeconds: 600, durationSeconds: 2700 }).playback, series[0]);
});

test("dica mostra temporada, episódio e tempo; filme só o tempo", () => {
  assert.equal(catalogResumeLabel(series[2], 1421, true), "T2:E1 · 23:41");
  assert.equal(catalogResumeLabel(movie[0], 3725, false), "1:02:05");
  assert.equal(formatResumePosition(Number.NaN), "0:00");
});

test("gravação: tique a cada 15 s, pausa/troca/fim gravam na hora, nunca com o player em 0", () => {
  assert.equal(shouldSaveCatalogProgress({ lastSavedAt: 0, now: CATALOG_PROGRESS_SAVE_MS - 1, reason: "tick", positionSeconds: 100 }), false);
  assert.equal(shouldSaveCatalogProgress({ lastSavedAt: 0, now: CATALOG_PROGRESS_SAVE_MS, reason: "tick", positionSeconds: 100 }), true);
  assert.equal(shouldSaveCatalogProgress({ lastSavedAt: 1_000, now: 1_001, reason: "pause", positionSeconds: 100 }), true);
  assert.equal(shouldSaveCatalogProgress({ lastSavedAt: 1_000, now: 1_001, reason: "switch", positionSeconds: 100 }), true);
  assert.equal(shouldSaveCatalogProgress({ lastSavedAt: 0, now: 99_999, reason: "leave", positionSeconds: 0.4 }), false);
});

test("corpo do PUT leva episódio (nulo no filme), posição e duração arredondadas", () => {
  assert.deepEqual(catalogProgressBody(series[1], 1421.37, 2700.04), { seasonNumber: 1, episodeNumber: 2, positionSeconds: 1421.4, durationSeconds: 2700 });
  assert.deepEqual(catalogProgressBody(movie[0], 10, Number.POSITIVE_INFINITY), { seasonNumber: null, episodeNumber: null, positionSeconds: 10, durationSeconds: null });
});

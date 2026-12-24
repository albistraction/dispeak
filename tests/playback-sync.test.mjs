import assert from "node:assert/strict";
import test from "node:test";
import {
  SYNC_HARD_DRIFT_SECONDS,
  SYNC_MAX_RATE_ADJUST,
  SYNC_SOFT_DRIFT_SECONDS,
  catalogDurationSeconds,
  needsSecureSource,
  shouldResolveAfterError,
  correctionFor,
  expectedPosition,
  extractYouTubeVideoId,
  formatPosition,
  normalizeMediaUrl,
  normalizeCatalogPlaybacks,
  sameCatalogPlayback,
  shouldReloadSyncMedia,
} from "../frontend/app/playback-sync.ts";

test("fila do catálogo mantém só um item por temporada e episódio", () => {
  const normalized = normalizeCatalogPlaybacks([
    { seasonNumber: 2, episodeNumber: 1, url: "https://cdn.example/t2e1.mp4" },
    { seasonNumber: 1, episodeNumber: 2, url: "https://cdn.example/t1e2.mp4" },
    { seasonNumber: 1, episodeNumber: 1, url: "https://cdn.example/t1e1-a.mp4" },
    { seasonNumber: 1, episodeNumber: 1, url: "https://cdn.example/t1e1-b.mp4" },
  ]);

  assert.deepEqual(normalized.map((item) => [item.seasonNumber, item.episodeNumber]), [[1, 1], [1, 2], [2, 1]]);
  assert.equal(sameCatalogPlayback(normalized[0], { seasonNumber: 1, episodeNumber: 1, url: "https://outra.example/fonte.mp4" }), true);
});

test("filmes sem número só são unificados quando a URL é igual", () => {
  const normalized = normalizeCatalogPlaybacks([
    { url: "https://cdn.example/a.mp4" },
    { url: "https://cdn.example/a.mp4" },
    { url: "https://cdn.example/b.mp4" },
  ]);
  assert.equal(normalized.length, 2);
});

test("duração do catálogo aceita minutos atuais e segundos do acervo legado", () => {
  assert.equal(catalogDurationSeconds(24), 1440);
  assert.equal(catalogDurationSeconds(1420), 1420);
  for (const unknown of [0, null, undefined, NaN, Infinity, -1]) assert.equal(catalogDurationSeconds(unknown), 0);
});

test("não recarrega a mesma sessão quando um novo canal de controle abre", () => {
  assert.equal(shouldReloadSyncMedia("sessao-1", "https://cdn.example/filme.mp4", "sessao-1", "https://cdn.example/filme.mp4"), false);
  assert.equal(shouldReloadSyncMedia("sessao-1", "https://cdn.example/filme.mp4", "sessao-2", "https://cdn.example/filme.mp4"), true);
  assert.equal(shouldReloadSyncMedia("sessao-1", "https://cdn.example/filme.mp4", "sessao-1", "https://cdn.example/outro.mp4"), true);
});

test("pausado, a posição esperada não anda com o tempo", () => {
  assert.equal(expectedPosition(120, true, 0), 120);
  assert.equal(expectedPosition(120, true, 5), 120);
  assert.equal(expectedPosition(120, true, 3600), 120);
});

test("tocando, a posição esperada avança com o tempo decorrido", () => {
  assert.equal(expectedPosition(120, false, 0), 120);
  assert.equal(expectedPosition(120, false, 2), 122);
  assert.equal(expectedPosition(120, false, 0.5), 120.5);
});

test("posição esperada ignora entradas impossíveis", () => {
  for (const ruim of [NaN, Infinity, -10, undefined, null]) {
    assert.equal(expectedPosition(ruim, false, 0), 0, `posição inválida: ${ruim}`);
  }
  for (const ruim of [NaN, Infinity, -10, undefined, null]) {
    assert.equal(expectedPosition(100, false, ruim), 100, `decorrido inválido: ${ruim}`);
  }
});

test("não corrige nada dentro da zona morta", () => {
  assert.equal(correctionFor(100, 100).action, "none");
  assert.equal(correctionFor(100, 100 - SYNC_SOFT_DRIFT_SECONDS).action, "none");
  assert.equal(correctionFor(100, 100 + SYNC_SOFT_DRIFT_SECONDS).action, "none");
  assert.equal(correctionFor(100, 100).playbackRate, 1);
});

test("pula quando a diferença é grande demais para alcançar acelerando", () => {
  const atrasado = correctionFor(200, 100);
  assert.equal(atrasado.action, "seek");
  assert.equal(atrasado.to, 200);
  assert.equal(atrasado.playbackRate, 1);

  const adiantado = correctionFor(100, 200);
  assert.equal(adiantado.action, "seek");
  assert.equal(adiantado.to, 100);
});

test("acelera quando está atrás e desacelera quando está à frente", () => {
  const atrasado = correctionFor(101, 100);
  assert.equal(atrasado.action, "rate");
  assert.ok(atrasado.playbackRate > 1, "quem está atrás precisa acelerar");

  const adiantado = correctionFor(100, 101);
  assert.equal(adiantado.action, "rate");
  assert.ok(adiantado.playbackRate < 1, "quem está à frente precisa desacelerar");
});

test("a correção de velocidade nunca passa do teto audível", () => {
  for (let drift = -SYNC_HARD_DRIFT_SECONDS; drift <= SYNC_HARD_DRIFT_SECONDS; drift += 0.05) {
    const { playbackRate } = correctionFor(100 + drift, 100);
    assert.ok(playbackRate >= 1 - SYNC_MAX_RATE_ADJUST - 1e-9, `taxa ${playbackRate} abaixo do piso`);
    assert.ok(playbackRate <= 1 + SYNC_MAX_RATE_ADJUST + 1e-9, `taxa ${playbackRate} acima do teto`);
  }
});

test("nunca manda pular para antes do início do vídeo", () => {
  const correction = correctionFor(-50, 100);
  assert.equal(correction.action, "seek");
  assert.ok(correction.to >= 0, "posição negativa quebraria o elemento de vídeo");
});

test("a fronteira entre acelerar e pular é exatamente o limiar duro", () => {
  assert.equal(correctionFor(100 + SYNC_HARD_DRIFT_SECONDS, 100).action, "rate");
  assert.equal(correctionFor(100 + SYNC_HARD_DRIFT_SECONDS + 0.001, 100).action, "seek");
});

test("correção lida com entradas impossíveis sem quebrar", () => {
  for (const ruim of [NaN, Infinity, undefined, null]) {
    const correction = correctionFor(ruim, 100);
    assert.ok(["seek", "rate", "none"].includes(correction.action));
    assert.ok(Number.isFinite(correction.playbackRate) && correction.playbackRate > 0);
  }
});

test("sempre devolve uma taxa de reprodução utilizável", () => {
  for (let expected = 0; expected < 300; expected += 7) {
    for (let actual = 0; actual < 300; actual += 11) {
      const { playbackRate, action } = correctionFor(expected, actual);
      assert.ok(playbackRate > 0.5 && playbackRate < 1.5, `taxa absurda: ${playbackRate}`);
      if (action === "seek") assert.ok(playbackRate === 1, "ao pular, a taxa volta ao normal");
    }
  }
});

test("aceita somente endereços http e https para o player", () => {
  assert.equal(normalizeMediaUrl("https://cdn.example/video.mp4"), "https://cdn.example/video.mp4");
  assert.equal(normalizeMediaUrl("cdn.example/video.webm"), "https://cdn.example/video.webm");
  assert.equal(normalizeMediaUrl("javascript:alert(1)"), null);
  assert.equal(normalizeMediaUrl("data:video/mp4;base64,AAAA"), null);
  assert.equal(normalizeMediaUrl(""), null);
  assert.equal(normalizeMediaUrl(`https://example.com/${"a".repeat(2049)}`), null);
});

test("formata a posição para leitura humana", () => {
  assert.equal(formatPosition(0), "0:00");
  assert.equal(formatPosition(9), "0:09");
  assert.equal(formatPosition(75), "1:15");
  assert.equal(formatPosition(600), "10:00");
  assert.equal(formatPosition(3600), "1:00:00");
  assert.equal(formatPosition(3661), "1:01:01");
  assert.equal(formatPosition(7325), "2:02:05");
});

test("reconhece os formatos de link do YouTube e extrai só o id do vídeo", () => {
  assert.equal(extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(extractYouTubeVideoId("https://youtube.com/watch?v=dQw4w9WgXcQ&t=30s"), "dQw4w9WgXcQ");
  assert.equal(extractYouTubeVideoId("youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=10"), "dQw4w9WgXcQ");
  assert.equal(extractYouTubeVideoId("https://www.youtube.com/embed/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(extractYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(extractYouTubeVideoId("https://m.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(extractYouTubeVideoId("https://cdn.example/video.mp4"), null);
  assert.equal(extractYouTubeVideoId("https://www.youtube.com/watch?v=curto"), null);
  assert.equal(extractYouTubeVideoId(""), null);
  assert.equal(extractYouTubeVideoId("not a url at all"), null);
});

test("formata posições impossíveis como zero em vez de NaN na tela", () => {
  for (const ruim of [NaN, Infinity, -5, undefined, null]) {
    assert.equal(formatPosition(ruim), "0:00", `entrada: ${ruim}`);
  }
});

test("vídeo http:// em página https:// passa pela busca do endereço seguro", () => {
  assert.equal(needsSecureSource("http://origem.example/filme.mp4", "https:"), true);
  assert.equal(needsSecureSource("https://origem.example/filme.mp4", "https:"), false);
  assert.equal(needsSecureSource("http://origem.example/filme.mp4", "http:"), false, "em desenvolvimento a página é http e o vídeo toca direto");
});

test("erro do player busca o endereço seguro uma vez e não entra em laço", () => {
  assert.equal(shouldResolveAfterError(Number.NEGATIVE_INFINITY, 1_000), true, "https que redireciona para http só falha ao carregar");
  assert.equal(shouldResolveAfterError(1_000, 5_000), false, "o endereço recém-descoberto também falhou");
  assert.equal(shouldResolveAfterError(1_000, 3_600_000), true, "endereço temporário vencido no meio do filme");
});

test("a sala compartilha o link original, nunca o endereço temporário", async () => {
  const { readFile } = await import("node:fs/promises");
  const room = await readFile(new URL("../frontend/app/room-client.tsx", import.meta.url), "utf8");
  const load = room.slice(room.indexOf("async function loadSecureSyncSource("), room.indexOf("function failSyncSource("));
  assert.match(load, /if \(syncMediaRef\.current !== media \|\| !player\) return;/);
  assert.match(load, /player\.src = resolved\.url;/);
  assert.doesNotMatch(load, /broadcastWire|setSyncUrl|syncSessionRef\.current = /);
});

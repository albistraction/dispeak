import test from "node:test";
import assert from "node:assert/strict";
import * as mediaUrl from "../frontend/app/media-url.ts";

test("usa diretamente o domínio público configurado", async () => {
  const url = "https://media.example.com/concord/user/image.png";
  assert.equal(mediaUrl.displayedMediaUrl(url, "https://media.example.com", "https://api.example.com"), url);
});

test("recupera URLs antigas que apontavam para a API privada do R2", async () => {
  const old = "https://account.r2.cloudflarestorage.com/concord/user/2026/09/image.png";
  assert.equal(
    mediaUrl.displayedMediaUrl(old, "https://pub-example.r2.dev", "https://api.example.com"),
    "https://pub-example.r2.dev/concord/user/2026/09/image.png",
  );
});

test("mantém o proxy autenticado para imagens externas", async () => {
  assert.equal(
    mediaUrl.displayedMediaUrl("https://images.example.org/a b.gif", "https://media.example.com", "https://api.example.com/"),
    "https://api.example.com/api/media/proxy?url=https%3A%2F%2Fimages.example.org%2Fa%20b.gif",
  );
});

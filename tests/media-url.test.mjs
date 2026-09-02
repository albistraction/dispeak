import test from "node:test";
import assert from "node:assert/strict";
import { transform } from "esbuild";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

async function loadModule() {
  const source = await readFile(resolve("app/media-url.ts"), "utf8");
  const compiled = await transform(source, { loader: "ts", format: "esm" });
  return import(`data:text/javascript;base64,${Buffer.from(compiled.code).toString("base64")}`);
}

test("usa diretamente o domínio público configurado", async () => {
  const module = await loadModule();
  const url = "https://media.example.com/concord/user/image.png";
  assert.equal(module.displayedMediaUrl(url, "https://media.example.com", "https://api.example.com"), url);
});

test("recupera URLs antigas que apontavam para a API privada do R2", async () => {
  const module = await loadModule();
  const old = "https://account.r2.cloudflarestorage.com/concord/user/2026/09/image.png";
  assert.equal(
    module.displayedMediaUrl(old, "https://pub-example.r2.dev", "https://api.example.com"),
    "https://pub-example.r2.dev/concord/user/2026/09/image.png",
  );
});

test("mantém o proxy autenticado para imagens externas", async () => {
  const module = await loadModule();
  assert.equal(
    module.displayedMediaUrl("https://images.example.org/a b.gif", "https://media.example.com", "https://api.example.com/"),
    "https://api.example.com/api/media/proxy?url=https%3A%2F%2Fimages.example.org%2Fa%20b.gif",
  );
});

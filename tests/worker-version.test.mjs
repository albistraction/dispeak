import assert from "node:assert/strict";
import test from "node:test";
import { LEGACY_VERSION_PATH, VERSION_PATH, versionResponse } from "../frontend/worker/version.ts";

test("versão do frontend no ar: devolve o commit do deploy da Railway, sem cache", async () => {
  const response = versionResponse({ RAILWAY_GIT_COMMIT_SHA: "37b73fe0a1b2c3d4e5f60718293a4b5c6d7e8f90" });
  assert.equal(VERSION_PATH, "/__dispeak/version");
  assert.equal(LEGACY_VERSION_PATH, "/__concord/version", "o pipeline do desktop ainda lê o caminho antigo");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { commit: "37b73fe0a1b2c3d4e5f60718293a4b5c6d7e8f90" });
});

test("versão do frontend no ar: fora da Railway ou valor estranho vira unknown", async () => {
  assert.deepEqual(await versionResponse({}).json(), { commit: "unknown" });
  assert.deepEqual(await versionResponse({ RAILWAY_GIT_COMMIT_SHA: "<script>" }).json(), { commit: "unknown" });
});

// Rota de verdade no worker buildado (npm test builda antes): o Concord Desktop lê daqui a URL do backend (ADR 0002).
test("GET /__dispeak/config devolve a API_URL de runtime em JSON, sem cache, lida a cada requisição", async () => {
  const fetchConfig = async (apiUrl, path = "/__dispeak/config") => {
    const saved = process.env.API_URL;
    process.env.API_URL = apiUrl;
    try {
      const workerUrl = new URL("../frontend/dist/server/index.js", import.meta.url);
      workerUrl.searchParams.set("test", `config-${process.pid}`);
      const { default: worker } = await import(workerUrl.href);
      return await worker.fetch(new Request(`http://localhost${path}`), { ASSETS: { fetch: async () => new Response("", { status: 404 }) } }, { waitUntil() {}, passThroughOnException() {} });
    } finally {
      if (saved === undefined) delete process.env.API_URL; else process.env.API_URL = saved;
    }
  };
  const production = await fetchConfig("https://api.exemplo.dev/");
  assert.equal(production.status, 200);
  assert.equal(production.headers.get("Cache-Control"), "no-store");
  assert.match(production.headers.get("Content-Type") ?? "", /^application\/json/);
  assert.equal((await production.json()).apiUrl, "https://api.exemplo.dev");
  assert.equal((await (await fetchConfig("https://homologacao.exemplo.dev")).json()).apiUrl, "https://homologacao.exemplo.dev");
  // App desktop antigo (marca Concord) ainda instalado: o caminho antigo continua respondendo igual.
  assert.equal((await (await fetchConfig("https://api.exemplo.dev", "/__concord/config")).json()).apiUrl, "https://api.exemplo.dev");
  assert.equal((await fetchConfig("https://api.exemplo.dev", "/__concord/version")).status, 200);
});

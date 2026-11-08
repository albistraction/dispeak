import assert from "node:assert/strict";
import test from "node:test";
import { VERSION_PATH, versionResponse } from "../frontend/worker/version.ts";

test("versão do frontend no ar: devolve o commit do deploy da Railway, sem cache", async () => {
  const response = versionResponse({ RAILWAY_GIT_COMMIT_SHA: "37b73fe0a1b2c3d4e5f60718293a4b5c6d7e8f90" });
  assert.equal(VERSION_PATH, "/__concord/version");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { commit: "37b73fe0a1b2c3d4e5f60718293a4b5c6d7e8f90" });
});

test("versão do frontend no ar: fora da Railway ou valor estranho vira unknown", async () => {
  assert.deepEqual(await versionResponse({}).json(), { commit: "unknown" });
  assert.deepEqual(await versionResponse({ RAILWAY_GIT_COMMIT_SHA: "<script>" }).json(), { commit: "unknown" });
});

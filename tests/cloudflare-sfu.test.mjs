import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("SFU fica atrás do backend e nunca inclui segredo no cliente", async () => {
  const source = await readFile(new URL("../app/cloudflare-sfu.ts", import.meta.url), "utf8");
  assert.match(source, /\/api\/calls\/\$\{this\.roomId\}\/sfu\/sessions/);
  assert.doesNotMatch(source, /CLOUDFLARE_SFU_APP_SECRET|Authorization\s*:/);
  assert.match(source, /sessionId.*trackName/s);
});

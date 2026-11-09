import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { LEGACY_STORAGE_MIGRATION_SCRIPT } from "../frontend/app/legacy-storage.ts";

// Storage em memória com a mesma API que o script usa (length/key/getItem/setItem/removeItem).
function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    snapshot: () => Object.fromEntries(map),
  };
}
// Executa exatamente o texto que o layout injeta no <head>.
const runMigration = (localStorage) => new Function("window", LEGACY_STORAGE_MIGRATION_SCRIPT)({ localStorage });

test("preferências concord-* viram dispeak-* e as antigas somem", () => {
  const storage = memoryStorage({ "concord-theme": "dark", "concord-member-volumes": '{"u1":0.5}', "concord-voice-settings": '{"version":3}', "outra-chave": "fica" });
  runMigration(storage);
  assert.deepEqual(storage.snapshot(), { "outra-chave": "fica", "dispeak-theme": "dark", "dispeak-member-volumes": '{"u1":0.5}', "dispeak-voice-settings": '{"version":3}' });
});

test("valor dispeak-* já salvo vence o antigo, e rodar de novo não muda nada", () => {
  const storage = memoryStorage({ "concord-theme": "dark", "dispeak-theme": "light" });
  runMigration(storage);
  assert.deepEqual(storage.snapshot(), { "dispeak-theme": "light" });
  runMigration(storage);
  assert.deepEqual(storage.snapshot(), { "dispeak-theme": "light" });
});

test("armazenamento bloqueado não quebra a página", () => {
  const blocked = { get length() { throw new Error("SecurityError"); } };
  assert.doesNotThrow(() => runMigration(blocked));
  assert.doesNotThrow(() => new Function("window", LEGACY_STORAGE_MIGRATION_SCRIPT)({ get localStorage() { throw new Error("SecurityError"); } }));
});

test("o layout roda a migração no <head>, antes do JS do cliente, e nenhuma chave nova usa a marca antiga", async () => {
  const layout = await readFile(new URL("../frontend/app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /<head>[\s\S]*<script dangerouslySetInnerHTML=\{\{ __html: LEGACY_STORAGE_MIGRATION_SCRIPT \}\} \/>[\s\S]*<\/head>/);
  for (const path of ["frontend/app/workspace-client/local-preferences.ts", "frontend/app/workspace-client.tsx", "frontend/app/room-client.tsx", "frontend/app/audio-output.ts", "frontend/app/room-client/call-grid.tsx", "frontend/app/room-client/soundboard.ts", "frontend/app/room-client/stream-stats.ts"]) {
    const source = await readFile(new URL(`../${path}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /localStorage\.(get|set|remove)Item\("concord-|= "concord-/, `${path} ainda usa chave concord-*`);
  }
});

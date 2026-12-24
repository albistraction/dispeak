import assert from "node:assert/strict";
import test from "node:test";
import { initials } from "../frontend/app/ui/initials.ts";

test("iniciais: duas palavras, uma palavra, acento, emoji e nome vazio", () => {
  assert.equal(initials("Cinema de sexta"), "CD");
  assert.equal(initials("Marina  Alves"), "MA");
  assert.equal(initials("rafael"), "RA");
  assert.equal(initials("érica"), "ÉR");
  assert.equal(initials("🎬 Filmes"), "🎬F");
  assert.equal(initials("  "), "?");
});

import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { runChecks } from "../tools/check-governance.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

test("governança: links, catálogo de módulos, frontmatter e regras automáticas de docs/architecture/rules.md", () => {
  const failures = runChecks(root);
  assert.deepEqual(failures.map(({ check, message }) => `[${check}] ${message}`), []);
});

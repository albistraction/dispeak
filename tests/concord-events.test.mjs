import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CONCORD_EVENTS_LIMIT, concordEventFrom, concordEvents, installConcordEventCapture, recordConcordEvent } from "../frontend/app/room-client/concord-events.ts";

const root = new URL("../", import.meta.url);

test("evento do diagnóstico: só avisos Concord:, com erro legível e ids encurtados", () => {
  const at = new Date(Date.UTC(2026, 10, 10, 18, 0, 5));
  const event = concordEventFrom("warn", ["Concord: a publicação da tela no SFU falhou", "3f2a9b1c-1111-2222-3333-444455556666", new Error("tempo esgotado")], at);
  assert.deepEqual(event, { at: "18:00:05", level: "warn", text: "a publicação da tela no SFU falhou 3f2a… Error: tempo esgotado" });
  assert.equal(concordEventFrom("warn", ["outra biblioteca reclamando"]), null);
  assert.equal(concordEventFrom("warn", [{ não: "texto" }]), null);
  assert.match(concordEventFrom("debug", ["Concord: x", "a".repeat(400)]).text, /…$/);
  assert.match(concordEventFrom("warn", ["Concord: sessão", "abcdef0123456789abcdef0123456789"]).text, /sessão abcd…$/);
});

test("evento do diagnóstico: guarda os últimos e o console continua recebendo tudo", () => {
  const seen = [];
  const fake = { warn: (...args) => seen.push(["warn", ...args]), debug: (...args) => seen.push(["debug", ...args]) };
  installConcordEventCapture(fake);
  fake.warn("Concord: pedindo a tela por P2P (sem o SFU)", "s1");
  fake.warn("aviso de terceiro");
  assert.equal(seen.length, 2, "o console original recebe as duas");
  const last = concordEvents().at(-1);
  assert.equal(last.text, "pedindo a tela por P2P (sem o SFU) s1");
  for (let i = 0; i < CONCORD_EVENTS_LIMIT + 5; i++) recordConcordEvent({ at: "00:00:00", level: "warn", text: String(i) });
  assert.equal(concordEvents().length, CONCORD_EVENTS_LIMIT);
  assert.equal(concordEvents().at(-1).text, String(CONCORD_EVENTS_LIMIT + 4));
});

test("o Copiar diagnóstico leva os eventos e diz quando o cliente desistiu do SFU", async () => {
  const { buildDiagnosticsReport } = await import("../frontend/app/room-client/diagnostics-report.ts");
  const report = buildDiagnosticsReport({ generatedAt: "t", userAgent: "UA", callStatus: "", signaling: "", voiceSuppression: "", local: { screen: null, camera: null }, peers: [], sfu: null, sfuUnavailable: true, events: [{ at: "18:00:00", level: "warn", text: "pedindo a tela por P2P (sem o SFU)" }] });
  assert.equal(report.sfuUnavailable, true);
  assert.equal(report.events.length, 1);
  assert.ok(report.findings.some((item) => item.includes("desistiu do SFU")));
  const room = await readFile(new URL("frontend/app/room-client.tsx", root), "utf8");
  assert.match(room, /useEffect\(\(\) => \{ installConcordEventCapture\(\); \}, \[\]\);/);
  assert.match(room, /events: concordEvents\(\),/);
  assert.match(room, /console\.warn\("Concord: pedindo a tela por P2P \(sem o SFU\)"/);
});

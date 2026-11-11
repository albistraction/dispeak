// SessionStart: injeta no contexto a foto atual do repositório.
//
// Por que existe: números escritos à mão no Markdown envelhecem (tamanho dos
// arquivos gigantes, branch, o que está pendente) e o agente gasta chamadas de
// ferramenta para redescobri-los. Aqui tudo é calculado na hora, só com git e
// leitura de arquivo — sem build, porque roda em toda sessão.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function git(...args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"] }).trimEnd();
  } catch {
    return "";
  }
}

function lineCount(relative) {
  try {
    return fs.readFileSync(path.join(root, relative), "utf8").split("\n").length;
  } catch {
    return null;
  }
}

const lines = ["## Foto do repositório (calculada no início desta sessão)"];
lines.push(`- Branch \`${git("rev-parse", "--abbrev-ref", "HEAD")}\` · último commit: ${git("log", "-1", "--format=%h %s (%cr)")}`);

const counts = git("rev-list", "--left-right", "--count", "@{u}...HEAD");
if (counts) {
  const [behind, ahead] = counts.split(/\s+/);
  lines.push(`- Remoto: ${ahead} commit(s) à frente, ${behind} atrás`);
}

const changed = git("status", "--porcelain").split("\n").filter((l) => l.trim());
if (changed.length) {
  const shown = changed.slice(0, 8).map((l) => `\`${l.slice(3)}\``).join(", ");
  lines.push(`- Árvore de trabalho: ${changed.length} arquivo(s) alterado(s) — ${shown}${changed.length > 8 ? ", …" : ""}`);
} else {
  lines.push("- Árvore de trabalho limpa");
}

const giants = ["frontend/app/room-client.tsx", "frontend/app/workspace-client.tsx"]
  .map((f) => [f, lineCount(f)])
  .filter(([, n]) => n !== null)
  .map(([f, n]) => `\`${f}\` ${n} linhas`);
if (giants.length) lines.push(`- Arquivos que não se leem inteiros: ${giants.join(", ")}`);

const todo = path.join(root, "TODO.md");
if (fs.existsSync(todo)) {
  const open = fs.readFileSync(todo, "utf8").split("\n").filter((l) => /^\s*- \[ \]/.test(l)).length;
  if (open) lines.push(`- \`TODO.md\`: ${open} item(ns) em aberto`);
}

process.stdout.write(lines.join("\n") + "\n");

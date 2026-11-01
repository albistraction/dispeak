#!/usr/bin/env node
// Mede quanto contexto/custo o Claude Code gasta em tarefas equivalentes antes e
// depois de uma mudança de governança. Cada tarefa roda em sessão headless
// (`claude -p --output-format json`) SOMENTE LEITURA (Read/Glob/Grep), numa cópia
// isolada do repositório — nada é editado no checkout real.
//
// Uso: node tools/measure-context.mjs [--before <ref>] [--runs N] [--out arquivo.json]
//   --before  ref git do estado "antes" (padrão: finecall/pre-ai-governance-v1)
//   "depois"  = a árvore de trabalho atual (inclui mudanças não commitadas)
//   --tasks   ids separados por vírgula (ui-bug, endpoint, reconnect); padrão: todas
//   --runs    repetições por tarefa e por estado (padrão 1; o resultado de uma
//             sessão de LLM varia, então N=1 é só um indicativo)
// Custa dinheiro: são 2 × tarefas × runs sessões completas do modelo.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const beforeRef = opt("--before", "finecall/pre-ai-governance-v1");
const runs = Number(opt("--runs", "1"));
const repo = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const outFile = opt("--out", path.join(os.tmpdir(), `concord-context-${Date.now()}.json`));

// Tarefas típicas, todas de investigação: pedem o plano, não a edição.
const TASKS = [
  { id: "ui-bug", prompt: "No tema claro, o botão de silenciar o microfone no painel do usuário (rodapé da lista de canais) está com contraste ruim. Encontre o componente e diga exatamente qual arquivo e linha alterar e qual token/regra do projeto usar. NÃO edite nada; responda com o plano." },
  { id: "endpoint", prompt: "Quero permitir fixar (pin) uma mensagem num canal de texto. Liste todos os arquivos, tabelas, contratos, testes e documentos que precisam mudar, na ordem, seguindo as regras do projeto. NÃO edite nada; responda com o plano." },
  { id: "reconnect", prompt: "Usuários relatam que, depois que o backend reinicia num deploy, a chamada de voz às vezes não volta sozinha. Onde fica a lógica de reconexão (cliente e servidor) e quais são os pontos suspeitos? NÃO edite nada; responda com o diagnóstico." },
];

const base = fs.mkdtempSync(path.join(os.tmpdir(), "concord-measure-"));
const beforeDir = path.join(base, "before");
const afterDir = path.join(base, "after");
fs.mkdirSync(beforeDir); fs.mkdirSync(afterDir);
const archive = path.join(base, "before.tar");
execFileSync("git", ["archive", "--format=tar", "-o", archive, beforeRef], { cwd: repo });
// Caminhos relativos: o GNU tar do Git for Windows lê "C:/…" como host remoto.
execFileSync("tar", ["-xf", "before.tar", "-C", "before"], { cwd: base });
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: repo, encoding: "utf8" }).split("\0").filter(Boolean).filter((f) => !f.startsWith(".claude/worktrees/") && fs.existsSync(path.join(repo, f)));
for (const f of files) { const to = path.join(afterDir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(repo, f), to); }

// --tasks ui-bug,reconnect: repete só essas (ex.: uma sessão interrompida por limite de uso).
const onlyTasks = opt("--tasks", "").split(",").filter(Boolean);
const selected = onlyTasks.length ? TASKS.filter((t) => onlyTasks.includes(t.id)) : TASKS;
const results = [];
for (const task of selected) for (const [state, dir] of [["before", beforeDir], ["after", afterDir]]) for (let r = 1; r <= runs; r++) {
  process.stderr.write(`→ ${task.id} / ${state} / ${r}\n`);
  const run = spawnSync("claude", ["-p", task.prompt, "--output-format", "json", "--allowedTools", "Read", "Glob", "Grep", "--disallowedTools", "Bash", "PowerShell", "Edit", "Write", "WebFetch", "WebSearch", "Agent", "--max-turns", "40"], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  let data = null;
  try { data = JSON.parse(run.stdout); } catch { /* saída não-JSON: registra o erro abaixo */ }
  const usage = data?.usage ?? {};
  results.push({
    task: task.id, state, run: r,
    ok: Boolean(data) && !data.is_error,
    turns: data?.num_turns ?? null,
    inputTokens: usage.input_tokens ?? null,
    cacheCreationTokens: usage.cache_creation_input_tokens ?? null,
    cacheReadTokens: usage.cache_read_input_tokens ?? null,
    outputTokens: usage.output_tokens ?? null,
    costUsd: data?.total_cost_usd ?? null,
    durationMs: data?.duration_ms ?? null,
    answer: data?.result ?? (run.stderr || run.error?.message || "").slice(0, 2000),
  });
}

fs.writeFileSync(outFile, JSON.stringify({ beforeRef, runs, measuredAt: new Date().toISOString(), results }, null, 2));
const sum = (rows, k) => rows.reduce((a, x) => a + (x[k] ?? 0), 0);
console.log("tarefa      estado  turnos  tokens de entrada (novos+cache)  saída   custo US$");
for (const row of results) {
  const input = (row.inputTokens ?? 0) + (row.cacheCreationTokens ?? 0) + (row.cacheReadTokens ?? 0);
  console.log(`${row.task.padEnd(11)} ${row.state.padEnd(7)} ${String(row.turns ?? "-").padStart(6)}  ${String(input).padStart(31)}  ${String(row.outputTokens ?? "-").padStart(6)}  ${row.costUsd?.toFixed(4) ?? "erro"}`);
}
for (const state of ["before", "after"]) { const rows = results.filter((x) => x.state === state); console.log(`TOTAL ${state.padEnd(7)} custo US$ ${sum(rows, "costUsd").toFixed(4)}  turnos ${sum(rows, "turns")}`); }
console.log(`\nRespostas completas (para comparar a QUALIDADE, não só o custo): ${outFile}`);
fs.rmSync(base, { recursive: true, force: true });

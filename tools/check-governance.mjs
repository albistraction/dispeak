#!/usr/bin/env node
// Verificações mecânicas das regras de docs/architecture/rules.md e da
// consistência da governança (links, catálogo, frontmatter, diagrama gerado).
// Uso: node tools/check-governance.mjs [--write]   (--write regenera
// docs/diagrams/module-dependencies.md a partir do index.json).
// Só módulos nativos do Node: nada de dependência nova (SEC-04/convenções).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RULE_ID = /\b(ARQ|FE|UI|BE|DB|SEC|OBS|RT|TST|DOC|DSK)-\d{2}\b/g;
const SOURCE_ROOTS = ["frontend/app/", "backend/", "frontend/worker/", "frontend/scripts/"];
const SOURCE_EXT = /\.(ts|tsx|cs|mjs)$/;
// Resíduo do template removido em 2026-11-02; a regra ARQ-05 segue impedindo que volte.
const TEMPLATE_RESIDUE = [];
const KNOWN_AGENT_TOOLS = new Set(["Read", "Write", "Edit", "Glob", "Grep", "Bash", "PowerShell", "TodoWrite", "WebFetch", "WebSearch", "NotebookEdit", "Agent", "Skill"]);
// FE-01: exceções vigentes (ver rules.md). Arquivo novo com fetch direto falha.
const RAW_FETCH_ALLOWED = new Set(["frontend/app/api-client.ts", "frontend/app/chat-voice-note.tsx", "frontend/app/workspace-client.tsx", "frontend/app/workspace-client/desktop-update-banner.tsx", "frontend/app/room-client/text-attachment.tsx"]);
// FE-02: débito registrado em rules.md. Corrigiu? Tire daqui.
// débito de FE-02 quitado em 2026-11-01 (catalog.tsx e invite-message-embed.tsx ganharam "use client"); exceção nova entra aqui e em rules.md
const USE_CLIENT_DEBT = new Set([]);
const CREDENTIAL_ROUTES = ["register", "login", "forgot-password", "reset-password"];
const FORBIDDEN_PACKAGES = {
  "no-global-state": ["redux", "@reduxjs/toolkit", "zustand", "@tanstack/react-query", "jotai", "mobx", "recoil"],
  "icon-library": ["lucide-react", "react-icons", "@heroicons/react", "@fortawesome/react-fontawesome", "@phosphor-icons/react"],
  "no-analytics": ["posthog-js", "@sentry/react", "@sentry/browser", "mixpanel-browser", "@segment/analytics-next", "react-ga4", "@vercel/analytics", "@amplitude/analytics-browser", "@datadog/browser-rum"],
};
const ORM_PACKAGES = /Include="(Microsoft\.EntityFrameworkCore[^"]*|Dapper[^"]*|FluentMigrator[^"]*|dbup[^"]*)"/i;

export function runChecks(root = process.cwd(), { write = false } = {}) {
  const failures = [];
  const fail = (check, message) => failures.push({ check, message });
  const abs = (p) => path.join(root, p);
  const exists = (p) => fs.existsSync(abs(p));
  const read = (p) => fs.readFileSync(abs(p), "utf8");
  const files = listFiles(root);
  const under = (prefix) => files.filter((f) => f.startsWith(prefix));

  // ---------- documentação ----------
  const docFiles = files.filter((f) => f.endsWith(".md") && (f === "CLAUDE.md" || f === "AGENTS.md" || f.startsWith("docs/") || (f.startsWith(".claude/") && !f.startsWith(".claude/worktrees/"))));
  for (const doc of docFiles) {
    const text = stripCodeFences(read(doc));
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const clean = decodeURI(target.split("#")[0]);
      if (!clean) continue;
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(doc), clean));
      if (!exists(resolved)) fail("doc-links", `${doc}: link quebrado → ${target}`);
    }
  }
  // Caminhos citados entre crases nos documentos de governança devem existir.
  const governanceDocs = docFiles.filter((f) => f === "CLAUDE.md" || /^(docs\/(architecture|modules|diagrams|adr)\/|\.claude\/(rules|skills|agents)\/)/.test(f));
  for (const doc of governanceDocs) {
    for (const [, token] of stripCodeFences(read(doc)).matchAll(/`([^`\s]+)`/g)) {
      const candidate = token.replace(/[:#].*$/, "").replace(/[,.;)]$/, "");
      if (!candidate.includes("/") || candidate.startsWith("/") || /^[a-z]+:/i.test(candidate)) continue;
      if (/[*<>{}]|NNNN|\.\.\./.test(candidate) || !/\.[A-Za-z]{1,6}$/.test(candidate)) continue;
      // Saída de build não existe num checkout limpo (CI): citar o artefato gerado é legítimo.
      if (/^(frontend\/)?(dist|\.vinext|node_modules|bin|obj)\/|\/(bin|obj)\//.test(candidate)) continue;
      if (!exists(candidate)) fail("doc-paths", `${doc}: caminho citado não existe → ${candidate}`);
    }
  }

  // ---------- catálogo de módulos ----------
  const indexPath = "docs/agent-index/index.json";
  const index = JSON.parse(read(indexPath));
  const catalogued = new Set([...index.modules.flatMap((m) => m.files), ...index.files.map((f) => f.path)]);
  const cataloguedDirs = [...catalogued].filter((p) => exists(p) && fs.statSync(abs(p)).isDirectory()).map((p) => p.replace(/\/?$/, "/"));
  for (const p of catalogued) if (!exists(p)) fail("catalog-coverage", `${indexPath}: arquivo catalogado não existe → ${p}`);
  const sources = files.filter((f) => SOURCE_ROOTS.some((r) => f.startsWith(r)) && SOURCE_EXT.test(f) && !f.endsWith(".d.ts") && !TEMPLATE_RESIDUE.includes(f));
  for (const f of sources) if (!catalogued.has(f) && !cataloguedDirs.some((d) => f.startsWith(d))) fail("catalog-coverage", `arquivo sem módulo em ${indexPath}: ${f}`);
  const moduleIds = new Set(index.modules.map((m) => m.id));
  for (const m of index.modules) for (const dep of m.dependencies) if (!moduleIds.has(dep)) fail("catalog-coverage", `módulo ${m.id} depende de módulo inexistente ${dep}`);
  const modulesDoc = read("docs/modules/index.md");
  for (const id of moduleIds) if (!new RegExp(`^\\| ${id} \\|`, "m").test(modulesDoc)) fail("catalog-coverage", `docs/modules/index.md não lista o módulo ${id}`);

  // ---------- regras ----------
  const catalogText = read("docs/architecture/rules.md");
  const defined = [...catalogText.matchAll(/^### ((?:ARQ|FE|UI|BE|DB|SEC|OBS|RT|TST|DOC|DSK)-\d{2})\b/gm)].map((m) => m[1]);
  const duplicated = defined.filter((id, i) => defined.indexOf(id) !== i);
  for (const id of new Set(duplicated)) fail("rule-ids", `rules.md define ${id} mais de uma vez`);
  const definedSet = new Set(defined);
  const citing = ["CLAUDE.md", ...under(".claude/rules/"), ...under(".claude/skills/"), ...under(".claude/agents/"), ...under("docs/architecture/"), ...under("docs/modules/")].filter((f) => f.endsWith(".md"));
  for (const f of citing) for (const [id] of read(f).matchAll(RULE_ID)) if (!definedSet.has(id)) fail("rule-ids", `${f} cita ${id}, que não existe em rules.md`);

  for (const f of under(".claude/rules/").filter((x) => x.endsWith(".md"))) {
    const fm = frontmatter(read(f));
    const globs = fm?.paths ?? [];
    if (!Array.isArray(globs) || !globs.length) { fail("rule-paths", `${f}: frontmatter sem \`paths\``); continue; }
    for (const g of globs) if (!files.some((x) => globToRegExp(g).test(x))) fail("rule-paths", `${f}: o padrão "${g}" não casa com nenhum arquivo`);
  }
  for (const f of under(".claude/agents/").filter((x) => x.endsWith(".md"))) {
    const fm = frontmatter(read(f));
    const base = path.posix.basename(f, ".md");
    if (!fm) { fail("agent-frontmatter", `${f}: sem frontmatter`); continue; }
    if (fm.__invalid) fail("agent-frontmatter", `${f}: ${fm.__invalid}`);
    if (fm.name !== base) fail("agent-frontmatter", `${f}: name "${fm.name}" difere do arquivo "${base}"`);
    if (!fm.description || fm.description.length < 40) fail("agent-frontmatter", `${f}: description ausente ou curta demais para roteamento`);
    for (const tool of String(fm.tools ?? "").split(",").map((t) => t.trim()).filter(Boolean)) if (!KNOWN_AGENT_TOOLS.has(tool)) fail("agent-frontmatter", `${f}: ferramenta desconhecida "${tool}"`);
  }
  for (const f of files.filter((x) => /^\.claude\/skills\/[^/]+\/SKILL\.md$/.test(x))) {
    const fm = frontmatter(read(f));
    const dir = f.split("/")[2];
    if (!fm) { fail("skill-frontmatter", `${f}: sem frontmatter`); continue; }
    if (fm.__invalid) fail("skill-frontmatter", `${f}: ${fm.__invalid}`);
    if (fm.name !== dir) fail("skill-frontmatter", `${f}: name "${fm.name}" difere do diretório "${dir}"`);
    if (!/^[a-z0-9-]{1,64}$/.test(fm.name ?? "")) fail("skill-frontmatter", `${f}: name deve ser kebab-case`);
    if (!fm.description || fm.description.length > 1024) fail("skill-frontmatter", `${f}: description ausente ou acima de 1024 caracteres`);
  }

  // ---------- regras de arquitetura e código ----------
  const appCode = under("frontend/app/").filter((f) => /\.(ts|tsx)$/.test(f));
  const imports = (text) => [...text.matchAll(/^\s*import\s+(type\s+)?[^;]*?from\s+"([^"]+)"/gm)].map((m) => ({ typeOnly: Boolean(m[1]), spec: m[2] }));
  for (const f of under("frontend/app/ui/")) for (const { spec } of imports(read(f))) if (/(^|\/)(room-client|workspace-client)(\/|$)/.test(spec)) fail("ui-layer-imports", `ARQ-03: ${f} importa ${spec}`);
  for (const f of [...under("frontend/app/room-client/"), ...under("frontend/app/workspace-client/")]) for (const { typeOnly, spec } of imports(read(f))) if (!typeOnly && /^\.\.\/(room-client|workspace-client)$/.test(spec)) fail("pure-module-imports", `ARQ-03: ${f} importa o coordenador ${spec} (use import type)`);
  // Camadas do backend (BE-01/ARQ-04): Data/ não faz HTTP, Integrations/ não toca o banco, rota só em Endpoints/.
  const backendCs = under("backend/").filter((x) => x.endsWith(".cs"));
  for (const f of backendCs.filter((x) => x.startsWith("backend/Data/"))) if (/\bHttpClient\b|IHttpClientFactory/.test(read(f))) fail("database-no-http", `ARQ-04: ${f} faz HTTP`);
  for (const f of backendCs.filter((x) => x.startsWith("backend/Integrations/"))) if (/\bAppDatabase\b|\bNpgsql\b/.test(read(f))) fail("integration-no-database", `ARQ-04: ${f} acessa o banco (integração só fala com o terceiro)`);
  for (const f of backendCs.filter((x) => !x.startsWith("backend/Endpoints/") && x !== "backend/Program.cs")) if (/\bapp\.Map(Get|Post|Put|Patch|Delete|Methods)\(/.test(read(f))) fail("endpoints-folder", `BE-01: ${f} registra rota fora de backend/Endpoints/`);
  for (const f of [...appCode, ...under("frontend/worker/")].filter((x) => !TEMPLATE_RESIDUE.includes(x))) for (const { spec } of imports(read(f))) if (/(^|\/)(db|drizzle|examples)(\/|$)|chatgpt-auth|^drizzle-orm/.test(spec)) fail("no-template-residue", `ARQ-05: ${f} importa ${spec}`);
  for (const f of appCode) {
    const text = read(f);
    if (!RAW_FETCH_ALLOWED.has(f) && /(^|[^.\w])fetch\(/m.test(text)) fail("raw-fetch", `FE-01: ${f} usa fetch direto (use api<T>() ou registre a exceção em rules.md)`);
    if (f.endsWith(".tsx") && f !== "frontend/app/layout.tsx" && /\buse(State|Effect|Ref|Callback|Memo|LayoutEffect|EffectEvent|ImperativeHandle|Reducer|SyncExternalStore)\(/.test(text) && !/^\s*["']use client["']/.test(text) && !USE_CLIENT_DEBT.has(f)) fail("use-client", `FE-02: ${f} usa hooks sem "use client"`);
    if (/\bcreateContext\(/.test(text)) fail("no-global-state", `FE-04: ${f} usa createContext`);
    for (const { spec } of imports(text)) if (FORBIDDEN_PACKAGES["icon-library"].includes(spec)) fail("icon-library", `UI-03: ${f} importa ${spec} (use @remixicon/react)`);
    if (!f.startsWith("frontend/app/ui/")) for (const { spec } of imports(text)) if (/^(@heroui\/|react-aria)/.test(spec)) fail("heroui-in-ui", `UI-02: ${f} importa ${spec} direto (a HeroUI só entra por frontend/app/ui/, ADR 0008)`);
  }
  for (const f of [...appCode, ...under("frontend/app/").filter((x) => x.endsWith(".css")), ...under("frontend/public/").filter((x) => /\.(svg|css|html)$/.test(x))]) if (/#5865f2\b|gg sans/i.test(read(f))) fail("no-third-party-brand", `UI-08: ${f} contém cor ou fonte de marca de outro produto`);
  const pkg = JSON.parse(read("frontend/package.json"));
  const deps = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
  for (const [check, names] of Object.entries(FORBIDDEN_PACKAGES)) for (const n of names) if (deps.has(n)) fail(check, `frontend/package.json depende de ${n}`);
  if (ORM_PACKAGES.test(read("backend/Circulo.Api.csproj"))) fail("no-orm", "BE-04/DB-02: backend/Circulo.Api.csproj referencia ORM ou ferramenta de migration");
  const authEndpoints = read("backend/Endpoints/AuthEndpoints.cs");
  for (const route of CREDENTIAL_ROUTES) {
    const start = authEndpoints.indexOf(`app.MapPost("/api/auth/${route}"`);
    if (start < 0) { fail("auth-rate-limit", `BE-03: rota /api/auth/${route} não encontrada em backend/Endpoints/AuthEndpoints.cs`); continue; }
    const rest = authEndpoints.slice(start + 1).search(/\n\s*app\.Map/);
    if (!/RequireRateLimiting\(/.test(authEndpoints.slice(start, rest < 0 ? undefined : start + 1 + rest))) fail("auth-rate-limit", `BE-03: /api/auth/${route} sem RequireRateLimiting`);
  }
  const envExample = read("backend/.env.example");
  const documentedEnv = new Set([...envExample.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]));
  for (const f of under("backend/").filter((x) => x.endsWith(".cs"))) for (const [, name] of read(f).matchAll(/(?:[Cc]onfig(?:uration)?\[|GetEnvironmentVariable\(|GetValue<[^>]+>\()"([A-Z][A-Z0-9_]+)"/g)) if (!documentedEnv.has(name)) fail("env-documented", `SEC-03: ${f} lê ${name}, ausente em backend/.env.example`);

  // ---------- falhas, cancelamento e diagnóstico (BE-07, BE-08, FE-09, OBS-02) ----------
  for (const [f, text] of under("backend/").filter((x) => x.endsWith(".cs")).map((x) => [x, read(x)])) {
    if (/Results\.\w+\([^;]*\b(exception|error|ex|caught|e)\.Message\b/.test(text)) fail("no-exception-leak", `BE-07: ${f} devolve a mensagem da exceção ao cliente`);
    for (const m of text.matchAll(/catch\s*(\(\s*(System\.)?Exception\b[^)]*\))?\s*\{\s*\}/g)) fail("backend-empty-catch", `BE-07: ${f}:${lineOf(text, m.index)} catch vazio genérico (capture o tipo esperado ou trate)`);
    for (const m of text.matchAll(/^\s*app\.Map(?:Get|Post|Put|Patch|Delete|Methods)\(\s*"([^"]+)"[^\n]*\basync\s*\(([^)]*)\)/gm)) if (!m[1].startsWith("/ws/") && !/CancellationToken/.test(m[2])) fail("handler-cancellation", `BE-08: ${f}:${lineOf(text, m.index)} handler async de ${m[1]} sem CancellationToken`);
  }
  for (const f of appCode) {
    const text = read(f);
    if (/\bconsole\.log\(/.test(text)) fail("no-console-log", `OBS-02: ${f} tem console.log`);
    const lines = text.split("\n");
    // Só o bloco vazio; `.catch(() => undefined)` é o padrão aceito de melhor esforço (FE-09).
    for (const m of text.matchAll(/catch\s*(\([^)]*\))?\s*\{\s*\}/g)) {
      const line = lineOf(text, m.index);
      // Comentário na mesma linha ou nas 6 anteriores conta como justificativa.
      if (!lines.slice(Math.max(0, line - 7), line).some((l) => /\/\/|\/\*/.test(l))) fail("frontend-empty-catch", `FE-09: ${f}:${line} catch vazio sem comentário dizendo por que a falha pode ser ignorada`);
    }
  }

  // ---------- documentação acompanha rotas, tabelas e eventos (DOC-01) ----------
  // Parâmetros de rota são comparados só pela forma: {id} e {messageId:guid} contam como o mesmo segmento.
  const routeShape = (route) => route.replace(/\{[^}]+\}/g, "{}");
  const apiDoc = read("docs/agent-index/api.md");
  const documentedRoutes = new Set([...apiDoc.matchAll(/\[ENDPOINT:([A-Z]+):([^\]\s]+)\]/g)].map((m) => `${m[1]} ${routeShape(m[2])}`));
  const backendCode = under("backend/").filter((x) => x.endsWith(".cs")).map((f) => [f, read(f)]);
  for (const [f, text] of backendCode) {
    for (const [, method, route] of text.matchAll(/\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"]+)"/g)) if (!documentedRoutes.has(`${method.toUpperCase()} ${routeShape(route)}`)) fail("api-coverage", `DOC-01: ${method.toUpperCase()} ${route} (${f}) não está em docs/agent-index/api.md`);
    // MapMethods: basta um dos métodos documentado (a tabela usa uma linha "GET/POST/DELETE").
    for (const [, route, methods] of text.matchAll(/\.MapMethods\(\s*"([^"]+)"\s*,\s*new\[\]\s*\{([^}]*)\}/g)) if (![...methods.matchAll(/"([A-Z]+)"/g)].some(([, m]) => documentedRoutes.has(`${m} ${routeShape(route)}`))) fail("api-coverage", `DOC-01: ${methods.trim()} ${route} (${f}) não está em docs/agent-index/api.md`);
  }
  const databaseDoc = read("docs/agent-index/database.md");
  for (const [f, text] of backendCode) for (const [, table] of text.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_][a-z0-9_]*)/gi)) if (!databaseDoc.includes(`[TABLE:${table}]`)) fail("table-coverage", `DOC-01: tabela ${table} (${f}) não está em docs/agent-index/database.md`);
  const realtimeDoc = read("docs/agent-index/realtime.md");
  for (const [f, text] of backendCode) for (const [, event] of text.matchAll(/PushToUsersAsync\([^;]*?"([a-z][a-z0-9_]*)"/g)) if (!new RegExp(`\\b${event}\\b`).test(realtimeDoc)) fail("event-coverage", `RT-02: evento ${event} (${f}) não está em docs/agent-index/realtime.md`);

  // ---------- diagrama gerado ----------
  const diagramPath = "docs/diagrams/module-dependencies.md";
  const expected = renderModuleDependencies(index);
  if (write) fs.writeFileSync(abs(diagramPath), expected);
  else if (!exists(diagramPath) || read(diagramPath).replace(/\r\n/g, "\n") !== expected) fail("diagram-sync", `${diagramPath} diverge do index.json (rode: node tools/check-governance.mjs --write)`);

  return failures;
}

export function renderModuleDependencies(index) {
  const ids = index.modules.map((m) => m.id);
  const edges = index.modules.flatMap((m) => m.dependencies.map((d) => `  ${m.id} --> ${d}`));
  return `# Dependências entre módulos

**Gerado** de \`docs/agent-index/index.json\` por \`node tools/check-governance.mjs --write\`.
Não edite à mão: mude o \`dependencies\` do módulo no \`index.json\`.

Seta \`A --> B\` = A depende de B (chama, lê dado ou reage a evento de B).

\`\`\`mermaid
flowchart LR
${ids.map((id) => `  ${id}[${id}]`).join("\n")}
${edges.join("\n")}
\`\`\`
`;
}

function listFiles(root) {
  try {
    const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\0").filter(Boolean).filter((f) => !f.startsWith(".claude/worktrees/") && fs.existsSync(path.join(root, f)));
  } catch {
    const result = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${entry.name}` : entry.name;
        if (/^(node_modules|\.git|dist|\.vinext|\.next|\.claude\/worktrees)$|\/(bin|obj)$/.test(rel)) continue;
        if (entry.isDirectory()) walk(rel); else result.push(rel);
      }
    };
    walk("");
    return result;
  }
}

function lineOf(text, index) { return text.slice(0, index).split("\n").length; }

function stripCodeFences(text) { return text.replace(/```[\s\S]*?```/g, ""); }

function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return null;
  const data = {};
  let listKey = null;
  for (const line of match[1].split(/\r?\n/)) {
    const item = /^\s+-\s+"?([^"]*)"?\s*$/.exec(line);
    if (item && listKey) { data[listKey].push(item[1]); continue; }
    const pair = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (!pair) continue;
    listKey = null;
    if (pair[2] === "") { data[pair[1]] = []; listKey = pair[1]; continue; }
    // YAML: valor sem aspas com ": " no meio é inválido e faz o Claude Code descartar o agente/skill inteiro.
    if (!/^["']/.test(pair[2]) && /:\s/.test(pair[2])) data.__invalid = `${pair[1]} tem ": " sem aspas (YAML inválido)`;
    data[pair[1]] = pair[2].replace(/^"(.*)"$/, "$1");
  }
  return data;
}

function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") { re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*"; i += glob[i + 2] === "/" ? 2 : 1; }
    else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const failures = runChecks(root, { write: process.argv.includes("--write") });
  if (!failures.length) { console.log("governança: tudo certo"); process.exit(0); }
  for (const { check, message } of failures) console.error(`✖ [${check}] ${message}`);
  console.error(`\n${failures.length} problema(s) de governança.`);
  process.exit(1);
}

#!/usr/bin/env node
// Adaptador SisFlow KB: csharp-inline-ddl@1
//
// O Dispeak não tem migrations em arquivo nem ORM. O schema inteiro é uma lista de comandos
// PostgreSQL em strings C# dentro de AppDatabase.InitializeAsync (backend/Data/Database.cs),
// executada em ordem a cada subida do backend e só acrescentada no fim (regra DB-01).
// Este extrator lê essa lista e "aplica" os comandos num modelo em memória, na mesma ordem,
// para chegar ao schema final no formato sisflow.kb.schema/1.
//
// Uso: node .sisflow/kb/adapters/csharp-inline-ddl/extract.mjs [entrada.cs] [saida.json]
// Padrões: backend/Data/Database.cs → .sisflow/kb/schema/principal.json
// Determinístico, sem dependências. generatedAt e commit vêm do último commit da entrada.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const input = process.argv[2] || "backend/Data/Database.cs";
const output = process.argv[3] || ".sisflow/kb/schema/principal.json";
const DATABASE = "principal";

// Módulos da KB (docs/kb/modules) → tabelas e views. Agrupamento de negócio, não vem do DDL.
const MODULES = {
  contas: { name: "Contas e acesso", tables: ["users", "sessions", "approval_tokens", "password_reset_tokens", "user_presence_sessions", "effective_user_presence"] },
  comunidades: { name: "Comunidades", tables: ["community_servers", "server_members", "server_invites", "community_channels", "server_roles", "server_member_roles"] },
  chat: { name: "Chat", tables: ["channel_messages", "chat_mentions", "message_reactions", "user_stickers"] },
  social: { name: "Social", tables: ["direct_conversations", "direct_participants", "direct_messages", "friend_requests", "private_calls"] },
  voz: { name: "Voz", tables: ["voice_presence"] },
  "assistir-junto": { name: "Assistir junto", tables: ["filmesjr_progress"] },
  transmissao: { name: "Transmissão", tables: ["stream_quality_reports", "stream_quality_report_parts"] },
};
const moduleOf = (t) => Object.entries(MODULES).find(([, m]) => m.tables.includes(t))?.[0];

// Colunas com dado pessoal ou derivado de segredo.
const SENSITIVE = new Set(["users.email", "users.password_hash", "users.password_salt", "sessions.token_hash",
  "approval_tokens.token_hash", "password_reset_tokens.token_hash", "server_invites.token_hash"]);

// Significado de cada código dos domínios que o banco garante com CHECK (o DDL só tem os códigos).
const DOMAIN_LABELS = {
  "users.role": { admin: "Administrador: aprova cadastros e administra o sistema", member: "Membro comum" },
  "users.status": { approved: "Aprovada: pode entrar", pending: "Pendente: esperando aprovação de um administrador", disabled: "Desativada: não pode entrar" },
  "community_channels.kind": { text: "Canal de texto (chat)", voice: "Canal de voz (chamada)" },
  "friend_requests.status": { pending: "Pedido enviado, sem resposta", accepted: "Aceito: as duas pessoas são amigas", rejected: "Recusado" },
  "private_calls.status": { ringing: "Tocando, esperando resposta", accepted: "Atendida", rejected: "Recusada", ended: "Encerrada" },
  "message_reactions.kind": { emoji: "Reação com emoji (value = o emoji)", sticker: "Reação com figurinha (value = URL da figurinha)" },
  "stream_quality_report_parts.role": { viewer: "Parte enviada por quem assistia", sender: "Parte enviada por quem transmitia (ou pela própria pessoa, no caso connection)" },
};

// Domínios que só a aplicação garante (sem CHECK no banco). Origem: arquivo:linha da validação.
const APP_DOMAINS = [
  { id: "users.presence_status", columns: ["users.presence_status"], origin: { file: "backend/Endpoints/ProfileEndpoints.cs", line: 43 },
    values: { online: "Online", away: "Ausente", busy: "Ocupado", do_not_disturb: "Não incomodar", invisible: "Invisível (aparece offline)" } },
  { id: "message.media_kind", label: "Tipo de anexo da mensagem", columns: ["channel_messages.media_kind", "direct_messages.media_kind"],
    origin: { file: "backend/Endpoints/EndpointSupport.cs", line: 31 },
    values: { image: "Imagem", gif: "GIF", sticker: "Figurinha", audio: "Nota de voz", file: "Texto longo enviado como mensagem.txt" } },
  { id: "stream_quality_reports.kind", columns: ["stream_quality_reports.kind"], origin: { file: "backend/Domain/QualityReportRules.cs", line: 30 },
    values: { quality: "Transmissão travou de forma sustentada", watch_failed: "Clicou em Assistir e a transmissão nunca abriu (desde 2026-11-12)", connection: "A chamada da própria pessoa ficou presa sem conexão (desde 2026-12-02)" } },
];

const src = fs.readFileSync(input, "utf8");
const relInput = path.relative(process.cwd(), path.resolve(input)).split(path.sep).join("/");

// ---------- 1. Strings C# da lista `statements` de InitializeAsync, com a linha de início ----------
const lineAt = (offset) => src.slice(0, offset).split("\n").length;
const start = src.indexOf("var statements = new[]");
if (start < 0) throw new Error(`lista "var statements = new[]" não encontrada em ${input}`);
const literals = [];
{
  let i = src.indexOf("{", start) + 1;
  let depth = 1;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (src.startsWith("//", i)) { i = src.indexOf("\n", i); continue; }
    if (src.startsWith('"""', i)) {
      // raw string literal: conteúdo começa na linha seguinte; a indentação da linha de fechamento é removida
      const close = src.indexOf('"""', i + 3);
      const raw = src.slice(i + 3, close);
      const lines = raw.split("\n");
      const indent = (lines[lines.length - 1].match(/^[ \t]*/) || [""])[0].length;
      const body = lines.slice(1, -1).map((l) => l.slice(indent)).join("\n").replace(/\r/g, "");
      literals.push({ sql: body, line: lineAt(i) + 1 });
      i = close + 3; continue;
    }
    if (c === '"') {
      let j = i + 1, s = "";
      while (src[j] !== '"') { if (src[j] === "\\") { s += src[j + 1]; j += 2; } else s += src[j++]; }
      literals.push({ sql: s, line: lineAt(i) });
      i = j + 1; continue;
    }
    if (c === "{") depth++;
    if (c === "}") depth--;
    i++;
  }
}

// ---------- 2. Utilidades de parsing SQL ----------
const splitTop = (s, sep = ",") => {
  const out = []; let d = 0, q = false, cur = "";
  for (const ch of s) {
    if (ch === "'" ) q = !q;
    if (!q && ch === "(") d++;
    if (!q && ch === ")") d--;
    if (!q && d === 0 && ch === sep) { out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};
const matchParen = (s, open) => { let d = 0; for (let i = open; i < s.length; i++) { if (s[i] === "(") d++; if (s[i] === ")" && --d === 0) return i; } return -1; };
const cols = (s) => splitTop(s).map((c) => c.trim());
const norm = (s) => s.replace(/\s+/g, " ").trim();
const KEYWORDS = /^(NOT|NULL|DEFAULT|PRIMARY|REFERENCES|CHECK|UNIQUE|CONSTRAINT)\b/i;

// ---------- 3. Modelo em memória ----------
const tables = new Map();
const views = new Map();
const domains = new Map();
const ignored = [];

function domainFromCheck(table, expr) {
  const m = /^\(?\s*(\w+)\s+IN\s*\(([^)]*)\)\s*\)?$/i.exec(expr.trim());
  if (!m) return;
  const [, col, list] = m;
  const values = [...list.matchAll(/'([^']*)'/g)].map((v) => ({ code: v[1] }));
  if (!values.length) return;
  const id = `${table.name}.${col}`;
  domains.set(id, { id, values, origin: table.origin });
  const c = table.columns.find((x) => x.name === col);
  if (c) c.domain = id;
}

function parseColumn(table, def, line) {
  const m = /^(\w+)\s+(.*)$/s.exec(def);
  const name = m[1]; let rest = m[2];
  // tipo: tokens até a primeira palavra-chave
  let type = "";
  while (rest && !KEYWORDS.test(rest)) {
    const t = /^(\w+(?:\s*\([^)]*\))?)\s*/.exec(rest);
    type += (type ? " " : "") + t[1].replace(/\s+/g, ""); rest = rest.slice(t[0].length);
  }
  const col = { name, type, nullable: true, default: null, origin: { file: relInput, line } };
  while (rest) {
    let t;
    if ((t = /^NOT NULL\s*/i.exec(rest))) col.nullable = false;
    else if ((t = /^NULL\s*/i.exec(rest))) col.nullable = true;
    else if ((t = /^PRIMARY KEY\s*/i.exec(rest))) { table.primaryKey = [name]; col.nullable = false; }
    else if ((t = /^UNIQUE\s*/i.exec(rest))) table.indexes.push({ name: `${table.name}_${name}_key`, columns: [name], unique: true });
    else if ((t = /^DEFAULT\s+('[^']*'|[\w.]+(?:\([^)]*\))?)\s*/i.exec(rest))) col.default = t[1];
    else if ((t = /^REFERENCES\s+(\w+)\s*\(([^)]*)\)(?:\s+ON DELETE\s+(CASCADE|RESTRICT|SET NULL|SET DEFAULT|NO ACTION))?\s*/i.exec(rest))) {
      table.foreignKeys.push(fk([name], t[1], cols(t[2]), t[3]));
    } else if (/^CHECK\s*\(/i.test(rest)) {
      const close = matchParen(rest, rest.indexOf("("));
      const expr = rest.slice(rest.indexOf("(") + 1, close);
      table.checks.push({ expression: norm(expr) });
      rest = rest.slice(close + 1).trim(); domainFromCheck(table, expr); continue;
    } else throw new Error(`coluna não entendida em ${table.name}: ${def}`);
    rest = rest.slice(t[0].length);
  }
  return col;
}
const fk = (columns, table, refCols, onDelete) => {
  const f = { columns, references: { table, columns: refCols } };
  if (onDelete) f.onDelete = onDelete.toLowerCase();
  return f;
};

function createTable(sql, line) {
  const m = /^CREATE TABLE IF NOT EXISTS (\w+)\s*\(/i.exec(sql);
  const name = m[1];
  const open = sql.indexOf("(");
  const body = sql.slice(open + 1, matchParen(sql, open));
  const table = { name, schema: "public", columns: [], foreignKeys: [], indexes: [], checks: [], origin: { file: relInput, line } };
  if (moduleOf(name)) table.module = moduleOf(name);
  const bodyLines = sql.split("\n");
  for (const item of splitTop(body)) {
    const first = item.split("\n")[0].trim();
    const offset = bodyLines.findIndex((l) => l.trim().startsWith(first.slice(0, 30)));
    const itemLine = line + Math.max(offset, 0);
    let t;
    if ((t = /^PRIMARY KEY\s*\(([^)]*)\)/i.exec(item))) table.primaryKey = cols(t[1]);
    else if ((t = /^FOREIGN KEY\s*\(([^)]*)\)\s*REFERENCES\s+(\w+)\s*\(([^)]*)\)(?:\s+ON DELETE\s+(CASCADE|RESTRICT|SET NULL|SET DEFAULT|NO ACTION))?/i.exec(item)))
      table.foreignKeys.push(fk(cols(t[1]), t[2], cols(t[3]), t[4]));
    else if ((t = /^UNIQUE\s*\(([^)]*)\)/i.exec(item))) {
      const c = cols(t[1]);
      table.indexes.push({ name: `${name}_${c.join("_")}_key`, columns: c, unique: true });
    } else if (/^CHECK\s*\(/i.test(item)) {
      const expr = item.slice(item.indexOf("(") + 1, matchParen(item, item.indexOf("(")));
      table.checks.push({ expression: norm(expr) }); domainFromCheck(table, expr);
    } else table.columns.push(parseColumn(table, norm(item), itemLine));
  }
  for (const pk of table.primaryKey || []) { const c = table.columns.find((x) => x.name === pk); if (c) c.nullable = false; }
  // CHECK de coluna só é aplicado ao domínio depois que todas as colunas existem
  for (const ch of table.checks) domainFromCheck(table, ch.expression);
  if (!tables.has(name)) tables.set(name, table); // IF NOT EXISTS
}

function apply({ sql, line }) {
  const s = sql.trim();
  let m;
  if (/^CREATE TABLE IF NOT EXISTS/i.test(s)) return createTable(s, line);
  if ((m = /^ALTER TABLE (\w+) ADD COLUMN IF NOT EXISTS (.*)$/is.exec(s))) {
    const t = tables.get(m[1]);
    if (t.columns.some((c) => c.name === /^(\w+)/.exec(m[2])[1])) return; // IF NOT EXISTS: coluna já existe, nada muda
    const scratch = { name: t.name, columns: [], foreignKeys: [], indexes: [], checks: [] };
    const col = parseColumn(scratch, norm(m[2]), line);
    t.columns.push(col);
    t.foreignKeys.push(...scratch.foreignKeys); t.indexes.push(...scratch.indexes); t.checks.push(...scratch.checks);
    for (const ch of scratch.checks) domainFromCheck(t, ch.expression);
    return;
  }
  if ((m = /^ALTER TABLE (\w+) ALTER COLUMN (\w+) SET NOT NULL$/i.exec(s))) { tables.get(m[1]).columns.find((c) => c.name === m[2]).nullable = false; return; }
  if ((m = /^ALTER TABLE (\w+) ALTER COLUMN (\w+) SET DEFAULT (.+)$/i.exec(s))) { tables.get(m[1]).columns.find((c) => c.name === m[2]).default = m[3].trim(); return; }
  if ((m = /^CREATE (UNIQUE )?INDEX IF NOT EXISTS (\w+) ON (\w+)\s*\(/i.exec(s))) {
    const open = s.indexOf("(", m[0].length - 1);
    const close = matchParen(s, open);
    const idx = { name: m[2], columns: cols(s.slice(open + 1, close)).map(norm) };
    if (m[1]) idx.unique = true;
    const where = /\bWHERE\s+(.+)$/is.exec(s.slice(close + 1));
    if (where) idx["x-where"] = norm(where[1]);
    const t = tables.get(m[3]);
    if (!t.indexes.some((i) => i.name === idx.name)) t.indexes.push(idx);
    return;
  }
  if ((m = /^DROP INDEX IF EXISTS (\w+)$/i.exec(s))) { for (const t of tables.values()) t.indexes = t.indexes.filter((i) => i.name !== m[1]); return; }
  if ((m = /^CREATE OR REPLACE VIEW (\w+) AS\s+(.*)$/is.exec(s))) {
    const v = { name: m[1], schema: "public", definition: s.slice(s.search(/\bAS\b/i) + 2).trim(), origin: { file: relInput, line } };
    if (moduleOf(m[1])) v.module = moduleOf(m[1]);
    views.set(m[1], v); return;
  }
  // INSERT/UPDATE/WITH: backfill de dados, não muda estrutura
  if (/^(INSERT|UPDATE|WITH)\b/i.test(s)) { ignored.push({ line, kind: s.split(/\s/)[0].toUpperCase() }); return; }
  throw new Error(`comando não reconhecido (linha ${line}): ${s.slice(0, 80)}`);
}
literals.forEach(apply);

for (const d of domains.values()) {
  const labels = DOMAIN_LABELS[d.id] || {};
  for (const v of d.values) if (labels[v.code]) v.label = labels[v.code];
}
for (const a of APP_DOMAINS) {
  domains.set(a.id, { id: a.id, ...(a.label ? { label: a.label } : {}), values: Object.entries(a.values).map(([code, label]) => ({ code, label })), origin: a.origin, "x-enforcedBy": "application" });
  for (const ref of a.columns) {
    const [tn, cn] = ref.split(".");
    const col = tables.get(tn)?.columns.find((c) => c.name === cn);
    if (!col) throw new Error(`domínio ${a.id}: coluna ${ref} não existe no schema`);
    col.domain = a.id;
  }
}

for (const t of tables.values()) {
  for (const c of t.columns) if (SENSITIVE.has(`${t.name}.${c.name}`)) c.sensitive = true;
  if (!t.foreignKeys.length) delete t.foreignKeys;
  if (!t.indexes.length) delete t.indexes;
  if (!t.checks.length) delete t.checks;
}

// ---------- 4. Saída ----------
let commit, generatedAt;
try {
  commit = execFileSync("git", ["log", "-1", "--format=%H", "--", input], { encoding: "utf8" }).trim() || undefined;
  generatedAt = execFileSync("git", ["log", "-1", "--format=%cI", "--", input], { encoding: "utf8" }).trim() || undefined;
} catch { /* fora de um repositório git */ }
const schema = {
  specVersion: "sisflow.kb.schema/1",
  source: {
    adapter: "csharp-inline-ddl@1",
    generatedAt: generatedAt || "1970-01-01T00:00:00Z",
    ...(commit ? { commit } : {}),
    inputs: [{ path: relInput, sha256: crypto.createHash("sha256").update(fs.readFileSync(input)).digest("hex") }],
    "x-statements": literals.length,
    "x-dataBackfills": ignored,
  },
  databases: [{
    name: DATABASE,
    engine: "postgres",
    description: "Banco único do Dispeak (PostgreSQL 17). Criado e evoluído por AppDatabase.InitializeAsync na subida do backend, só acrescentando comandos (append-only).",
    modules: Object.entries(MODULES).map(([id, m]) => ({ id, name: m.name })),
    tables: [...tables.values()],
    views: [...views.values()],
    domains: [...domains.values()],
  }],
};
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(schema, null, 2) + "\n");
console.log(`${output}: ${tables.size} tabelas, ${views.size} view(s), ${domains.size} domínios, ${literals.length} comandos lidos (${ignored.length} de dados ignorados).`);

// Gerado por sisflow-agent kb init --action. Espelha a pasta da KB no SisFlow (sem dependências).
import fs from "node:fs";
import path from "node:path";

const base = (process.env.SISFLOW_URL || "").replace(/\/+$/, "");
const url = /\/api$/.test(base) ? base : `${base}/api`;
const token = process.env.SISFLOW_TOKEN;
if (!base || !token) { console.error("Defina SISFLOW_URL (variável) e SISFLOW_TOKEN (segredo)."); process.exit(1); }
const cfgText = fs.existsSync(".sisflow/kb.yml") ? fs.readFileSync(".sisflow/kb.yml", "utf8") : "";
const root = (/^root:\s*["']?([^"'\n#]+)/m.exec(cfgText)?.[1] || "docs/kb").trim().replace(/\/+$/, "");
const projectId = /^projectId:\s*["']?([0-9a-f-]{36})/m.exec(cfgText)?.[1];
const host = new URL(process.env.GITHUB_SERVER_URL || "https://github.com").host.toLowerCase();
const slug = `${host}/${process.env.GITHUB_REPOSITORY}`.toLowerCase();

async function call(method, p, body) {
  const res = await fetch(`${url}/agent/v1/kb${p}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : null;
}

const files = [];
const walk = (dir) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs);
    else if (e.name.toLowerCase().endsWith(".md")) files.push({ path: path.relative(root, abs).split(path.sep).join("/"), content: fs.readFileSync(abs, "utf8") });
  }
};
walk(root);
const id = projectId || (await call("GET", `/resolve?repo=${encodeURIComponent(slug)}`)).projectId;
const r = await call("POST", `/projects/${id}/sync`, { commit: process.env.GITHUB_SHA, files, full: true });
console.log(`SisFlow KB: ${r.created} novo(s), ${r.updated} atualizado(s), ${r.unchanged} igual(is), ${r.deleted} removido(s).`);
if (r.conflicts.length) console.log(`::warning::Editados no SisFlow e ainda não exportados (mantidos lá): ${r.conflicts.join(", ")}`);
if (r.invalid.length) console.log(`::warning::Caminhos inválidos ignorados: ${r.invalid.join(", ")}`);

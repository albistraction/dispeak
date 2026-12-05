import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root));
const PNG_SIGNATURE = "89504e470d0a1a0a";

function pngSize(bytes) {
  assert.equal(bytes.subarray(0, 8).toString("hex"), PNG_SIGNATURE, "não é PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test("favicon.ico é quadrado em 16/32/48 com entradas PNG válidas", async () => {
  const ico = await read("frontend/public/favicon.ico");
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1, "tipo ícone");
  const count = ico.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < count; i++) {
    const entry = 6 + 16 * i;
    const declared = ico[entry] || 256;
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const image = pngSize(ico.subarray(offset, offset + length));
    assert.deepEqual(image, { width: declared, height: declared });
    sizes.push(declared);
  }
  assert.deepEqual(sizes, [16, 32, 48]);
});

test("ícones da aba e da tela inicial existem e são quadrados", async () => {
  assert.deepEqual(pngSize(await read("frontend/public/apple-touch-icon.png")), { width: 180, height: 180 });
  const svg = (await read("frontend/public/icon.svg")).toString("utf8");
  assert.match(svg, /viewBox="0 0 64 64"/);
  assert.match(svg, /@media \(prefers-color-scheme: dark\)/);
  assert.equal((svg.match(/href="data:image\/png;base64,/g) ?? []).length, 2, "variante clara e escura embutidas");
  const layout = (await read("frontend/app/layout.tsx")).toString("utf8");
  for (const path of ["/favicon.ico", "/icon.svg", "/apple-touch-icon.png"]) assert.ok(layout.includes(`"${path}?v=12"`), `${path} declarado no layout`);
});

test("variante escura do logo tem o mesmo tamanho e entra onde o fundo é escuro", async () => {
  assert.deepEqual(pngSize(await read("frontend/public/concord-mark-dark.png")), pngSize(await read("frontend/public/concord-mark.png")));
  const mark = (await read("frontend/app/ui/brand-mark.tsx")).toString("utf8");
  assert.match(mark, /src="\/concord-mark\.png\?v=12"[^>]*dark:hidden/);
  assert.match(mark, /src="\/concord-mark-dark\.png\?v=12"[^>]*hidden object-contain dark:block/);
  const layout = (await read("frontend/app/layout.tsx")).toString("utf8");
  assert.match(layout, /<source srcSet="\/concord-mark-dark\.png\?v=12" media="\(prefers-color-scheme: dark\)" \/>/);
});

test("todo logo da web passa pelo BrandMark (mesma variante por tema em todo lugar)", async () => {
  const { readdir } = await import("node:fs/promises");
  const files = (await readdir(new URL("frontend/app/", root), { recursive: true })).filter((file) => /\.(tsx|ts)$/.test(file));
  const offenders = [];
  for (const file of files) {
    const path = `frontend/app/${file.replaceAll("\\", "/")}`;
    if (path === "frontend/app/ui/brand-mark.tsx" || path === "frontend/app/layout.tsx") continue; // o próprio componente e o splash estático (<picture>)
    if ((await read(path)).toString("utf8").includes("concord-mark")) offenders.push(path);
  }
  assert.deepEqual(offenders, [], "logo direto por <img> fica sem a variante do tema escuro");
});

test("commit só de desktop não redeploya os serviços do Railway", async () => {
  const frontend = (await read("railway.toml")).toString("utf8");
  const backend = (await read("backend/railway.toml")).toString("utf8");
  const patterns = (toml) => [...(toml.match(/watchPatterns = \[([\s\S]*?)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const front = patterns(frontend);
  assert.ok(front.includes("/frontend/**"));
  assert.deepEqual(patterns(backend), ["/backend/**"]);
  for (const pattern of [...front, ...patterns(backend)]) assert.ok(!/desktop|docs|tests|^\/\*\*$/.test(pattern), `${pattern} dispararia deploy à toa`);
});

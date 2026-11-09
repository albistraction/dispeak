import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DEV_API_URL, RUNTIME_CONFIG_META, configFromEnv, configFromMeta, getRuntimeConfig, resolveRuntimeConfig, serializeRuntimeConfig } from "../frontend/app/runtime-config.ts";

const root = new URL("../", import.meta.url);
const docWithMeta = (content) => ({ querySelector: (selector) => selector === `meta[name="${RUNTIME_CONFIG_META}"]` && content !== undefined ? { getAttribute: (name) => name === "content" ? content : null } : null });

test("no navegador a meta dispeak-config vence o env e o padrão", () => {
  const config = resolveRuntimeConfig(docWithMeta('{"apiUrl":"https://api.exemplo.com/","mediaCdnUrl":"https://cdn.exemplo.com/"}'), { API_URL: "https://outro.exemplo" });
  assert.deepEqual(config, { apiUrl: "https://api.exemplo.com", mediaCdnUrl: "https://cdn.exemplo.com" });
});

test("no SSR (sem document) lê API_URL e MEDIA_CDN_URL do process.env em runtime", () => {
  assert.deepEqual(resolveRuntimeConfig(undefined, { API_URL: "https://backend.up.railway.app", MEDIA_CDN_URL: "https://media.exemplo.com" }), { apiUrl: "https://backend.up.railway.app", mediaCdnUrl: "https://media.exemplo.com" });
});

test("transição: sem API_URL em runtime usa NEXT_PUBLIC_API_URL/NEXT_PUBLIC_MEDIA_CDN_URL do deploy antigo", () => {
  assert.deepEqual(configFromEnv({ NEXT_PUBLIC_API_URL: "https://antigo.up.railway.app/", NEXT_PUBLIC_MEDIA_CDN_URL: "https://cdn.antigo" }), { apiUrl: "https://antigo.up.railway.app", mediaCdnUrl: "https://cdn.antigo" });
  assert.equal(configFromEnv({ API_URL: "https://novo.up.railway.app", NEXT_PUBLIC_API_URL: "https://antigo.up.railway.app" }).apiUrl, "https://novo.up.railway.app");
  assert.equal(configFromEnv({ API_URL: "   ", NEXT_PUBLIC_API_URL: "https://antigo.up.railway.app" }).apiUrl, "https://antigo.up.railway.app");
});

test("sem nada configurado cai no padrão de dev", () => {
  assert.equal(DEV_API_URL, "http://localhost:8080");
  assert.deepEqual(configFromEnv({}), { apiUrl: DEV_API_URL, mediaCdnUrl: "" });
  assert.deepEqual(resolveRuntimeConfig(docWithMeta(undefined), {}), { apiUrl: DEV_API_URL, mediaCdnUrl: "" });
});

test("meta ausente, corrompida ou sem apiUrl é ignorada em vez de quebrar o carregamento", () => {
  for (const content of [null, "", "{", "[]", '{"apiUrl":42}', '{"apiUrl":"  "}']) assert.equal(configFromMeta(content), null, String(content));
  assert.equal(resolveRuntimeConfig(docWithMeta("{"), { API_URL: "https://env.exemplo" }).apiUrl, "https://env.exemplo");
  assert.deepEqual(configFromMeta('{"apiUrl":"https://api.exemplo"}'), { apiUrl: "https://api.exemplo", mediaCdnUrl: "" });
});

test("corrida do <head>: lido antes da meta existir, NÃO congela o padrão de dev; a meta vale assim que aparece", () => {
  // Um script async pode avaliar o módulo antes de o parser chegar à <meta>. Esse primeiro acesso cai no padrão…
  assert.equal(getRuntimeConfig(docWithMeta(undefined)).apiUrl, DEV_API_URL);
  // …mas não fica memorizado: o uso seguinte, já com a meta no DOM, devolve o backend real e passa a ser estável.
  assert.equal(getRuntimeConfig(docWithMeta('{"apiUrl":"https://api.real.exemplo"}')).apiUrl, "https://api.real.exemplo");
  assert.equal(getRuntimeConfig(docWithMeta(undefined)).apiUrl, "https://api.real.exemplo");
});

test("serialização é JSON só com as duas chaves e volta igual pela meta", () => {
  const config = { apiUrl: "https://api.exemplo/\"><script>", mediaCdnUrl: "" };
  const serialized = serializeRuntimeConfig({ ...config, extra: "segredo" });
  assert.deepEqual(Object.keys(JSON.parse(serialized)), ["apiUrl", "mediaCdnUrl"]);
  assert.deepEqual(configFromMeta(serialized), config);
});

test("layout entrega a meta por requisição e os consumidores leem o módulo de runtime, não NEXT_PUBLIC_ no build", async () => {
  const [layout, apiClient, roomCdn, workspaceCdn, dockerfile] = await Promise.all(["frontend/app/layout.tsx", "frontend/app/api-client.ts", "frontend/app/room-client/media-cdn.ts", "frontend/app/workspace-client/media-cdn.ts", "frontend/Dockerfile"].map((file) => readFile(new URL(file, root), "utf8")));
  assert.match(layout, /export const dynamic = "force-dynamic"/);
  assert.match(layout, /<meta name=\{RUNTIME_CONFIG_META\} content=\{serializeRuntimeConfig\(configFromEnv\(process\.env\)\)\} \/>/);
  // A configuração de conexão nunca vai num <script> inline: o único script do layout é a migração das
  // preferências locais (app/legacy-storage.ts), que não carrega endereço nenhum.
  assert.deepEqual(layout.match(/<script[^>]*>/g), ["<script dangerouslySetInnerHTML={{ __html: LEGACY_STORAGE_MIGRATION_SCRIPT }} />"]);
  // Função, não constante: o valor é lido no uso, nunca congelado no import (ver o teste da corrida abaixo).
  assert.match(apiClient, /export const apiUrl = \(\) => getRuntimeConfig\(\)\.apiUrl;/);
  for (const cdn of [roomCdn, workspaceCdn]) assert.match(cdn, /export const mediaCdnUrl = \(\) => getRuntimeConfig\(\)\.mediaCdnUrl;/);
  for (const source of [apiClient, roomCdn, workspaceCdn]) assert.doesNotMatch(source, /export const (API_URL|MEDIA_CDN_URL) =/);
  for (const source of [apiClient, roomCdn, workspaceCdn, dockerfile]) assert.doesNotMatch(source, /NEXT_PUBLIC_/);
});

/* Configuração de conexão resolvida em runtime (ADR 0002): o servidor do frontend lê API_URL/MEDIA_CDN_URL
   a cada requisição e entrega numa <meta name="dispeak-config"> (app/layout.tsx); o navegador lê a meta, o
   SSR lê process.env. Nada disso entra no bundle no build — trocar a URL do backend exige só um restart. */
export type RuntimeConfig = { apiUrl: string; mediaCdnUrl: string };
type Env = Record<string, string | undefined>;
type MetaDocument = { querySelector(selector: string): { getAttribute(name: string): string | null } | null };

export const RUNTIME_CONFIG_META = "dispeak-config";
export const DEV_API_URL = "http://localhost:8080";

const withoutTrailingSlash = (value: string) => value.trim().replace(/\/$/, "");
const pick = (...values: (string | undefined)[]) => values.find((value) => typeof value === "string" && value.trim() !== "")?.trim();

export function configFromEnv(env: Env): RuntimeConfig {
  // NEXT_PUBLIC_*: só transição — o serviço frontend antigo do Railway ainda tem essas variáveis (o Railway também as
  // expõe em runtime). Remover este fallback quando todo ambiente tiver API_URL/MEDIA_CDN_URL.
  return {
    apiUrl: withoutTrailingSlash(pick(env.API_URL, env.NEXT_PUBLIC_API_URL) ?? DEV_API_URL),
    mediaCdnUrl: withoutTrailingSlash(pick(env.MEDIA_CDN_URL, env.NEXT_PUBLIC_MEDIA_CDN_URL) ?? ""),
  };
}

export function configFromMeta(content: string | null | undefined): RuntimeConfig | null {
  if (!content) return null;
  try {
    const parsed = JSON.parse(content) as Partial<Record<keyof RuntimeConfig, unknown>>;
    if (typeof parsed?.apiUrl !== "string" || !parsed.apiUrl.trim()) return null;
    return { apiUrl: withoutTrailingSlash(parsed.apiUrl), mediaCdnUrl: typeof parsed.mediaCdnUrl === "string" ? withoutTrailingSlash(parsed.mediaCdnUrl) : "" };
  } catch { return null; /* meta corrompida: cai no env/padrão em vez de derrubar o carregamento */ }
}

export const serializeRuntimeConfig = (config: RuntimeConfig) => JSON.stringify({ apiUrl: config.apiUrl, mediaCdnUrl: config.mediaCdnUrl });

const processEnv = (): Env => (typeof process !== "undefined" && process.env ? process.env : {});

/** Navegador: a meta do layout. SSR (sem `document`): process.env. Sem nenhum dos dois: padrão de dev. */
export function resolveRuntimeConfig(doc: MetaDocument | undefined = typeof document !== "undefined" ? document : undefined, env: Env = processEnv()): RuntimeConfig {
  const fromMeta = doc ? configFromMeta(doc.querySelector(`meta[name="${RUNTIME_CONFIG_META}"]`)?.getAttribute("content")) : null;
  return fromMeta ?? configFromEnv(env);
}

let browserConfig: RuntimeConfig | null = null;

/** Lida no primeiro USO, não no import: um módulo avaliado antes de o parser chegar à <meta> (script async no <head>)
    não pode congelar o padrão de dev. No navegador só memoriza depois que a meta existe; no SSR relê o env (barato). */
export function getRuntimeConfig(doc: MetaDocument | undefined = typeof document !== "undefined" ? document : undefined): RuntimeConfig {
  if (browserConfig) return browserConfig;
  const fromMeta = doc ? configFromMeta(doc.querySelector(`meta[name="${RUNTIME_CONFIG_META}"]`)?.getAttribute("content")) : null;
  if (fromMeta) { browserConfig = fromMeta; return fromMeta; }
  return configFromEnv(processEnv());
}

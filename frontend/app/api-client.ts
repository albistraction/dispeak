import { getRuntimeConfig } from "./runtime-config";

/* resolvida em runtime (meta dispeak-config no navegador, process.env no SSR) — ver app/runtime-config.ts */
export const apiUrl = () => getRuntimeConfig().apiUrl;

/* rotas do próprio fluxo de login/cadastro tratam seu 401 com mensagem específica; não devem disparar o bounce de sessão expirada */
const SESSION_EXEMPT_PATHS = new Set(["/api/auth/login", "/api/auth/register", "/api/auth/forgot-password", "/api/auth/reset-password", "/api/auth/logout"]);
let sessionExpiredHandler: (() => void) | null = null;
export function onSessionExpired(handler: (() => void) | null) { sessionExpiredHandler = handler; }

export class ApiError extends Error {
  /* `code`: identificador estável que o backend manda junto da mensagem pt-BR quando o cliente precisa decidir algo por ele (ex.: sfu_session_invalid) */
  /* `retryAfterMs`: prazo pedido pelo backend (corpo `retryAfterMs` ou cabeçalho Retry-After) num 409/429 */
  constructor(message: string, public status: number, public code?: string, public retryAfterMs?: number) { super(message); }
}

/* Coalesce de GETs em voo: page.tsx dispara essas rotas assim que monta (em paralelo
   com a checagem de sessão), e workspace-client.tsx reaproveita a MESMA requisição em
   vez de disparar outra depois que o login é confirmado — some com o "waterfall"
   sequencial (sessão → depois servidores/amigos) sem trocar a forma como os dados chegam. */
const inflightGets = new Map<string, Promise<unknown>>();
export function prefetch<T>(path: string): Promise<T> {
  let pending = inflightGets.get(path) as Promise<T> | undefined;
  if (!pending) {
    pending = api<T>(path);
    inflightGets.set(path, pending);
    /* só descarta em erro (pra uma nova chamada poder tentar de novo) — em sucesso
       fica em cache pro único consumidor que reaproveita isso (ver isInitialLoadRef
       em workspace-client.tsx), então o resultado não se perde por chegar cedo demais */
    void pending.catch(() => { if (inflightGets.get(path) === pending) inflightGets.delete(path); });
  }
  return pending;
}

function retryAfterMsOf(bodyValue: unknown, header: string | null): number | undefined {
  if (typeof bodyValue === "number" && Number.isFinite(bodyValue) && bodyValue >= 0) return bodyValue;
  const seconds = header === null ? Number.NaN : Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const response = await fetch(`${apiUrl()}${path}`, {
    ...init,
    credentials: "include",
    headers: { ...(!isFormData ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const isMutation = (init?.method ?? "GET").toUpperCase() !== "GET";
    if (response.status === 401 && isMutation && !SESSION_EXEMPT_PATHS.has(path)) sessionExpiredHandler?.();
    // errorDescription: corpo de erro da Cloudflare repassado pelo proxy do SFU — antes virava o genérico abaixo e o
    // diagnóstico não dizia o que a Cloudflare recusou.
    throw new ApiError(body.message ?? body.errorDescription ?? (response.status === 401 ? "Sessão expirada. Entre novamente." : "Não foi possível concluir a operação."), response.status, typeof body.code === "string" ? body.code : undefined, retryAfterMsOf(body.retryAfterMs, response.headers.get("Retry-After")));
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

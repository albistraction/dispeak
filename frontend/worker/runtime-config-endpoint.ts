/**
 * Configuração de conexão de runtime em JSON (ADR 0002), para clientes que não leem a <meta name="dispeak-config">
 * do HTML — hoje o app desktop, que descobre aqui a URL do backend em vez de trazê-la fixa no executável.
 * Mesmo conteúdo da meta (já público na página): só endereços, nada de segredo.
 */
import { configFromEnv, serializeRuntimeConfig } from "../app/runtime-config";

export const RUNTIME_CONFIG_PATH = "/__dispeak/config";
/** Nome da marca antiga: o app desktop instalado até a 1.x lê daqui; manter enquanto houver cópia antiga. */
export const LEGACY_RUNTIME_CONFIG_PATH = "/__concord/config";

export function runtimeConfigResponse(env: Record<string, string | undefined>): Response {
  return new Response(serializeRuntimeConfig(configFromEnv(env)), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

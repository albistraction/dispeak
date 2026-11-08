/**
 * Configuração de conexão de runtime em JSON (ADR 0002), para clientes que não leem a <meta name="concord-config">
 * do HTML — hoje o Concord Desktop, que descobre aqui a URL do backend em vez de trazê-la fixa no executável.
 * Mesmo conteúdo da meta (já público na página): só endereços, nada de segredo.
 */
import { configFromEnv, serializeRuntimeConfig } from "../app/runtime-config";

export const RUNTIME_CONFIG_PATH = "/__concord/config";

export function runtimeConfigResponse(env: Record<string, string | undefined>): Response {
  return new Response(serializeRuntimeConfig(configFromEnv(env)), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

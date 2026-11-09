/**
 * Commit que está no ar neste serviço, para o pipeline do desktop
 * (.github/workflows/desktop-release.yml) só publicar o app depois que a página
 * do mesmo commit estiver servindo — página antiga com app novo já deixou a
 * transmissão nativa sem vídeo (1.0.2). A Railway entrega o commit do deploy em
 * RAILWAY_GIT_COMMIT_SHA; fora dela, "unknown". Só o hash: nada de segredo.
 */
export const VERSION_PATH = "/__dispeak/version";
/** Nome da marca antiga: o pipeline do desktop (.github/workflows/desktop-release.yml) ainda lê daqui. */
export const LEGACY_VERSION_PATH = "/__concord/version";

export function versionResponse(env: Record<string, string | undefined>): Response {
  const commit = /^[0-9a-f]{7,40}$/i.test(env.RAILWAY_GIT_COMMIT_SHA ?? "") ? env.RAILWAY_GIT_COMMIT_SHA! : "unknown";
  return new Response(JSON.stringify({ commit }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

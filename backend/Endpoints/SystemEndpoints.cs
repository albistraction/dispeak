using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Saúde do processo (liveness/readiness) e versões consumidas pelo desktop.
internal static class SystemEndpoints
{
    public static WebApplication MapSystemEndpoints(this WebApplication app)
    {
        // Liveness: só confirma que o processo está de pé, mesmo em drenagem.
        app.MapGet("/health", () => Results.Ok(new { status = "ok" }));

        // Readiness: separado de liveness porque, durante o graceful shutdown (ver
        // VoiceSignalingHostedService), o processo continua vivo por alguns segundos
        // para drenar o WebSocket, mas não deve mais receber tráfego novo do
        // balanceador/health-check do Railway.
        app.MapGet("/health/ready", (VoiceSignalingRegistry signaling, IVoiceRealtimeBackplane backplane) =>
        {
            if (signaling.IsDraining) return Results.Json(new { status = "draining" }, statusCode: StatusCodes.Status503ServiceUnavailable);
            // Multi-instância de verdade (REDIS_REQUIRED=true) nunca finge saudável
            // sem o backplane funcionando — sinalização entre réplicas dependeria
            // dele para entregar offer/answer/ice a uma sessão pinada em outro
            // processo. Em dev/single-instance (backplane em memória) isto nunca dispara.
            if (backplane.IsRequired && !backplane.IsHealthy) return Results.Json(new { status = "degraded", reason = "backplane indisponível" }, statusCode: StatusCodes.Status503ServiceUnavailable);
            return Results.Ok(new { status = "ready" });
        });

        // Consumido pelo Concord Desktop (desktop/Concord.Desktop/Updates/DesktopUpdateService.cs)
        // para saber se o Railway já publicou um build novo do frontend e recarregar
        // o WebView2 no momento certo. Não expõe nada sensível: só a versão do build.
        app.MapGet("/api/app-version", (IConfiguration config) => Results.Ok(new FrontendVersionInfo(
            config["FRONTEND_VERSION"] ?? "0.0.0",
            config["FRONTEND_COMMIT"],
            DateTimeOffset.TryParse(config["FRONTEND_BUILT_AT"], out var builtAt) ? builtAt : null)));

        // Manifesto do instalador nativo (Velopack), consumido pelo mesmo update
        // service. Tudo sai do próprio feed (DESKTOP_FEED_URL → releases.win.json):
        // publicar versão nova é só subir a release. O binário nunca passa pelo Railway.
        app.MapGet("/api/desktop/manifest", async (DesktopFeedService feed, CancellationToken ct) =>
            await feed.GetManifestAsync(ct) is { } manifest
                ? Results.Ok(manifest)
                : Results.NotFound(new { message = "Nenhuma versão do app desktop publicada ainda." }));

        return app;
    }
}

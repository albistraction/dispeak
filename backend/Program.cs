using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Threading.RateLimiting;
using Circulo.Api;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddSingleton<AppDatabase>();
// Backplane de sinalização de voz (Fase 2 — multi-instância): REDIS_URL
// ausente = padrão de desenvolvimento/instância única (nada muda, sem
// dependência nova em runtime). REDIS_URL presente = produção multi-réplica
// de verdade; REDIS_REQUIRED=true faz o healthcheck de prontidão refletir a
// saúde do Redis em vez de fingir saudável sem ele (ver /health/ready abaixo).
// Nunca guarda mídia — só sinalização/estado, ver VoiceRealtimeBackplane.cs.
var redisUrl = builder.Configuration["REDIS_URL"];
var redisRequired = string.Equals(builder.Configuration["REDIS_REQUIRED"], "true", StringComparison.OrdinalIgnoreCase);
if (string.IsNullOrWhiteSpace(redisUrl))
    builder.Services.AddSingleton<IVoiceRealtimeBackplane>(new InMemoryVoiceRealtimeBackplane());
else
    builder.Services.AddSingleton<IVoiceRealtimeBackplane>(sp => new RedisVoiceRealtimeBackplane(redisUrl, sp.GetRequiredService<ILoggerFactory>().CreateLogger<RedisVoiceRealtimeBackplane>(), redisRequired));
builder.Services.AddSingleton<VoiceSignalingRegistry>();
builder.Services.AddSingleton<SfuSessionRegistry>();
builder.Services.AddSingleton<ChatTypingRegistry>();
// Hub de sessão de usuário (não por sala) — substitui o polling REST de
// app/workspace-client.tsx (chamada privada, amizades/DMs, membros, menções,
// presença de voz global) por eventos empurrados. Ver WorkspaceRealtime.cs.
builder.Services.AddSingleton<WorkspaceRealtimeRegistry>();
builder.Services.AddSingleton<CloudflareR2Service>();
builder.Services.AddSingleton<IceStunServers>();
builder.Services.AddHttpClient<EmailSender>();
builder.Services.AddHttpClient<MediaProxyService>(client => client.Timeout = TimeSpan.FromSeconds(8))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
builder.Services.AddHttpClient<GiphyGifService>(client =>
{
    client.BaseAddress = new Uri("https://api.giphy.com/");
    client.Timeout = TimeSpan.FromSeconds(8);
});
builder.Services.AddHttpClient<YouTubeSearchService>(client =>
{
    client.BaseAddress = new Uri("https://www.googleapis.com/youtube/v3/");
    client.Timeout = TimeSpan.FromSeconds(8);
});
// O wrapper de terceiro (myinstants-api.vercel.app) ficou indisponível
// (DEPLOYMENT_PAUSED) — o backend lê o HTML do próprio myinstants.com
// diretamente (ver MyInstantsService.cs). User-Agent de navegador real:
// sem isso o site pode servir conteúdo diferente/bloquear a requisição.
builder.Services.AddHttpClient<MyInstantsService>(client =>
{
    client.BaseAddress = new Uri("https://www.myinstants.com/");
    client.Timeout = TimeSpan.FromSeconds(8);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36");
});
builder.Services.AddSingleton<DesktopFeedService>(services => new DesktopFeedService(services.GetRequiredService<IHttpClientFactory>().CreateClient(nameof(DesktopFeedService)), services.GetRequiredService<IConfiguration>(), services.GetRequiredService<ILogger<DesktopFeedService>>()));
builder.Services.AddHttpClient(nameof(DesktopFeedService), client => client.Timeout = TimeSpan.FromSeconds(8));
builder.Services.AddHttpClient<FilmesJrCatalogService>(client => client.Timeout = TimeSpan.FromSeconds(12))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
builder.Services.AddHttpClient<CloudflareTurnService>(client =>
{
    client.BaseAddress = new Uri("https://rtc.live.cloudflare.com/");
    client.Timeout = TimeSpan.FromSeconds(6);
});
builder.Services.AddHttpClient<CloudflareSfuService>(client =>
{
    client.BaseAddress = new Uri("https://rtc.live.cloudflare.com/");
    client.Timeout = TimeSpan.FromSeconds(12);
});
builder.Services.AddProblemDetails();
// O drain graciosa de VoiceSignalingHostedService precisa de tempo real de
// StopAsync (aviso + espera + fechar sockets) — o padrão de 5s do ASP.NET
// Core cortaria o aviso pela metade num deploy comum.
builder.Services.Configure<HostOptions>(options => options.ShutdownTimeout = TimeSpan.FromSeconds(15));
builder.Services.AddHostedService<VoiceSignalingHostedService>();
builder.Services.AddHostedService<SessionCleanupService>();

var allowedOrigins = (builder.Configuration["FRONTEND_URL"] ?? "http://localhost:3000")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
    .WithOrigins(allowedOrigins)
    .AllowAnyHeader()
    .AllowAnyMethod()
    .AllowCredentials()));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 12, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("password-reset-request", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 6, Window = TimeSpan.FromHours(1), QueueLimit = 0 }));
    options.AddPolicy("turn", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("sfu", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 180, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("media-search", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    // Upload é mais caro que busca (I/O real com R2 + leitura de assinatura
    // do arquivo, não só uma chamada a uma API de terceiro) — faltava rate
    // limit aqui enquanto media-search já tinha (achado em auditoria,
    // 2026-10-15). Mais apertado que media-search de propósito.
    options.AddPolicy("media-upload", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("user-search", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("presence", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 240, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("workspace-ticket", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

var app = builder.Build();
var forwardedHeaders = new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto };
forwardedHeaders.KnownIPNetworks.Clear();
forwardedHeaders.KnownProxies.Clear();
app.UseForwardedHeaders(forwardedHeaders);
// Mantém tráfego de controle abaixo da janela de ociosidade observada no edge
// do Railway (~7s). O heartbeat JSON do cliente também roda a cada 5s, mas o
// keepalive do servidor protege inclusive abas com timers JS estrangulados.
// KeepAliveTimeout troca o Pong unilateral por Ping com resposta obrigatória: o
// navegador responde o Ping sozinho (sem depender de timer JS), e um socket
// meio-aberto é derrubado em 20 s. É isso que permite ao servidor renovar o
// lease da sessão só por o socket estar aberto (VoiceSignalingRegistry.KeepLeaseWhileOpenAsync).
app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(5), KeepAliveTimeout = TimeSpan.FromSeconds(20) });
app.UseExceptionHandler(errorApp => errorApp.Run(async context =>
{
    var exception = context.Features.Get<IExceptionHandlerFeature>()?.Error;
    var traceId = context.TraceIdentifier;
    app.Logger.LogError(exception, "Erro não tratado no backend. TraceId: {TraceId}; método: {Method}; rota: {Path}", traceId, context.Request.Method, context.Request.Path);
    context.Response.StatusCode = StatusCodes.Status500InternalServerError;
    await context.Response.WriteAsJsonAsync(new { message = $"Erro interno no backend. Código: {traceId}", traceId });
}));
app.UseCors();
app.UseRateLimiter();

await app.Services.GetRequiredService<AppDatabase>().InitializeAsync();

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

app.MapGet("/api/media/proxy", async (string url, AppDatabase db, MediaProxyService media, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    var result = await media.DownloadAsync(url, ct);
    if (result is null) return Results.NotFound(new { message = "Imagem indisponível ou bloqueada por segurança." });
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers.CacheControl = "private, max-age=300";
    return Results.File(result.Data, result.ContentType);
});

app.MapGet("/api/gifs/search", async (string? q, string? pos, AppDatabase db, GiphyGifService giphy, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    if (!giphy.IsConfigured) return Results.Json(new { message = "Busca de GIFs ainda não configurada no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    var query = (q ?? "").Trim();
    if (query.Length is < 2 or > 80) return Results.BadRequest(new { message = "Digite entre 2 e 80 caracteres para buscar GIFs." });
    if ((pos?.Length ?? 0) > 200) return Results.BadRequest(new { message = "Paginação inválida." });
    var result = await giphy.SearchAsync(query, pos, ct);
    return result is null ? Results.Json(new { message = "O Giphy não respondeu à busca." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
}).RequireRateLimiting("media-search");

app.MapGet("/api/gifs/featured", async (AppDatabase db, GiphyGifService giphy, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    if (!giphy.IsConfigured) return Results.Json(new { message = "Busca de GIFs ainda não configurada no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    var result = await giphy.FeaturedAsync(ct);
    return result is null ? Results.Json(new { message = "O Giphy não respondeu à busca." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
}).RequireRateLimiting("media-search");

app.MapGet("/api/youtube/search", async (string? q, AppDatabase db, YouTubeSearchService youtube, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    if (!youtube.IsConfigured) return Results.Json(new { message = "Busca de vídeos do YouTube ainda não configurada no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    var query = (q ?? "").Trim();
    if (query.Length is < 2 or > 100) return Results.BadRequest(new { message = "Digite entre 2 e 100 caracteres para buscar vídeos." });
    var result = await youtube.SearchAsync(query, ct);
    return result is null ? Results.Json(new { message = "O YouTube não respondeu à busca." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
}).RequireRateLimiting("media-search");

app.MapGet("/api/myinstants/search", async (string? q, int? page, AppDatabase db, MyInstantsService myInstants, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    var query = (q ?? "").Trim();
    if (query.Length is < 2 or > 80) return Results.BadRequest(new { message = "Digite entre 2 e 80 caracteres para buscar sons." });
    var result = await myInstants.SearchAsync(query, Math.Max(page ?? 1, 1), ct);
    return result is null ? Results.Json(new { message = "Não foi possível buscar sons agora. Tente de novo em um instante." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
}).RequireRateLimiting("media-search");

app.MapGet("/api/myinstants/trending", async (int? page, AppDatabase db, MyInstantsService myInstants, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    var result = await myInstants.TrendingAsync(Math.Max(page ?? 1, 1), ct);
    return result is null ? Results.Json(new { message = "Não foi possível buscar sons agora. Tente de novo em um instante." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
}).RequireRateLimiting("media-search");

app.MapGet("/api/filmesjr/search", async (string? q, AppDatabase db, FilmesJrCatalogService filmes, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    if (!filmes.IsConfigured) return Results.Json(new { message = "Catálogo privado ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    var query = (q ?? "").Trim();
    if (query.Length is < 2 or > 100) return Results.BadRequest(new { message = "Digite entre 2 e 100 caracteres para buscar no catálogo." });
    var result = await filmes.SearchAsync(query, ct);
    return result is null ? Results.Json(new { message = "O catálogo privado não respondeu à busca." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
}).RequireRateLimiting("media-search");

app.MapGet("/api/filmesjr/featured", async (AppDatabase db, FilmesJrCatalogService filmes, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    if (!filmes.IsConfigured) return Results.Json(new { message = "Catálogo privado ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    var result = await filmes.BrowseAsync(ct);
    return result is null ? Results.Json(new { message = "O catálogo privado não respondeu." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
}).RequireRateLimiting("media-search");

app.MapGet("/api/filmesjr/titles/{id}", async (string id, AppDatabase db, FilmesJrCatalogService filmes, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    if (!filmes.IsConfigured) return Results.Json(new { message = "Catálogo privado ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    if (string.IsNullOrWhiteSpace(id) || id.Length > 160) return Results.BadRequest(new { message = "Identificador de título inválido." });
    var title = await filmes.GetTitleAsync(id.Trim(), ct);
    return title is null ? Results.NotFound(new { message = "Título indisponível no catálogo privado." }) : Results.Ok(new { title });
}).RequireRateLimiting("media-search");

app.MapPost("/api/media/upload", async (IFormFile file, AppDatabase db, CloudflareR2Service storage, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!storage.IsConfigured) return Results.Json(new { message = "Armazenamento R2 ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    var stored = await storage.UploadAsync(user.Id, file, ct);
    return stored is null
        ? Results.BadRequest(new { message = "Arquivo inválido. Use imagem ou áudio WebM/Ogg com até 8 MB." })
        : Results.Ok(new { media = stored });
}).DisableAntiforgery().RequireRateLimiting("media-upload");

app.MapPost("/api/media/import", async (ImportMediaRequest input, AppDatabase db, MediaProxyService proxy, CloudflareR2Service storage, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!storage.IsConfigured) return Results.Json(new { message = "Armazenamento R2 ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    var downloaded = await proxy.DownloadAsync(input.Url ?? "", ct);
    if (downloaded is null) return Results.BadRequest(new { message = "Não foi possível importar essa imagem HTTPS." });
    var stored = await storage.UploadBytesAsync(user.Id, downloaded.Data, ct);
    return stored is null
        ? Results.BadRequest(new { message = "Arquivo inválido. Use PNG, JPEG, GIF, WebP ou AVIF com até 8 MB." })
        : Results.Ok(new { media = stored });
}).RequireRateLimiting("media-upload");

app.MapPost("/api/voice/{channelId:guid}/signal-ticket", async (Guid channelId, Guid? resumeSessionId, AppDatabase db, VoiceSignalingRegistry signaling, CloudflareTurnService turn, IceStunServers stun, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.VoiceChannelExistsAsync(channelId, user.Id, ct)) return Results.NotFound(new { message = "Sala de voz não encontrada." });
    var ticket = await signaling.CreateTicketAsync(channelId, user, resumeSessionId, ct);
    if (ticket.RetryResume)
    {
        context.Response.Headers.RetryAfter = "1";
        return Results.Conflict(new { message = "A sessão anterior ainda está encerrando.", retryable = true, retryAfterMs = 1000 });
    }
    var ice = await turn.GetConfigurationAsync(ct);
    return Results.Ok(new
    {
        ticket = ticket.Token,
        sessionId = ticket.SessionId,
        turnConfigured = ice.Configured,
        iceServers = stun.With(ice.IceServers),
        turnExpiresAt = ice.ExpiresAt
    });
}).RequireRateLimiting("turn");

app.MapGet("/api/voice/{channelId:guid}/ice-servers", async (Guid channelId, AppDatabase db, CloudflareTurnService turn, IceStunServers stun, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.VoiceChannelExistsAsync(channelId, user.Id, ct)) return Results.NotFound(new { message = "Sala de voz não encontrada." });
    var ice = await turn.GetConfigurationAsync(ct);
    return Results.Ok(new { turnConfigured = ice.Configured, iceServers = stun.With(ice.IceServers), turnExpiresAt = ice.ExpiresAt });
}).RequireRateLimiting("turn");

app.MapGet("/ws/voice/{channelId:guid}", async (Guid channelId, VoiceSignalingRegistry signaling, HttpContext context) =>
{
    if (!context.WebSockets.IsWebSocketRequest) { context.Response.StatusCode = StatusCodes.Status400BadRequest; return; }
    await signaling.AcceptAsync(channelId, context.Request.Query["ticket"].ToString(), context);
});

app.MapPost("/api/calls/{roomId:guid}/signal-ticket", async (Guid roomId, Guid? resumeSessionId, SignalTicketRequest? body, AppDatabase db, VoiceSignalingRegistry signaling, CloudflareTurnService turn, IceStunServers stun, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
    // resumeSessionId (opcional): quando uma reconexão de sinalização acontece
    // pouco depois de uma queda, o cliente reenvia o sessionId antigo aqui.
    // Se a vaga ainda estiver "adormecida" (ver VoiceSignalingRegistry), o
    // mesmo sessionId é reaproveitado e os outros participantes nunca
    // percebem que o WebSocket caiu — o RTCPeerConnection deles não é tocado.
    // platform ("web"/"desktop", ver app/concord-desktop.ts): alimenta a
    // exclusividade cross-plataforma — conectar da mesma conta por outra
    // plataforma expulsa a sessão de voz antiga (nunca entre abas da mesma
    // plataforma). Ausente = "web" (cliente antigo).
    var ticket = await signaling.CreateTicketAsync(roomId, user, resumeSessionId, ct, body?.Platform ?? "web");
    if (ticket.RetryResume)
    {
        // O browser pode observar 1006 antes de o backend observar o FIN e
        // marcar a vaga como lingering. Não crie outra identidade durante
        // essa janela: peça ao cliente para repetir a retomada.
        context.Response.Headers.RetryAfter = "1";
        return Results.Conflict(new { message = "A sessão anterior ainda está encerrando.", retryable = true, retryAfterMs = 1000 });
    }
    var ice = await turn.GetConfigurationAsync(ct);
    return Results.Ok(new { ticket = ticket.Token, sessionId = ticket.SessionId, turnConfigured = ice.Configured, iceServers = stun.With(ice.IceServers), turnExpiresAt = ice.ExpiresAt });
}).RequireRateLimiting("turn");

app.MapGet("/api/calls/{roomId:guid}/ice-servers", async (Guid roomId, AppDatabase db, CloudflareTurnService turn, IceStunServers stun, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
    var ice = await turn.GetConfigurationAsync(ct);
    return Results.Ok(new { turnConfigured = ice.Configured, iceServers = stun.With(ice.IceServers), turnExpiresAt = ice.ExpiresAt });
}).RequireRateLimiting("turn");

// Cloudflare Realtime SFU: o navegador entrega somente SDP e identificadores
// opacos. App ID/Secret ficam exclusivamente no backend. O registry impede
// assinar tracks de outra sala ou alterar uma sessão de outro usuário.
app.MapPost("/api/calls/{roomId:guid}/sfu/sessions", async (Guid roomId, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
    if (!sfu.IsConfigured) return Results.Ok(new { configured = false });

    var response = await sfu.CreateSessionAsync(ct);
    if (!response.Success) return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
    try
    {
        using var document = JsonDocument.Parse(response.Body);
        var sessionId = document.RootElement.GetProperty("sessionId").GetString();
        if (string.IsNullOrWhiteSpace(sessionId)) return Results.Json(new { message = "O SFU respondeu sem uma sessão." }, statusCode: StatusCodes.Status502BadGateway);
        await sessions.RegisterAsync(sessionId, roomId, user.Id, ct);
        return Results.Ok(new { configured = true, sessionId });
    }
    catch (JsonException)
    {
        return Results.Json(new { message = "O SFU respondeu com dados inválidos." }, statusCode: StatusCodes.Status502BadGateway);
    }
}).RequireRateLimiting("sfu");

app.MapPost("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}/tracks", async (Guid roomId, string sessionId, JsonElement input, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
    var validation = await sessions.ValidateTrackRequestAsync(sessionId, roomId, user.Id, input, ct);
    if (!validation.Valid) return Results.BadRequest(new { message = validation.Error, code = validation.Code });
    var response = await sfu.AddTracksAsync(sessionId, input, ct);
    if (response.Success) await sessions.RegisterPublishedTracksAsync(sessionId, input, ct);
    return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
}).RequireRateLimiting("sfu");

app.MapPut("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}/renegotiate", async (Guid roomId, string sessionId, JsonElement input, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
    if (!await sessions.OwnsAsync(sessionId, roomId, user.Id, ct)) return Results.BadRequest(new { message = "Sessão SFU inválida.", code = SfuSessionRegistry.SessionInvalidCode });
    var response = await sfu.RenegotiateAsync(sessionId, input, ct);
    return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
}).RequireRateLimiting("sfu");

app.MapPut("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}/tracks/close", async (Guid roomId, string sessionId, JsonElement input, AppDatabase db, CloudflareSfuService sfu, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
    var validation = await sessions.ValidateTrackRequestAsync(sessionId, roomId, user.Id, input, ct);
    if (!validation.Valid) return Results.BadRequest(new { message = validation.Error, code = validation.Code });
    var response = await sfu.CloseTracksAsync(sessionId, input, ct);
    if (response.Success) await sessions.RemovePublishedTracksAsync(sessionId, input, ct);
    return Results.Content(response.Body, "application/json", statusCode: response.StatusCode);
}).RequireRateLimiting("sfu");

// O cliente fechou a sessão do Cloudflare (CloudflareSfuSession.close, melhor esforço):
// apaga o registro no backplane em vez de deixá-lo vivo até o TTL de 6 h. Só identificadores.
app.MapDelete("/api/calls/{roomId:guid}/sfu/sessions/{sessionId}", async (Guid roomId, string sessionId, AppDatabase db, SfuSessionRegistry sessions, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
    return await sessions.RemoveAsync(sessionId, roomId, user.Id, ct) ? Results.NoContent() : Results.BadRequest(new { message = "Sessão SFU inválida.", code = SfuSessionRegistry.SessionInvalidCode });
}).RequireRateLimiting("sfu");

app.MapGet("/ws/calls/{roomId:guid}", async (Guid roomId, VoiceSignalingRegistry signaling, HttpContext context) =>
{
    if (!context.WebSockets.IsWebSocketRequest) { context.Response.StatusCode = StatusCodes.Status400BadRequest; return; }
    await signaling.AcceptAsync(roomId, context.Request.Query["ticket"].ToString(), context);
});

// Hub de tempo real da sessão de usuário (não por sala) — mesmo padrão de
// ticket de curta duração já usado pela sinalização de voz acima, mas sem
// retomada/linger: ver comentário no topo de WorkspaceRealtime.cs.
app.MapPost("/api/workspace/signal-ticket", async (AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(new { ticket = realtime.CreateTicket(user.Id) });
}).RequireRateLimiting("workspace-ticket");

app.MapGet("/ws/workspace", async (WorkspaceRealtimeRegistry realtime, HttpContext context) =>
{
    if (!context.WebSockets.IsWebSocketRequest) { context.Response.StatusCode = StatusCodes.Status400BadRequest; return; }
    await realtime.AcceptAsync(context.Request.Query["ticket"].ToString(), context);
});

app.MapPost("/api/auth/register", async (RegisterRequest input, AppDatabase db, EmailSender emailSender, HttpContext context, CancellationToken ct) =>
{
    var name = input.DisplayName?.Trim() ?? "";
    var username = input.Username?.Trim().TrimStart('@').ToLowerInvariant() ?? "";
    var address = input.Email?.Trim().ToLowerInvariant() ?? "";
    if (name.Length is < 2 or > 80) return Results.BadRequest(new { message = "Nome inválido." });
    if (!ValidUsername(username)) return Results.BadRequest(new { message = "O nome de usuário deve ter de 3 a 32 caracteres e usar apenas letras, números, ponto, hífen ou sublinhado." });
    if (!new EmailAddressAttribute().IsValid(address)) return Results.BadRequest(new { message = "E-mail inválido." });
    if (input.Password is null || input.Password.Length < 12 || input.Password.Length > 128) return Results.BadRequest(new { message = "A senha deve ter entre 12 e 128 caracteres." });

    if (!await db.IsUsernameAvailableAsync(username, ct)) return Results.Conflict(new { message = "Este @nome já está em uso." });
    RegistrationResult result;
    try { result = await db.RegisterAsync(new RegisterRequest(name, username, address, input.Password), ct); }
    catch (Npgsql.PostgresException error) when (error.SqlState == Npgsql.PostgresErrorCodes.UniqueViolation && error.ConstraintName == "idx_users_username_unique")
    { return Results.Conflict(new { message = "Este @nome já está em uso." }); }
    if (!result.Created) return Results.Conflict(new { message = "Este e-mail já possui uma conta." });

    if (result.User.Role == "admin")
    {
        var session = await db.CreateSessionAsync(result.User.Id, ct);
        SetSessionCookie(context, session.Token, session.Expires);
        return Results.Created("/api/auth/me", new { status = "approved", isFirstAdmin = true, user = PublicUser(result.User) });
    }

    var adminEmail = await db.GetAdminEmailAsync(ct);
    var emailSent = adminEmail is not null && result.ApprovalToken is not null && await emailSender.SendApprovalAsync(adminEmail, result.User, result.ApprovalToken, ct);
    return Results.Accepted(value: new { status = "pending", emailSent, message = "Pedido enviado ao administrador." });
}).RequireRateLimiting("auth");

app.MapPost("/api/auth/login", async (LoginRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var email = input.Email?.Trim().ToLowerInvariant() ?? "";
    var stored = await db.FindByEmailAsync(email, ct);
    if (stored is null || !PasswordHasher.Verify(input.Password ?? "", stored.PasswordHash, stored.PasswordSalt, stored.PasswordIterations))
        return Results.Unauthorized();
    if (stored.User.Status == "pending") return Results.Json(new { message = "Sua conta ainda aguarda aprovação." }, statusCode: 403);
    if (stored.User.Status != "approved") return Results.Json(new { message = "Conta desativada." }, statusCode: 403);
    var session = await db.CreateSessionAsync(stored.User.Id, ct);
    SetSessionCookie(context, session.Token, session.Expires);
    return Results.Ok(new { user = PublicUser(stored.User) });
}).RequireRateLimiting("auth");

app.MapPost("/api/auth/forgot-password", async (ForgotPasswordRequest input, AppDatabase db, EmailSender emailSender, IHostEnvironment environment, CancellationToken ct) =>
{
    var email = input.Email?.Trim().ToLowerInvariant() ?? "";
    if (!new EmailAddressAttribute().IsValid(email)) return Results.BadRequest(new { message = "E-mail inválido." });
    if (!emailSender.IsPasswordResetConfigured)
        return Results.Json(new
        {
            message = environment.IsDevelopment()
                ? "Envio de e-mail não configurado neste ambiente. Defina RESEND_API_KEY, EMAIL_FROM e FRONTEND_URL no backend e reinicie o serviço."
                : "Recuperação por e-mail indisponível no momento. Tente novamente mais tarde."
        }, statusCode: StatusCodes.Status503ServiceUnavailable);
    var delivery = await db.CreatePasswordResetTokenAsync(email, ct);
    if (delivery is not null)
    {
        try { await emailSender.SendPasswordResetAsync(delivery, ct); }
        catch (Exception error) { app.Logger.LogError(error, "Falha ao entregar recuperação de senha."); }
    }
    return Results.Accepted(value: new { message = "Se existir uma conta aprovada com esse e-mail, enviaremos um link para redefinir a senha." });
}).RequireRateLimiting("password-reset-request");

app.MapPost("/api/auth/reset-password", async (ResetPasswordRequest input, AppDatabase db, CancellationToken ct) =>
{
    var token = input.Token?.Trim() ?? "";
    if (token.Length is < 32 or > 256) return Results.BadRequest(new { message = "O link de recuperação é inválido ou expirou." });
    if (input.Password is null || input.Password.Length < 12 || input.Password.Length > 128)
        return Results.BadRequest(new { message = "A senha deve ter entre 12 e 128 caracteres." });
    return await db.ResetPasswordAsync(token, input.Password, ct)
        ? Results.Ok(new { message = "Senha redefinida. Entre novamente em todos os seus dispositivos." })
        : Results.BadRequest(new { message = "O link de recuperação é inválido, expirou ou já foi usado." });
}).RequireRateLimiting("auth");

app.MapPost("/api/auth/logout", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    if (context.Request.Cookies.TryGetValue("circulo_session", out var token)) await db.DeleteSessionAsync(token, ct);
    context.Response.Cookies.Delete("circulo_session", CookieOptions(context));
    return Results.NoContent();
});

// "Sair de todos os dispositivos" — recurso de segurança que faltava (ver
// docs/agent-index/unresolved.md item 8). Apaga toda sessão do usuário,
// inclusive a atual: quem pedir precisa logar de novo na própria aba também
// — é a expectativa de quem usa esse botão (ex.: suspeita de conta comprometida).
app.MapPost("/api/auth/logout-all", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var removed = await db.DeleteAllSessionsForUserAsync(user.Id, exceptToken: null, ct);
    context.Response.Cookies.Delete("circulo_session", CookieOptions(context));
    return Results.Ok(new { sessionsRemoved = removed });
}).RequireRateLimiting("auth");

app.MapGet("/api/auth/me", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    return user is null ? Results.Unauthorized() : Results.Ok(new { user = PublicUser(user) });
});

app.MapGet("/api/admin/pending", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var admin = await CurrentUser(context, db, ct);
    if (admin?.Role != "admin") return Results.Forbid();
    return Results.Ok(new { users = (await db.ListPendingAsync(ct)).Select(PublicUser) });
});

app.MapPost("/api/admin/approve", async (ApproveRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var admin = await CurrentUser(context, db, ct);
    if (admin?.Role != "admin") return Results.Forbid();
    return await db.ApproveUserAsync(input.UserId, ct) ? Results.Ok(new { approved = true }) : Results.NotFound();
});

app.MapGet("/api/admin/approve-token", async (string token, AppDatabase db, CancellationToken ct) =>
{
    var user = await db.ApproveByTokenAsync(token, ct);
    var title = user is null ? "Link inválido" : "Conta aprovada";
    var body = user is null ? "Este link é inválido, expirou ou já foi usado." : $"{System.Net.WebUtility.HtmlEncode(user.DisplayName)} já pode entrar no Dispeak.";
    return Results.Content($"<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><title>{title}</title><body style=\"font-family:Arial;background:#d7d2c5;padding:40px\"><main style=\"max-width:520px;margin:auto;background:#fff;padding:24px;border:1px solid #777\"><h1>{title}</h1><p>{body}</p></main></body></html>", "text/html");
});

// Relatório de bug do próprio usuário logado — identidade (nome/e-mail/id)
// sempre vem do usuário autenticado pelo cookie, nunca do corpo da
// requisição. Vira um e-mail simples via EmailSender; sem RESEND_API_KEY/
// EMAIL_FROM/BUG_REPORT_EMAIL configurados, só loga um aviso e devolve 503
// (mesmo espírito de IsPasswordResetConfigured) — nunca derruba o backend.
app.MapPost("/api/bug-reports", async (BugReportRequest input, AppDatabase db, EmailSender emailSender, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var title = input.Title?.Trim() ?? "";
    var description = input.Description?.Trim() ?? "";
    if (title.Length is < 3 or > 120) return Results.BadRequest(new { message = "O título deve ter entre 3 e 120 caracteres." });
    if (description.Length is < 10 or > 4000) return Results.BadRequest(new { message = "Descreva o problema com pelo menos 10 caracteres (até 4000)." });
    if (!emailSender.IsBugReportConfigured)
    {
        app.Logger.LogWarning("Report de bug de {UserId} não enviado: configure RESEND_API_KEY, EMAIL_FROM e BUG_REPORT_EMAIL no backend.", user.Id);
        return Results.Json(new { message = "Recebemos, mas o envio por e-mail ainda não está configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
    }
    var userAgent = context.Request.Headers.UserAgent.ToString();
    var sent = await emailSender.SendBugReportAsync(user, title, description, userAgent, ct);
    return sent
        ? Results.Ok(new { message = "Bug reportado. Obrigado por ajudar a melhorar o Dispeak!" })
        : Results.Json(new { message = "Não foi possível enviar o report agora. Tente novamente em alguns minutos." }, statusCode: StatusCodes.Status502BadGateway);
});

app.MapGet("/api/servers", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(new { servers = await db.ListServersAsync(user.Id, ct) });
});

app.MapGet("/api/profile", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    return user is null ? Results.Unauthorized() : Results.Ok(new { user = PublicUser(user) });
});

app.MapGet("/api/profiles/{userId:guid}", async (Guid userId, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
    var profile = await db.GetProfileAsync(userId, ct);
    return profile is null ? Results.NotFound() : Results.Ok(new { user = PublicProfile(profile) });
});

app.MapPatch("/api/profile", async (UpdateProfileRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var name = input.DisplayName?.Trim() ?? "";
    var bio = CleanOptional(input.Bio);
    var avatar = CleanOptional(input.AvatarUrl);
    var banner = CleanOptional(input.BannerUrl);
    var accent = ValidAccent(input.AccentColor) ? input.AccentColor!.ToLowerInvariant() : "#68806e";
    if (name.Length is < 2 or > 80 || (bio?.Length ?? 0) > 280 || !ValidOptionalMediaUrl(avatar) || !ValidOptionalMediaUrl(banner))
        return Results.BadRequest(new { message = "Os dados do perfil são inválidos." });
    var updated = await db.UpdateProfileAsync(user.Id, name, bio, avatar, banner, accent, ct);
    return updated is null ? Results.NotFound() : Results.Ok(new { user = PublicUser(updated) });
});

app.MapPatch("/api/profile/status", async (UpdatePresenceStatusRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var status = input.Status?.Trim().ToLowerInvariant() ?? "";
    if (status is not ("online" or "away" or "busy" or "do_not_disturb" or "invisible"))
        return Results.BadRequest(new { message = "Status inválido." });
    var updated = await db.UpdatePresenceStatusAsync(user.Id, status, ct);
    if (updated is null) return Results.NotFound();
    // Não sabemos qual painel de membros (se algum) está aberto do lado de
    // quem compartilha servidor com este usuário — o evento é genérico e o
    // front decide se refaz o GET com base em membersOpen (ver workspace-client.tsx).
    await realtime.PushToUsersAsync(await db.ListFellowServerMemberIdsAsync(user.Id, ct), "members_changed");
    return Results.Ok(new { user = PublicUser(updated) });
});

app.MapPost("/api/presence/heartbeat", async (PresenceHeartbeatRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (input.SessionId == Guid.Empty) return Results.BadRequest(new { message = "Sessão de presença inválida." });
    var now = DateTimeOffset.UtcNow;
    var lastActivityAt = input.LastActivityAt > now ? now : input.LastActivityAt < now.AddDays(-1) ? now.AddDays(-1) : input.LastActivityAt;
    var presenceStatus = await db.TouchPresenceSessionAsync(user.Id, input.SessionId, lastActivityAt, ct);
    return presenceStatus is null
        ? Results.Conflict(new { message = "Essa sessão de presença pertence a outro usuário." })
        : Results.Ok(new { presenceStatus });
}).RequireRateLimiting("presence");

app.MapPost("/api/presence/leave", async (Guid sessionId, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (sessionId != Guid.Empty) await db.LeavePresenceSessionAsync(user.Id, sessionId, ct);
    return Results.NoContent();
}).RequireRateLimiting("presence");

app.MapGet("/api/friends", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    return user is null ? Results.Unauthorized() : Results.Ok(await db.GetFriendOverviewAsync(user.Id, ct));
});

app.MapPost("/api/friends/requests", async (CreateFriendRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.SendFriendRequestAsync(user.Id, input.UserId, ct)) return Results.Conflict(new { message = "Já existe uma amizade ou solicitação entre vocês." });
    await realtime.PushToUsersAsync([user.Id, input.UserId], "social_changed");
    return Results.Accepted(value: new { sent = true });
});

app.MapPost("/api/friends/requests/{requestId:guid}/{action}", async (Guid requestId, string action, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (action is not ("accept" or "reject")) return Results.NotFound();
    var senderId = await db.RespondFriendRequestAsync(requestId, user.Id, action == "accept", ct);
    if (senderId is null) return Results.NotFound();
    await realtime.PushToUsersAsync([senderId.Value, user.Id], "social_changed");
    return Results.Ok(new { accepted = action == "accept" });
});

app.MapDelete("/api/friends/{friendId:guid}", async (Guid friendId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.RemoveFriendAsync(user.Id, friendId, ct)) return Results.NotFound();
    await realtime.PushToUsersAsync([user.Id, friendId], "social_changed");
    return Results.NoContent();
});

app.MapGet("/api/users/search", async (string? q, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var current = await CurrentUser(context, db, ct);
    if (current is null) return Results.Unauthorized();
    var username = q?.Trim().TrimStart('@').ToLowerInvariant() ?? "";
    if (!ValidUsername(username)) return Results.BadRequest(new { message = "Digite um @nome válido." });
    var found = await db.SearchUserByUsernameAsync(current.Id, username, ct);
    return found is null ? Results.NotFound(new { message = "Usuário não encontrado." }) : Results.Ok(new { user = found });
}).RequireRateLimiting("user-search");

app.MapGet("/api/direct", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    return user is null ? Results.Unauthorized() : Results.Ok(new { conversations = await db.ListDirectConversationsAsync(user.Id, ct) });
});

app.MapPost("/api/direct", async (CreateDirectConversationRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var conversation = await db.GetOrCreateDirectConversationAsync(user.Id, input.UserId, ct);
    if (conversation is null) return Results.BadRequest(new { message = "Usuário inválido para conversa privada." });
    await realtime.PushToUsersAsync([user.Id, input.UserId], "social_changed");
    return Results.Ok(new { conversation });
});

app.MapGet("/api/private-calls/active", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    context.Response.Headers.CacheControl = "no-store, no-cache, must-revalidate";
    return Results.Ok(new { call = await db.GetActivePrivateCallAsync(user.Id, ct) });
});

app.MapPost("/api/direct/{conversationId:guid}/calls", async (Guid conversationId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var call = await db.CreatePrivateCallAsync(conversationId, user.Id, ct);
    if (call is null) return Results.NotFound(new { message = "Conversa privada não encontrada." });
    await realtime.PushToUsersAsync([call.CallerId, call.CalleeId], "call_changed");
    // Ninguém mais está fazendo poll de /api/private-calls/active pra flagrar
    // uma chamada que tocou e nunca foi atendida — este timer substitui esse
    // efeito colateral incidental, expirando só ESTA chamada específica.
    var expiringCallId = call.Id;
    _ = Task.Run(async () =>
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(61));
            var expired = await db.ExpireRingingCallIfStaleAsync(expiringCallId, CancellationToken.None);
            if (expired is not null) await realtime.PushToUsersAsync([expired.CallerId, expired.CalleeId], "call_changed");
        }
        catch (Exception error) { app.Logger.LogWarning(error, "Falha ao expirar chamada privada {CallId} sem resposta", expiringCallId); }
    });
    return Results.Created($"/api/private-calls/{call.Id}", new { call });
});

app.MapPost("/api/private-calls/{callId:guid}/{action}", async (Guid callId, string action, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (action is not ("accept" or "reject" or "end")) return Results.NotFound();
    var call = await db.UpdatePrivateCallAsync(callId, user.Id, action, ct);
    if (call is null) return Results.Conflict(new { message = "Esta chamada já foi respondida ou encerrada." });
    await realtime.PushToUsersAsync([call.CallerId, call.CalleeId], "call_changed");
    return Results.Ok(new { call });
});

app.MapGet("/api/direct/{conversationId:guid}/messages", async (Guid conversationId, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var messages = await db.ListDirectMessagesAsync(conversationId, user.Id, ct);
    return messages is null ? Results.NotFound() : Results.Ok(new { messages });
});

app.MapPost("/api/direct/{conversationId:guid}/messages", async (Guid conversationId, PostMessageRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var validation = ValidateMessage(input);
    if (validation.Error is not null) return Results.BadRequest(new { message = validation.Error });
    var message = await db.CreateDirectMessageAsync(conversationId, user.Id, validation.Body, validation.MediaUrl, validation.MediaKind, input.ReplyToMessageId, ct);
    if (message is not null) await realtime.PushToUsersAsync(await db.CreateDirectMentionsAsync(message.Id, user.Id, ExtractMentionUsernames(message.Body), ct), "mention_changed");
    return message is null ? Results.NotFound() : Results.Created($"/api/direct/{conversationId}/messages/{message.Id}", new { message });
});

app.MapMethods("/api/direct/{conversationId:guid}/typing", new[] { "GET", "POST", "DELETE" }, async (Guid conversationId, AppDatabase db, ChatTypingRegistry typing, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessDirectConversationAsync(conversationId, user.Id, ct)) return Results.NotFound();
    if (HttpMethods.IsPost(context.Request.Method)) typing.Touch("direct", conversationId, user);
    if (HttpMethods.IsDelete(context.Request.Method)) typing.Clear("direct", conversationId, user.Id);
    return Results.Ok(new { users = typing.List("direct", conversationId, user.Id) });
});

app.MapPatch("/api/direct/{conversationId:guid}/messages/{messageId:guid}", async (Guid conversationId, Guid messageId, EditMessageRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var body = input.Body?.Trim() ?? "";
    if (body.Length is < 1 or > 1000) return Results.BadRequest(new { message = "A mensagem editada deve ter entre 1 e 1000 caracteres." });
    var message = await db.EditDirectMessageAsync(conversationId, messageId, user.Id, body, ct);
    if (message is null) return Results.NotFound(new { message = "Mensagem não encontrada ou não pertence a você." });
    await db.ClearMessageMentionsAsync(message.Id, user.Id, true, ct);
    await realtime.PushToUsersAsync(await db.CreateDirectMentionsAsync(message.Id, user.Id, ExtractMentionUsernames(message.Body), ct), "mention_changed");
    return Results.Ok(new { message });
});

app.MapPost("/api/direct/{conversationId:guid}/messages/{messageId:guid}/reactions", async (Guid conversationId, Guid messageId, ToggleMessageReactionRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var reaction = ValidateReaction(input);
    if (reaction.Error is not null) return Results.BadRequest(new { message = reaction.Error });
    var reactions = await db.ToggleDirectMessageReactionAsync(conversationId, messageId, user.Id, reaction.Kind, reaction.Value, ct);
    return reactions is null ? Results.NotFound(new { message = "Mensagem ou figurinha não encontrada." }) : Results.Ok(new { reactions });
});

app.MapGet("/api/direct/{conversationId:guid}/mentions", async (Guid conversationId, string? q, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(new { users = await db.SearchDirectMentionCandidatesAsync(conversationId, user.Id, CleanMentionQuery(q), ct) });
});

app.MapGet("/api/stickers", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    return user is null ? Results.Unauthorized() : Results.Ok(new { stickers = await db.ListStickersAsync(user.Id, ct) });
});

app.MapPost("/api/stickers", async (CreateStickerRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var name = input.Name?.Trim() ?? "";
    if (name.Length is < 1 or > 60 || !ValidMediaUrl(input.Url)) return Results.BadRequest(new { message = "Nome ou endereço da figurinha inválido." });
    return Results.Created("/api/stickers", new { sticker = await db.CreateStickerAsync(user.Id, name, input.Url.Trim(), ct) });
});

app.MapPost("/api/servers", async (CreateServerRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var name = input.Name?.Trim() ?? "";
    if (name.Length is < 2 or > 60) return Results.BadRequest(new { message = "O nome do servidor deve ter entre 2 e 60 caracteres." });
    // O perfil inteiro (ícone, banner, cor, descrição) entra na mesma transação da criação — nada de criar e depois corrigir.
    var profile = ServerProfileRules.Normalize(name, input.Description, input.IconUrl, input.BannerUrl, input.AccentColor);
    if (profile is null) return Results.BadRequest(new { message = "Os dados do servidor são inválidos." });
    return Results.Created("/api/servers", new { server = await db.CreateServerAsync(profile, user.Id, ct) });
});

app.MapPatch("/api/servers/{serverId:guid}", async (Guid serverId, UpdateServerProfileRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var profile = ServerProfileRules.Normalize(input.Name, input.Description, input.IconUrl, input.BannerUrl, input.AccentColor);
    if (profile is null) return Results.BadRequest(new { message = "Os dados do servidor são inválidos." });
    var updated = await db.UpdateServerProfileAsync(serverId, user.Id, user.Role == "admin", profile.Name, profile.Description, profile.IconUrl, profile.BannerUrl, profile.AccentColor, ct);
    return updated is null ? Results.Forbid() : Results.Ok(new { server = updated });
});

app.MapGet("/api/servers/{serverId:guid}/members", async (Guid serverId, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var members = await db.ListServerMembersAsync(serverId, user.Id, ct);
    // Os cargos vêm junto: a lista de membros agrupa por cargo e pinta o nome com a cor do cargo mais alto.
    return members is null ? Results.NotFound(new { message = "Servidor não encontrado." }) : Results.Ok(new { members, roles = await db.ListServerRolesAsync(serverId, ct) });
});

// Cargos do servidor (tags de membro). Ler: qualquer membro. Gerenciar: o dono ou um administrador
// (ServerRoleRules.CanManage, mesmo critério do PATCH do perfil). Toda mudança avisa os membros por
// "roles_changed" no hub de workspace para a lista de membros e as cores do chat se refazerem.
async Task<IResult?> RequireRoleManager(Guid serverId, AppUser user, AppDatabase db, CancellationToken ct)
{
    var ownerId = await db.GetServerOwnerIdAsync(serverId, ct);
    if (ownerId is null) return Results.NotFound(new { message = "Servidor não encontrado." });
    return ServerRoleRules.CanManage(ownerId.Value, user.Id, user.Role == "admin") ? null : Results.Json(new { message = "Somente o dono do servidor ou um administrador pode gerenciar cargos." }, statusCode: StatusCodes.Status403Forbidden);
}
async Task NotifyRolesChanged(Guid serverId, AppDatabase db, WorkspaceRealtimeRegistry realtime, CancellationToken ct) =>
    await realtime.PushToUsersAsync(await db.ListServerMemberUserIdsAsync(serverId, ct), "roles_changed", new { serverId });

app.MapGet("/api/servers/{serverId:guid}/roles", async (Guid serverId, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.IsServerMemberAsync(serverId, user.Id, ct) && user.Role != "admin") return Results.NotFound(new { message = "Servidor não encontrado." });
    return Results.Ok(new { roles = await db.ListServerRolesAsync(serverId, ct) });
});

app.MapPost("/api/servers/{serverId:guid}/roles", async (Guid serverId, CreateServerRoleRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
    var values = ServerRoleRules.Normalize(input.Name, input.Color, input.Hoist);
    if (values is null) return Results.BadRequest(new { message = "O cargo precisa de um nome de 1 a 32 caracteres e, se tiver cor, um hexadecimal como #68806e." });
    if ((await db.ListServerRolesAsync(serverId, ct)).Count >= ServerRoleRules.MaxRolesPerServer) return Results.BadRequest(new { message = $"Um servidor pode ter até {ServerRoleRules.MaxRolesPerServer} cargos." });
    var role = await db.CreateServerRoleAsync(serverId, values, ct);
    await NotifyRolesChanged(serverId, db, realtime, ct);
    return Results.Created($"/api/servers/{serverId}/roles/{role.Id}", new { role });
});

app.MapPut("/api/servers/{serverId:guid}/roles/order", async (Guid serverId, ReorderServerRolesRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
    if (input.RoleIds is null || input.RoleIds.Count > ServerRoleRules.MaxRolesPerServer) return Results.BadRequest(new { message = "Ordem de cargos inválida." });
    var roles = await db.ReorderServerRolesAsync(serverId, input.RoleIds, ct);
    if (roles is null) return Results.Conflict(new { message = "Os cargos mudaram enquanto você reorganizava. Recarregue e tente de novo." });
    await NotifyRolesChanged(serverId, db, realtime, ct);
    return Results.Ok(new { roles });
});

app.MapPatch("/api/servers/{serverId:guid}/roles/{roleId:guid}", async (Guid serverId, Guid roleId, UpdateServerRoleRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
    var values = ServerRoleRules.Normalize(input.Name, input.Color, input.Hoist);
    if (values is null) return Results.BadRequest(new { message = "O cargo precisa de um nome de 1 a 32 caracteres e, se tiver cor, um hexadecimal como #68806e." });
    var role = await db.UpdateServerRoleAsync(serverId, roleId, values, ct);
    if (role is null) return Results.NotFound(new { message = "Cargo não encontrado." });
    await NotifyRolesChanged(serverId, db, realtime, ct);
    return Results.Ok(new { role });
});

app.MapDelete("/api/servers/{serverId:guid}/roles/{roleId:guid}", async (Guid serverId, Guid roleId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
    if (!await db.DeleteServerRoleAsync(serverId, roleId, ct)) return Results.NotFound(new { message = "Cargo não encontrado." });
    await NotifyRolesChanged(serverId, db, realtime, ct);
    return Results.NoContent();
});

app.MapMethods("/api/servers/{serverId:guid}/members/{memberId:guid}/roles/{roleId:guid}", new[] { "PUT", "DELETE" }, async (Guid serverId, Guid memberId, Guid roleId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
    var found = HttpMethods.IsPut(context.Request.Method)
        ? await db.AssignServerRoleAsync(serverId, memberId, roleId, ct)
        : await db.UnassignServerRoleAsync(serverId, memberId, roleId, ct);
    if (!found) return Results.NotFound(new { message = "Cargo ou membro não encontrado neste servidor." });
    await NotifyRolesChanged(serverId, db, realtime, ct);
    return Results.NoContent();
});

app.MapPost("/api/servers/{serverId:guid}/invites", async (Guid serverId, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var invite = await db.CreateServerInviteAsync(serverId, user.Id, ct);
    return invite is null ? Results.NotFound() : Results.Ok(new { invite });
});

app.MapPost("/api/invites/{token}/accept", async (string token, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (token.Length is < 8 or > 200) return Results.BadRequest(new { message = "Convite inválido." });
    var serverId = await db.AcceptServerInviteAsync(token, user.Id, ct);
    if (serverId is null) return Results.NotFound(new { message = "Convite inválido ou expirado." });
    var memberIds = await db.ListServerMemberUserIdsAsync(serverId.Value, ct);
    await realtime.PushToUsersAsync(memberIds, "members_changed", new { serverId = serverId.Value });
    return Results.Ok(new { serverId });
});

app.MapGet("/api/invites/{token}/preview", async (string token, Guid? channel, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (token.Length is < 8 or > 200) return Results.BadRequest(new { message = "Convite inválido." });
    var preview = await db.PreviewServerInviteAsync(token, channel, ct);
    if (preview is null) return Results.NotFound(new { message = "Convite inválido ou expirado." });
    if (preview.Channel is { } voiceChannel)
    {
        var members = signaling.ListPresence().Where(member => member.ChannelId == voiceChannel.Id).Select(member => member.DisplayName).ToArray();
        preview = preview with { Channel = voiceChannel with { VoiceMembers = members } };
    }
    return Results.Ok(new { server = preview });
});

app.MapPost("/api/servers/{serverId:guid}/channels", async (Guid serverId, CreateChannelRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var name = input.Name?.Trim().ToLowerInvariant() ?? "";
    var kind = input.Kind?.Trim().ToLowerInvariant() ?? "";
    if (name.Length is < 2 or > 60 || (kind != "text" && kind != "voice")) return Results.BadRequest(new { message = "Dados da sala inválidos." });
    try
    {
        var channel = await db.CreateChannelAsync(serverId, name, kind, user.Id, ct);
        return channel is null ? Results.NotFound() : Results.Created($"/api/channels/{channel.Id}", new { channel });
    }
    catch (Npgsql.PostgresException error) when (error.SqlState == Npgsql.PostgresErrorCodes.UniqueViolation)
    {
        return Results.Conflict(new { message = "Já existe uma sala com esse nome." });
    }
});

app.MapDelete("/api/servers/{serverId:guid}", async (Guid serverId, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var deletedChannels = await db.DeleteServerAsync(serverId, user.Id, user.Role == "admin", ct);
    if (deletedChannels is null) return Results.Json(new { message = "Somente o dono do servidor ou um administrador pode removê-lo." }, statusCode: StatusCodes.Status403Forbidden);
    foreach (var channelId in deletedChannels) await signaling.CloseRoomAsync(channelId);
    return Results.NoContent();
});

app.MapDelete("/api/channels/{channelId:guid}", async (Guid channelId, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.DeleteChannelAsync(channelId, user.Id, user.Role == "admin", ct))
        return Results.Json(new { message = "Somente quem criou a sala, o dono do servidor ou um administrador pode removê-la." }, statusCode: StatusCodes.Status403Forbidden);
    await signaling.CloseRoomAsync(channelId);
    return Results.NoContent();
});

app.MapGet("/api/channels/{channelId:guid}/messages", async (Guid channelId, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var messages = await db.ListMessagesAsync(channelId, user.Id, ct);
    return messages is null ? Results.NotFound() : Results.Ok(new { messages });
});

app.MapPost("/api/channels/{channelId:guid}/messages", async (Guid channelId, PostMessageRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var validation = ValidateMessage(input);
    if (validation.Error is not null) return Results.BadRequest(new { message = validation.Error });
    var message = await db.CreateMessageAsync(channelId, user.Id, validation.Body, validation.MediaUrl, validation.MediaKind, input.ReplyToMessageId, ct);
    if (message is not null) await realtime.PushToUsersAsync(await db.CreateChannelMentionsAsync(message.Id, user.Id, ExtractMentionUsernames(message.Body), ct), "mention_changed");
    return message is null ? Results.NotFound() : Results.Created($"/api/channels/{channelId}/messages/{message.Id}", new { message });
});

app.MapMethods("/api/channels/{channelId:guid}/typing", new[] { "GET", "POST", "DELETE" }, async (Guid channelId, AppDatabase db, ChatTypingRegistry typing, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.CanAccessChannelAsync(channelId, user.Id, ct)) return Results.NotFound();
    if (HttpMethods.IsPost(context.Request.Method)) typing.Touch("channel", channelId, user);
    if (HttpMethods.IsDelete(context.Request.Method)) typing.Clear("channel", channelId, user.Id);
    return Results.Ok(new { users = typing.List("channel", channelId, user.Id) });
});

app.MapPatch("/api/channels/{channelId:guid}/messages/{messageId:guid}", async (Guid channelId, Guid messageId, EditMessageRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var body = input.Body?.Trim() ?? "";
    if (body.Length is < 1 or > 1000) return Results.BadRequest(new { message = "A mensagem editada deve ter entre 1 e 1000 caracteres." });
    var message = await db.EditMessageAsync(channelId, messageId, user.Id, body, ct);
    if (message is null) return Results.NotFound(new { message = "Mensagem não encontrada ou não pertence a você." });
    await db.ClearMessageMentionsAsync(message.Id, user.Id, false, ct);
    await realtime.PushToUsersAsync(await db.CreateChannelMentionsAsync(message.Id, user.Id, ExtractMentionUsernames(message.Body), ct), "mention_changed");
    return Results.Ok(new { message });
});

app.MapPost("/api/channels/{channelId:guid}/messages/{messageId:guid}/reactions", async (Guid channelId, Guid messageId, ToggleMessageReactionRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    var reaction = ValidateReaction(input);
    if (reaction.Error is not null) return Results.BadRequest(new { message = reaction.Error });
    var reactions = await db.ToggleChannelMessageReactionAsync(channelId, messageId, user.Id, reaction.Kind, reaction.Value, ct);
    return reactions is null ? Results.NotFound(new { message = "Mensagem ou figurinha não encontrada." }) : Results.Ok(new { reactions });
});

app.MapGet("/api/channels/{channelId:guid}/mentions", async (Guid channelId, string? q, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(new { users = await db.SearchChannelMentionCandidatesAsync(channelId, user.Id, CleanMentionQuery(q), ct) });
});

app.MapGet("/api/notifications", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    return user is null ? Results.Unauthorized() : Results.Ok(new { notifications = await db.ListMentionNotificationsAsync(user.Id, ct) });
});

app.MapPost("/api/notifications/{notificationId:guid}/read", async (Guid notificationId, AppDatabase db, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    return await db.MarkMentionReadAsync(notificationId, user.Id, ct) ? Results.NoContent() : Results.NotFound();
});

app.MapGet("/api/voice/presence", async (AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    context.Response.Headers.CacheControl = "no-store, no-cache, must-revalidate";
    // Postgres cobre reinícios e réplicas; a memória do WebSocket cobre a janela
    // entre a conexão abrir e o próximo heartbeat persistido.
    var accessibleChannels = await db.ListAccessibleVoiceChannelIdsAsync(user.Id, ct);
    // No agrupamento por usuário, o roster em memória (ListPresence) sempre tem
    // LastSeen mais recente que a linha fria do Postgres para a MESMA sessão
    // viva (heartbeat toca LastSeen local a cada 10s; a linha do Postgres só é
    // escrita uma vez, ao entrar) — "mais recente vence" já favorece
    // naturalmente a fonte quente sem precisar de uma regra de precedência por fonte.
    var members = (await db.ListVoicePresenceAsync(user.Id, ct))
        .Concat(signaling.ListPresence().Where(member => accessibleChannels.Contains(member.ChannelId)))
        .GroupBy(member => member.UserId)
        .Select(group => group.OrderByDescending(member => member.LastSeen).First())
        .OrderBy(member => member.JoinedAt);
    // callStartedAt é por CANAL (tempo da chamada, igual para todos), não por membro.
    var payload = VoiceRosterBridge.WithCallStartedAt(members).Select(VoiceRosterBridge.BuildVoiceMemberPayload).ToArray();
    return Results.Ok(new { members = payload });
});

app.MapPost("/api/voice/{channelId:guid}/presence", async (Guid channelId, VoicePresenceRequest input, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    if (!await db.UpsertVoicePresenceAsync(channelId, user.Id, input.Level, input.Muted, input.OutputMuted, input.ScreenSharing, input.SyncSession, input.SyncSessionConductor, ct))
        return Results.NotFound(new { message = "Sala de voz não encontrada." });
    signaling.UpdatePresence(channelId, user.Id, input.Level, input.Muted, input.OutputMuted, input.ScreenSharing, input.SyncSession, input.SyncSessionConductor);
    return Results.Ok(new { joined = true });
});

// RT-01: `?sessionId=` (a sessão de voz da aba que saiu) marca só ela; a
// presença fria por usuário só é apagada se não sobrou outra sessão viva.
// Sem `sessionId` (bundle antigo ainda aberto numa aba) mantém o
// comportamento anterior — todas as sessões do usuário — por compatibilidade.
static async Task LeaveVoicePresenceAsync(AppUser user, string? sessionIdText, AppDatabase db, VoiceSignalingRegistry signaling, CancellationToken ct)
{
    if (Guid.TryParse(sessionIdText, out var sessionId))
    {
        if (!await signaling.MarkSessionLeftAsync(user.Id, sessionId)) await db.LeaveVoiceAsync(user.Id, ct);
        return;
    }
    await signaling.MarkUserLeftAsync(user.Id);
    await db.LeaveVoiceAsync(user.Id, ct);
}

app.MapDelete("/api/voice/presence", async (string? sessionId, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    await LeaveVoicePresenceAsync(user, sessionId, db, signaling, ct);
    return Results.NoContent();
});

app.MapPost("/api/voice/presence/leave", async (string? sessionId, AppDatabase db, VoiceSignalingRegistry signaling, HttpContext context, CancellationToken ct) =>
{
    var user = await CurrentUser(context, db, ct);
    if (user is null) return Results.Unauthorized();
    await LeaveVoicePresenceAsync(user, sessionId, db, signaling, ct);
    return Results.NoContent();
});

// Ponte entre a sinalização de voz (só em memória, por processo) e o hub de
// workspace: alimenta a presença de voz global da sidebar (fora da sala
// ativa do usuário) sem reintroduzir polling. Deliberadamente local — não
// atravessa o backplane multi-instância (ver decisão em .claude/docs/arquitetura.md);
// numa réplica diferente da que segura a sessão de voz, este evento simplesmente
// não dispara (mesma lacuna já aceita e documentada para VoiceSignalingRegistry.ListPresence()).
// Extraída para VoiceRosterBridge (entrega ORDENADA por um único consumidor —
// ver comentário lá) para poder ser testada sem subir o host inteiro.
_ = new VoiceRosterBridge(
    app.Services.GetRequiredService<VoiceSignalingRegistry>(),
    (channelId, ct) => app.Services.GetRequiredService<AppDatabase>().ListServerMemberUserIdsForChannelAsync(channelId, ct),
    (userIds, type, payload) => app.Services.GetRequiredService<WorkspaceRealtimeRegistry>().PushToUsersAsync(userIds, type, payload),
    error => app.Logger.LogWarning(error, "Falha ao encaminhar presença de voz para o hub de workspace"));

app.Run();

static async Task<AppUser?> CurrentUser(HttpContext context, AppDatabase db, CancellationToken ct) =>
    context.Request.Cookies.TryGetValue("circulo_session", out var token) ? await db.GetSessionUserAsync(token, ct) : null;

static object PublicUser(AppUser user) => new { id = user.Id, displayName = user.DisplayName, username = user.Username, email = user.Email, role = user.Role, status = user.Status, presenceStatus = user.PresenceStatus, createdAt = user.CreatedAt, avatarUrl = user.AvatarUrl, bannerUrl = user.BannerUrl, bio = user.Bio, accentColor = user.AccentColor };
// Visão de outro usuário (GET /api/profiles/{userId}) — mesmo shape de
// PublicUser, sem email: PublicUser é só pra "eu mesmo" (login, /api/profile,
// /api/admin/pending) e vazava o email de QUALQUER usuário pra quem só abrisse
// o perfil de outra pessoa (achado em auditoria, 2026-10-15).
static object PublicProfile(AppUser user) => new { id = user.Id, displayName = user.DisplayName, username = user.Username, role = user.Role, status = user.Status, presenceStatus = user.PresenceStatus, createdAt = user.CreatedAt, avatarUrl = user.AvatarUrl, bannerUrl = user.BannerUrl, bio = user.Bio, accentColor = user.AccentColor };
static bool ValidUsername(string username) => System.Text.RegularExpressions.Regex.IsMatch(username, "^[a-z0-9][a-z0-9._-]{2,31}$", System.Text.RegularExpressions.RegexOptions.CultureInvariant);
static string CleanMentionQuery(string? query)
{
    var cleaned = (query ?? "").Trim().TrimStart('@').ToLowerInvariant();
    return cleaned.Length > 32 || !System.Text.RegularExpressions.Regex.IsMatch(cleaned, "^[a-z0-9._-]*$", System.Text.RegularExpressions.RegexOptions.CultureInvariant) ? "__invalid__" : cleaned;
}
static string[] ExtractMentionUsernames(string body) => System.Text.RegularExpressions.Regex.Matches(body, "(?<![a-z0-9._-])@([a-z0-9][a-z0-9._-]{2,31})", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant)
    .Select(match => match.Groups[1].Value.ToLowerInvariant()).Distinct(StringComparer.OrdinalIgnoreCase).Take(20).ToArray();

static (string Body, string? MediaUrl, string? MediaKind, string? Error) ValidateMessage(PostMessageRequest input)
{
    var body = input.Body?.Trim() ?? "";
    var mediaUrl = string.IsNullOrWhiteSpace(input.MediaUrl) ? null : input.MediaUrl.Trim();
    var mediaKind = string.IsNullOrWhiteSpace(input.MediaKind) ? null : input.MediaKind.Trim().ToLowerInvariant();
    if (body.Length > 1000) return (body, mediaUrl, mediaKind, "A mensagem pode ter no máximo 1000 caracteres.");
    if (mediaUrl is not null && (!ValidMediaUrl(mediaUrl) || mediaKind is not ("image" or "gif" or "sticker" or "audio")))
        return (body, mediaUrl, mediaKind, "Mídia inválida. Use uma URL HTTPS de imagem, GIF, figurinha ou áudio.");
    if (body.Length == 0 && mediaUrl is null) return (body, mediaUrl, mediaKind, "Digite uma mensagem ou escolha uma mídia.");
    return (body, mediaUrl, mediaKind, null);
}

static (string Kind, string Value, string? Error) ValidateReaction(ToggleMessageReactionRequest input)
{
    var kind = input.Kind?.Trim().ToLowerInvariant() ?? "";
    var value = input.Value?.Trim() ?? "";
    if (kind is not ("emoji" or "sticker")) return (kind, value, "Tipo de reação inválido.");
    if (kind == "emoji" && (value.Length is < 1 or > 32)) return (kind, value, "Emoji inválido.");
    if (kind == "sticker" && (value.Length is < 1 or > 2048 || !Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.Scheme is not ("https" or "http")))
        return (kind, value, "Figurinha inválida.");
    return (kind, value, null);
}

static bool ValidMediaUrl(string? raw) => ServerProfileRules.ValidMediaUrl(raw);

static bool ValidOptionalMediaUrl(string? raw) => raw is null || ValidMediaUrl(raw);
static bool ValidAccent(string? raw) => ServerProfileRules.ValidAccent(raw);
static string? CleanOptional(string? raw) => string.IsNullOrWhiteSpace(raw) ? null : raw.Trim();

static void SetSessionCookie(HttpContext context, string token, DateTimeOffset expires) =>
    context.Response.Cookies.Append("circulo_session", token, CookieOptions(context, expires));

static CookieOptions CookieOptions(HttpContext context, DateTimeOffset? expires = null) => new()
{
    HttpOnly = true,
    Secure = context.Request.IsHttps,
    SameSite = context.Request.IsHttps ? SameSiteMode.None : SameSiteMode.Lax,
    Expires = expires,
    IsEssential = true,
    Path = "/"
};

public partial class Program;

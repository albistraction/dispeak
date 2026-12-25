using System.Threading.RateLimiting;

namespace Circulo.Api;

// Composição de dependências: banco, backplane de voz, registries de tempo
// real, integrações HTTP, CORS e políticas de rate limit.
internal static class ServiceRegistration
{
    public static WebApplicationBuilder AddDispeakServices(this WebApplicationBuilder builder)
    {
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
        builder.Services.AddSingleton<MediaHostProbe>();
        builder.Services.AddHttpClient<SecureMediaResolver>(client => client.Timeout = TimeSpan.FromSeconds(8))
            .ConfigurePrimaryHttpMessageHandler(services => SecureMediaResolver.CreateHandler(services.GetRequiredService<MediaHostProbe>()));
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
        builder.Services.AddHostedService<PresenceExpiryService>();
        // Relatório automático de transmissão ruim (ADR 0006): manda os relatórios prontos por e-mail, no máximo 5 em 24 h.
        builder.Services.AddHostedService<QualityReportService>();
        builder.Services.AddHostedService<SignalingMetricsReporter>();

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
            // Relatório automático de transmissão ruim: cada navegador manda poucas partes por transmissão (ADR 0006).
            options.AddPolicy("quality-report", context => RateLimitPartition.GetFixedWindowLimiter(
                context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(10), QueueLimit = 0 }));
            options.AddPolicy("workspace-ticket", context => RateLimitPartition.GetFixedWindowLimiter(
                context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
        });


        return builder;
    }
}

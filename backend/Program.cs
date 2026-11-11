using Circulo.Api;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.HttpOverrides;

// Raiz de composição: serviços em Configuration/, rotas em Endpoints/,
// acesso a dados em Data/, integrações de terceiros em Integrations/,
// sinalização e hubs em Realtime/.
var builder = WebApplication.CreateBuilder(args);
builder.AddDispeakServices();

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

app.MapSystemEndpoints();
app.MapMediaEndpoints();
app.MapVoiceEndpoints();
app.MapWorkspaceEndpoints();
app.MapAuthEndpoints();
app.MapAdminEndpoints();
app.MapBugReportEndpoints();
app.MapQualityReportEndpoints();
app.MapProfileEndpoints();
app.MapFriendEndpoints();
app.MapDirectEndpoints();
app.MapStickerEndpoints();
app.MapServerEndpoints();
app.MapServerRoleEndpoints();
app.MapChannelEndpoints();
app.MapNotificationEndpoints();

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

public partial class Program;

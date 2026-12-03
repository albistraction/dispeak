using System.Text.Json;
using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

public class VoiceRealtimeBackplaneTests
{
    private static VoiceSessionRecord Session(Guid roomId, Guid sessionId, Guid userId, string instanceId, string state = "active", long generation = 0) =>
        new(roomId, sessionId, userId, instanceId, "Pessoa", null, "#68806e", false, false, false, false, false,
            DateTimeOffset.UtcNow, DateTimeOffset.UtcNow, state, DateTimeOffset.UtcNow.AddMinutes(1), generation);

    [Fact]
    public async Task Duas_instancias_compartilhando_o_store_trocam_eventos()
    {
        var store = new VoiceBackplaneStore();
        var instanciaA = new InMemoryVoiceRealtimeBackplane(store);
        var instanciaB = new InMemoryVoiceRealtimeBackplane(store);
        var roomId = Guid.NewGuid();
        var targetId = Guid.NewGuid();
        var received = new TaskCompletionSource<BackplaneEnvelope>(TaskCreationOptions.RunContinuationsAsynchronously);
        using var subscription = instanciaB.SubscribeEvents(envelope => { if (envelope.TargetSessionId == targetId) received.TrySetResult(envelope); return Task.CompletedTask; });
        var payload = JsonSerializer.SerializeToElement(new { type = "offer" });
        await instanciaA.PublishEventAsync(new BackplaneEnvelope(BackplaneContract.Version, Guid.NewGuid().ToString("N"), "signal", "a", roomId, targetId, Guid.NewGuid(), 0, DateTimeOffset.UtcNow, payload), CancellationToken.None);
        Assert.Same(received.Task, await Task.WhenAny(received.Task, Task.Delay(2000)));
    }

    [Fact]
    public async Task Roster_e_compartilhado_e_isolado_por_sala()
    {
        var store = new VoiceBackplaneStore();
        var a = new InMemoryVoiceRealtimeBackplane(store);
        var b = new InMemoryVoiceRealtimeBackplane(store);
        var roomA = Guid.NewGuid();
        var roomB = Guid.NewGuid();
        var record = Session(roomA, Guid.NewGuid(), Guid.NewGuid(), "a");
        await a.RegisterSessionAsync(record, TimeSpan.FromMinutes(1), CancellationToken.None);
        Assert.Contains(await b.GetRoomSessionsAsync(roomA, CancellationToken.None), item => item.SessionId == record.SessionId);
        Assert.Empty(await b.GetRoomSessionsAsync(roomB, CancellationToken.None));
    }

    [Fact]
    public async Task Reivindicacao_de_vaga_e_atomica_e_usa_piso_minimo_quando_a_janela_original_e_curta()
    {
        var store = new VoiceBackplaneStore();
        var a = new InMemoryVoiceRealtimeBackplane(store);
        var b = new InMemoryVoiceRealtimeBackplane(store);
        var roomId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        await a.RegisterSessionAsync(Session(roomId, sessionId, userId, "a"), TimeSpan.FromSeconds(1), CancellationToken.None);
        var lingering = await a.MarkSessionLingeringAsync(roomId, sessionId, "a", 0, TimeSpan.FromMilliseconds(100), CancellationToken.None);
        Assert.NotNull(lingering);
        var claims = await Task.WhenAll(
            a.TryClaimLingeringSessionAsync(roomId, sessionId, userId, TimeSpan.FromSeconds(45), CancellationToken.None),
            b.TryClaimLingeringSessionAsync(roomId, sessionId, userId, TimeSpan.FromSeconds(45), CancellationToken.None));
        Assert.Equal(1, claims.Count(claim => claim is not null));
        // A janela original de linger (100ms) já passou, mas a reivindicação
        // usa um piso mínimo (VoiceBackplaneStore.MinimumClaimGraceMs) — sem
        // ele a vaga expirava do armazenamento antes do handshake do
        // WebSocket ter qualquer chance real de chegar a
        // TryTransferSessionAsync (bug real corrigido: peer_left espúrio
        // numa retomada que ia terminar de se conectar segundos depois).
        await Task.Delay(180);
        var stillClaimed = await a.GetSessionAsync(roomId, sessionId, CancellationToken.None);
        Assert.NotNull(stillClaimed);
        Assert.Equal("claimed", stillClaimed!.State);
    }

    [Fact]
    public async Task Retomada_explicitamente_reivindica_sessao_ainda_active_sem_trocar_id()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane();
        var roomId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        await backplane.RegisterSessionAsync(Session(roomId, sessionId, userId, "old"), TimeSpan.FromMinutes(1), CancellationToken.None);

        var claimed = await backplane.TryClaimSessionForReconnectAsync(roomId, sessionId, userId, TimeSpan.FromSeconds(45), CancellationToken.None);

        Assert.NotNull(claimed);
        Assert.Equal(sessionId, claimed!.SessionId);
        Assert.Equal("claimed", claimed.State);
        Assert.Equal(1, claimed.Generation);
        Assert.Null(await backplane.TryClaimSessionForReconnectAsync(roomId, sessionId, userId, TimeSpan.FromSeconds(45), CancellationToken.None));
    }

    [Fact]
    public async Task Sessao_reivindicada_volta_a_active_e_renova_com_a_nova_geracao()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane();
        var roomId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        await backplane.RegisterSessionAsync(Session(roomId, sessionId, userId, "old"), TimeSpan.FromMinutes(1), CancellationToken.None);
        await backplane.MarkSessionLingeringAsync(roomId, sessionId, "old", 0, TimeSpan.FromSeconds(5), CancellationToken.None);
        var claimed = await backplane.TryClaimLingeringSessionAsync(roomId, sessionId, userId, TimeSpan.FromSeconds(5), CancellationToken.None);
        Assert.NotNull(claimed);
        var active = await backplane.TryTransferSessionAsync(roomId, sessionId, "old", claimed!.Generation, "new", TimeSpan.FromSeconds(30), CancellationToken.None);
        Assert.NotNull(active);
        Assert.Equal("active", active!.State);
        Assert.True(await backplane.RenewSessionAsync(roomId, sessionId, "new", active.Generation, TimeSpan.FromSeconds(30), CancellationToken.None));
        Assert.False(await backplane.RenewSessionAsync(roomId, sessionId, "old", 0, TimeSpan.FromSeconds(30), CancellationToken.None));
    }

    [Fact]
    public async Task Atualizacao_atrasada_de_presenca_nao_sobrescreve_transferencia()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane();
        var roomId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        await backplane.RegisterSessionAsync(Session(roomId, sessionId, userId, "old"), TimeSpan.FromMinutes(1), CancellationToken.None);
        await backplane.MarkSessionLingeringAsync(roomId, sessionId, "old", 0, TimeSpan.FromSeconds(5), CancellationToken.None);
        var claimed = await backplane.TryClaimLingeringSessionAsync(roomId, sessionId, userId, TimeSpan.FromSeconds(5), CancellationToken.None);
        var active = await backplane.TryTransferSessionAsync(roomId, sessionId, "old", claimed!.Generation, "new", TimeSpan.FromSeconds(30), CancellationToken.None);
        Assert.False(await backplane.UpdateSessionPresenceAsync(roomId, sessionId, "old", 0, true, true, true, true, true, TimeSpan.FromSeconds(30), CancellationToken.None));
        var current = await backplane.GetSessionAsync(roomId, sessionId, CancellationToken.None);
        Assert.Equal("new", current!.InstanceId);
        Assert.False(current.Muted);
        Assert.Equal(active!.Generation, current.Generation);
    }

    [Fact]
    public async Task Fechar_sala_limpa_snapshot_sem_precisar_saber_o_condutor()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane();
        var roomId = Guid.NewGuid();
        var conductor = Guid.NewGuid();
        var outcome = await backplane.TryApplySyncStateAsync(roomId, new SyncStateWrite(conductor, "epoch-1", 1, true, "{}"), TimeSpan.FromMinutes(10), CancellationToken.None);
        Assert.True(outcome.Accepted);
        await backplane.ClearRoomSyncSnapshotAsync(roomId, CancellationToken.None);
        Assert.Null(await backplane.GetSyncSnapshotAsync(roomId, CancellationToken.None));
    }

    [Fact]
    public async Task Geracao_da_sala_e_monotonica_e_isolada()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane();
        var roomA = Guid.NewGuid();
        var roomB = Guid.NewGuid();
        Assert.Equal(1, await backplane.NextRoomGenerationAsync(roomA, CancellationToken.None));
        Assert.Equal(2, await backplane.NextRoomGenerationAsync(roomA, CancellationToken.None));
        Assert.Equal(1, await backplane.NextRoomGenerationAsync(roomB, CancellationToken.None));
    }

    [Fact]
    public void Backplane_em_memoria_e_saudavel_e_opcional()
    {
        var backplane = new InMemoryVoiceRealtimeBackplane();
        Assert.True(backplane.IsHealthy);
        Assert.False(backplane.IsRequired);
    }

    [Theory]
    [InlineData("redis://default:p%40ss@redis.railway.internal:6379/2", false, "default", "p@ss", 2)]
    [InlineData("rediss://user:secret@example.redis.cloud:6380", true, "user", "secret", null)]
    public void Redis_url_de_provedor_e_convertida_sem_perder_credenciais(string url, bool tls, string user, string password, int? database)
    {
        var options = RedisVoiceRealtimeBackplane.ParseConnectionOptions(url);
        Assert.Equal(tls, options.Ssl);
        Assert.Equal(user, options.User);
        Assert.Equal(password, options.Password);
        Assert.Equal(database, options.DefaultDatabase);
        Assert.Single(options.EndPoints);
    }

    [Fact]
    public void Formato_nativo_do_stackexchange_redis_continua_aceito()
    {
        var options = RedisVoiceRealtimeBackplane.ParseConnectionOptions("localhost:6379,password=secret,defaultDatabase=3");
        Assert.Equal("secret", options.Password);
        Assert.Equal(3, options.DefaultDatabase);
        Assert.Single(options.EndPoints);
    }

    [Fact(Skip = "Requer REDIS_URL_TEST apontando para um Redis descartável; execute manualmente no ambiente de integração.")]
    public void Redis_real_conecta_e_reporta_saude()
    {
        var redisUrl = Environment.GetEnvironmentVariable("REDIS_URL_TEST")!;
        using var backplane = new RedisVoiceRealtimeBackplane(redisUrl, NullLogger<RedisVoiceRealtimeBackplane>.Instance, true);
        Assert.True(backplane.IsHealthy);
    }
}

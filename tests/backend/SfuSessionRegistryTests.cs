using System.Text.Json;
using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public sealed class SfuSessionRegistryTests
{
    private static JsonElement Json(string raw) => JsonDocument.Parse(raw).RootElement.Clone();
    private static readonly JsonElement Published = Json("""{"tracks":[{"location":"local","trackName":"screen-video"}]}""");
    private static readonly JsonElement Subscribe = Json("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video"}]}""");

    [Fact]
    public async Task Permite_assinar_track_publicada_na_mesma_sala()
    {
        var registry = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane());
        var room = Guid.NewGuid();
        var publisher = Guid.NewGuid();
        var viewer = Guid.NewGuid();
        await registry.RegisterAsync("publisher-session", room, publisher, CancellationToken.None);
        await registry.RegisterAsync("viewer-session", room, viewer, CancellationToken.None);
        await registry.RegisterPublishedTracksAsync("publisher-session", Published, CancellationToken.None);

        var result = await registry.ValidateTrackRequestAsync("viewer-session", room, viewer, Subscribe, CancellationToken.None);

        Assert.True(result.Valid, result.Error);
    }

    [Fact]
    public async Task Bloqueia_track_de_outra_sala()
    {
        var registry = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane());
        var publisher = Guid.NewGuid();
        var viewer = Guid.NewGuid();
        await registry.RegisterAsync("publisher-session", Guid.NewGuid(), publisher, CancellationToken.None);
        var viewerRoom = Guid.NewGuid();
        await registry.RegisterAsync("viewer-session", viewerRoom, viewer, CancellationToken.None);
        await registry.RegisterPublishedTracksAsync("publisher-session", Published, CancellationToken.None);

        var result = await registry.ValidateTrackRequestAsync("viewer-session", viewerRoom, viewer, Subscribe, CancellationToken.None);

        Assert.False(result.Valid);
        Assert.Equal(SfuSessionRegistry.RemoteTrackUnavailableCode, result.Code);
    }

    // ARQ-08 / regressão do "ao vivo sem imagem depois do deploy": o registro
    // era um dicionário do processo. Uma registry NOVA (outro processo, mesmo
    // backplane — Redis em produção) precisa continuar conhecendo a sessão de
    // quem publica e as tracks dela.
    [Fact]
    public async Task Registro_sobrevive_a_um_processo_novo_que_compartilha_o_backplane()
    {
        var store = new VoiceBackplaneStore();
        var before = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane(store));
        var room = Guid.NewGuid();
        var publisher = Guid.NewGuid();
        var viewer = Guid.NewGuid();
        await before.RegisterAsync("publisher-session", room, publisher, CancellationToken.None);
        await before.RegisterAsync("viewer-session", room, viewer, CancellationToken.None);
        await before.RegisterPublishedTracksAsync("publisher-session", Published, CancellationToken.None);

        var after = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane(store));

        Assert.True(await after.OwnsAsync("publisher-session", room, publisher, CancellationToken.None));
        Assert.True((await after.ValidateTrackRequestAsync("viewer-session", room, viewer, Subscribe, CancellationToken.None)).Valid);
    }

    [Fact]
    public async Task Sessao_desconhecida_devolve_codigo_tipado_de_sessao_invalida()
    {
        var registry = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane());
        var result = await registry.ValidateTrackRequestAsync("nunca-registrada", Guid.NewGuid(), Guid.NewGuid(), Published, CancellationToken.None);
        Assert.False(result.Valid);
        Assert.Equal(SfuSessionRegistry.SessionInvalidCode, result.Code);
        Assert.Equal("Sessão SFU inválida.", result.Error);
    }

    // Troca de camada do simulcast (tracks/update): só assinatura existente (remota, com mid) a uma track da sala.
    [Theory]
    [InlineData("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video","mid":"3","simulcast":{"preferredRid":"h","priorityOrdering":"none","ridNotAvailable":"asciibetical"}}]}""", true)]
    [InlineData("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video","simulcast":{"preferredRid":"h"}}]}""", false)]
    [InlineData("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video","mid":3,"simulcast":{"preferredRid":"h"}}]}""", false)]
    [InlineData("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video","mid":"3","simulcast":{"preferredRid":""}}]}""", false)]
    [InlineData("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video","mid":"3","simulcast":"h"}]}""", false)]
    [InlineData("""{"tracks":[{"location":"local","trackName":"screen-video","mid":"3"}]}""", false)]
    [InlineData("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"outra-track","mid":"3","simulcast":{"preferredRid":"h"}}]}""", false)]
    public async Task Troca_de_camada_valida_so_assinatura_remota_com_mid_e_rid(string body, bool valid)
    {
        var registry = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane());
        var room = Guid.NewGuid();
        var viewer = Guid.NewGuid();
        await registry.RegisterAsync("publisher-session", room, Guid.NewGuid(), CancellationToken.None);
        await registry.RegisterAsync("viewer-session", room, viewer, CancellationToken.None);
        await registry.RegisterPublishedTracksAsync("publisher-session", Published, CancellationToken.None);

        var result = await registry.ValidateTrackUpdateAsync("viewer-session", room, viewer, Json(body), CancellationToken.None);

        Assert.Equal(valid, result.Valid);
        if (!valid) Assert.NotEqual(SfuSessionRegistry.SessionInvalidCode, result.Code);
    }

    [Fact]
    public async Task Troca_de_camada_na_sessao_de_outra_pessoa_e_recusada()
    {
        var registry = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane());
        var room = Guid.NewGuid();
        await registry.RegisterAsync("publisher-session", room, Guid.NewGuid(), CancellationToken.None);
        await registry.RegisterAsync("viewer-session", room, Guid.NewGuid(), CancellationToken.None);
        await registry.RegisterPublishedTracksAsync("publisher-session", Published, CancellationToken.None);
        var body = Json("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video","mid":"3","simulcast":{"preferredRid":"h"}}]}""");

        var result = await registry.ValidateTrackUpdateAsync("viewer-session", room, Guid.NewGuid(), body, CancellationToken.None);

        Assert.False(result.Valid);
        Assert.Equal(SfuSessionRegistry.SessionInvalidCode, result.Code);
    }

    /// Relógio manual: os testes de TTL avançam o tempo em vez de esperar (sem Task.Delay, determinísticos).
    private sealed class ManualTime : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = new(2026, 11, 1, 12, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
        public void Advance(TimeSpan by) => Now += by;
    }

    // Quem transmite não fala com o backend enquanto a mídia flui: só os
    // espectadores assinando mantêm o registro dele vivo.
    [Fact]
    public async Task Assinatura_de_espectador_renova_o_registro_de_quem_publica()
    {
        var time = new ManualTime();
        var backplane = new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore(time));
        var registry = new SfuSessionRegistry(backplane) { TtlOverrideForTests = TimeSpan.FromMinutes(10) };
        var room = Guid.NewGuid();
        var publisher = Guid.NewGuid();
        var viewer = Guid.NewGuid();
        await registry.RegisterAsync("publisher-session", room, publisher, CancellationToken.None);
        await registry.RegisterPublishedTracksAsync("publisher-session", Published, CancellationToken.None);

        for (var i = 0; i < 4; i++)
        {
            time.Advance(TimeSpan.FromMinutes(6)); // 24 min no total, mais que o dobro do TTL
            await registry.RegisterAsync($"viewer-{i}", room, viewer, CancellationToken.None);
            Assert.True((await registry.ValidateTrackRequestAsync($"viewer-{i}", room, viewer, Subscribe, CancellationToken.None)).Valid);
        }

        Assert.NotNull(await backplane.TouchSfuSessionAsync("publisher-session", room, TimeSpan.FromMinutes(10), CancellationToken.None));
    }

    [Fact]
    public async Task Registro_sem_uso_expira_pelo_TTL()
    {
        var time = new ManualTime();
        var registry = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore(time))) { TtlOverrideForTests = TimeSpan.FromMinutes(10) };
        var room = Guid.NewGuid();
        var owner = Guid.NewGuid();
        await registry.RegisterAsync("short-session", room, owner, CancellationToken.None);
        time.Advance(TimeSpan.FromMinutes(11));
        Assert.False(await registry.OwnsAsync("short-session", room, owner, CancellationToken.None));
    }

    // S4: a renovação confere a sala ANTES de renovar — consultar a sessão de outra sala
    // não pode mantê-la viva.
    [Fact]
    public async Task Consulta_de_outra_sala_nao_renova_nem_devolve_o_registro()
    {
        var time = new ManualTime();
        var backplane = new InMemoryVoiceRealtimeBackplane(new VoiceBackplaneStore(time));
        var room = Guid.NewGuid();
        await backplane.RegisterSfuSessionAsync(new SfuSessionRecord("s-1", room, Guid.NewGuid(), []), TimeSpan.FromMinutes(10), CancellationToken.None);

        time.Advance(TimeSpan.FromMinutes(8));
        Assert.Null(await backplane.TouchSfuSessionAsync("s-1", Guid.NewGuid(), TimeSpan.FromMinutes(10), CancellationToken.None));
        time.Advance(TimeSpan.FromMinutes(3)); // 11 min desde o registro: só a consulta da outra sala aconteceu no meio
        Assert.Null(await backplane.TouchSfuSessionAsync("s-1", room, TimeSpan.FromMinutes(10), CancellationToken.None));
    }

    // S4: fechar a sessão (DELETE do dono) apaga o registro na hora, não só no TTL.
    [Fact]
    public async Task Dono_fechando_a_sessao_apaga_o_registro()
    {
        var registry = new SfuSessionRegistry(new InMemoryVoiceRealtimeBackplane());
        var room = Guid.NewGuid();
        var owner = Guid.NewGuid();
        await registry.RegisterAsync("s-close", room, owner, CancellationToken.None);

        Assert.False(await registry.RemoveAsync("s-close", room, Guid.NewGuid(), CancellationToken.None), "só o dono fecha");
        Assert.True(await registry.RemoveAsync("s-close", room, owner, CancellationToken.None));
        Assert.False(await registry.OwnsAsync("s-close", room, owner, CancellationToken.None));
    }
}

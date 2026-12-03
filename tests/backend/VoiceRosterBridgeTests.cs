using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

public class VoiceRosterBridgeTests
{
    private static AppUser Usuario(string nome = "Fulano") =>
        new(Guid.NewGuid(), nome, $"{nome.ToLowerInvariant()}@exemplo.com", "member", "approved", DateTimeOffset.UtcNow);

    private static VoicePresence Presenca(Guid channelId, Guid userId, Guid sessionId, string displayName = "Fulano") =>
        new(channelId, userId, displayName, 0, false, false, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow, null, "#68806e", false, false, false, sessionId);

    private static async Task WaitUntilAsync(Func<bool> predicate, int timeoutMs = 2000)
    {
        var deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (!predicate() && DateTime.UtcNow < deadline) await Task.Delay(10);
        Assert.True(predicate(), "estado esperado não apareceu dentro do prazo");
    }

    // Regressão do bug real corrigido nesta rodada: a versão anterior disparava
    // um Task.Run INDEPENDENTE por evento de RosterChanged — sem nenhuma
    // relação de ordem entre eles. Aqui simulamos exatamente essa condição de
    // corrida: o evento "Joined" (mais antigo) tem uma resolução de membros
    // deliberadamente LENTA, e o "Left" seguinte (mais novo) é instantâneo. Com
    // um único consumidor FIFO, mesmo assim "Joined" deve ser entregue ANTES de
    // "Left" — nunca o contrário.
    [Fact]
    public async Task Entrega_preserva_a_ordem_mesmo_quando_o_evento_mais_antigo_resolve_mais_devagar()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var channelId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var delivered = new List<string>();

        using var bridge = new VoiceRosterBridge(
            registry,
            async (id, ct) =>
            {
                // "Joined" (primeiro evento) demora mais para resolver os
                // membros do servidor do que o "Left" que vem logo depois —
                // o bug antigo entregaria "Left" primeiro.
                if (delivered.Count == 0) await Task.Delay(150, ct);
                return new[] { userId };
            },
            (userIds, type, payload) => { lock (delivered) delivered.Add((string)payload!.GetType().GetProperty("kind")!.GetValue(payload)!); return Task.CompletedTask; });

        Assert.True(bridge.Test_Enqueue(new VoiceRosterChange(VoiceRosterChangeKind.Joined, Presenca(channelId, userId, sessionId), 1)));
        await Task.Delay(20); // garante que o primeiro evento já começou a resolver (e está "preso" no delay) antes do segundo chegar
        Assert.True(bridge.Test_Enqueue(new VoiceRosterChange(VoiceRosterChangeKind.Left, Presenca(channelId, userId, sessionId), 2)));

        await WaitUntilAsync(() => delivered.Count == 2, timeoutMs: 3000);
        Assert.Equal(new[] { "joined", "left" }, delivered);
    }

    [Fact]
    public async Task Uma_falha_na_resolucao_de_membros_nao_trava_os_proximos_eventos()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var channelId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var delivered = new List<string>();
        var errors = new List<Exception>();
        var attempts = 0;

        using var bridge = new VoiceRosterBridge(
            registry,
            (id, ct) => Interlocked.Increment(ref attempts) == 1
                ? throw new InvalidOperationException("falha simulada na primeira resolução")
                : Task.FromResult<IReadOnlyList<Guid>>(new[] { userId }),
            (userIds, type, payload) => { lock (delivered) delivered.Add((string)payload!.GetType().GetProperty("kind")!.GetValue(payload)!); return Task.CompletedTask; },
            error => { lock (errors) errors.Add(error); });

        Assert.True(bridge.Test_Enqueue(new VoiceRosterChange(VoiceRosterChangeKind.Joined, Presenca(channelId, userId, sessionId), 1)));
        Assert.True(bridge.Test_Enqueue(new VoiceRosterChange(VoiceRosterChangeKind.Updated, Presenca(channelId, userId, sessionId), 2)));

        await WaitUntilAsync(() => delivered.Count == 1, timeoutMs: 3000);
        Assert.Equal(new[] { "updated" }, delivered);
        await WaitUntilAsync(() => errors.Count == 1, timeoutMs: 3000);
    }

    [Fact]
    public void BuildVoiceMemberPayload_carrega_sessionId_e_oculta_Guid_Empty()
    {
        var channelId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var comSessao = (dynamic)VoiceRosterBridge.BuildVoiceMemberPayload(Presenca(channelId, userId, sessionId));
        Assert.Equal(sessionId.ToString(), (string)comSessao.sessionId);

        var semSessao = (dynamic)VoiceRosterBridge.BuildVoiceMemberPayload(Presenca(channelId, userId, Guid.Empty));
        Assert.Null((string?)semSessao.sessionId);
    }

    [Fact]
    public async Task Payload_empurrado_ao_hub_carrega_revision_monotonica_por_canal()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var channelId = Guid.NewGuid();
        var user = Usuario();
        var revisions = new List<long>();
        using var bridge = new VoiceRosterBridge(
            registry,
            (id, ct) => Task.FromResult<IReadOnlyList<Guid>>(new[] { user.Id }),
            (userIds, type, payload) => { lock (revisions) revisions.Add((long)payload!.GetType().GetProperty("revision")!.GetValue(payload)!); return Task.CompletedTask; });

        Assert.True(bridge.Test_Enqueue(new VoiceRosterChange(VoiceRosterChangeKind.Joined, Presenca(channelId, user.Id, Guid.NewGuid()), 1)));
        Assert.True(bridge.Test_Enqueue(new VoiceRosterChange(VoiceRosterChangeKind.Updated, Presenca(channelId, user.Id, Guid.NewGuid()), 2)));
        Assert.True(bridge.Test_Enqueue(new VoiceRosterChange(VoiceRosterChangeKind.Left, Presenca(channelId, user.Id, Guid.NewGuid()), 3)));

        await WaitUntilAsync(() => revisions.Count == 3, timeoutMs: 3000);
        Assert.Equal(new long[] { 1, 2, 3 }, revisions);
    }

    // Sem a época, um cliente que já tinha visto a revisão 40 antes do deploy
    // descartava os Joined/Left novos (revisão 1, 2…) do processo novo.
    [Fact]
    public async Task Payload_empurrado_ao_hub_carrega_a_epoca_do_roster()
    {
        var registry = new VoiceSignalingRegistry(NullLogger<VoiceSignalingRegistry>.Instance);
        var channelId = Guid.NewGuid();
        var user = Usuario();
        var epochs = new List<string>();
        using var bridge = new VoiceRosterBridge(
            registry,
            (id, ct) => Task.FromResult<IReadOnlyList<Guid>>(new[] { user.Id }),
            (userIds, type, payload) => { lock (epochs) epochs.Add((string)payload!.GetType().GetProperty("rosterEpoch")!.GetValue(payload)!); return Task.CompletedTask; });

        Assert.True(bridge.Test_Enqueue(new VoiceRosterChange(VoiceRosterChangeKind.Joined, Presenca(channelId, user.Id, Guid.NewGuid()), 1, registry.RosterEpoch)));

        await WaitUntilAsync(() => epochs.Count == 1, timeoutMs: 3000);
        Assert.Equal(registry.RosterEpoch, epochs.Single());
    }
}

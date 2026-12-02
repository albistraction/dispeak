using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public class SignalingMetricsTests
{
    [Fact]
    public void Increment_soma_por_evento_e_snapshot_e_ordenado()
    {
        var metrics = new SignalingMetrics();
        metrics.Increment(SignalingMetrics.Events.LingerStarted);
        metrics.Increment(SignalingMetrics.Events.Joined);
        metrics.Increment(SignalingMetrics.Events.Joined, 2);

        Assert.Equal(3, metrics.Get(SignalingMetrics.Events.Joined));
        Assert.Equal(0, metrics.Get(SignalingMetrics.Events.SessionLost));
        Assert.Equal(new[] { "joined", "linger_started" }, metrics.Snapshot().Keys);
    }

    [Fact]
    public void Delta_so_traz_o_que_cresceu_desde_o_retrato_anterior()
    {
        var metrics = new SignalingMetrics();
        metrics.Increment(SignalingMetrics.Events.Joined);
        var before = metrics.Snapshot();
        metrics.Increment(SignalingMetrics.Events.Joined);
        metrics.Increment(SignalingMetrics.Events.ResumeExpired);

        var delta = SignalingMetrics.Delta(before, metrics.Snapshot());

        Assert.Equal(1, delta["joined"]);
        Assert.Equal(1, delta["resume_expired"]);
        Assert.Equal(2, delta.Count);
        Assert.Empty(SignalingMetrics.Delta(metrics.Snapshot(), metrics.Snapshot()));
    }

    [Fact]
    public async Task Retrato_de_saude_vazio_numa_instancia_sem_sessoes()
    {
        var registry = new VoiceSignalingRegistry(Microsoft.Extensions.Logging.Abstractions.NullLogger<VoiceSignalingRegistry>.Instance);
        var health = await registry.HealthSnapshotAsync(CancellationToken.None);

        Assert.Equal(0, health.OpenSessions);
        Assert.Equal(0, health.LingeringSessions);
        Assert.Equal(0, health.SuspectGhostScreens);
        Assert.Empty(health.Sessions);
        Assert.False(health.Draining);
    }
}

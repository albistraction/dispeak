using System.Text.Json;
using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public sealed class SfuSessionRegistryTests
{
    [Fact]
    public void Permite_assinar_track_publicada_na_mesma_sala()
    {
        var registry = new SfuSessionRegistry();
        var room = Guid.NewGuid();
        var publisher = Guid.NewGuid();
        var viewer = Guid.NewGuid();
        registry.Register("publisher-session", room, publisher);
        registry.Register("viewer-session", room, viewer);
        using var published = JsonDocument.Parse("""{"tracks":[{"location":"local","trackName":"screen-video"}]}""");
        registry.RegisterPublishedTracks("publisher-session", published.RootElement);
        using var subscribe = JsonDocument.Parse("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video"}]}""");

        var valid = registry.ValidateTrackRequest("viewer-session", room, viewer, subscribe.RootElement, out var error);

        Assert.True(valid, error);
    }

    [Fact]
    public void Bloqueia_track_de_outra_sala()
    {
        var registry = new SfuSessionRegistry();
        var publisher = Guid.NewGuid();
        var viewer = Guid.NewGuid();
        registry.Register("publisher-session", Guid.NewGuid(), publisher);
        var viewerRoom = Guid.NewGuid();
        registry.Register("viewer-session", viewerRoom, viewer);
        using var published = JsonDocument.Parse("""{"tracks":[{"location":"local","trackName":"screen-video"}]}""");
        registry.RegisterPublishedTracks("publisher-session", published.RootElement);
        using var subscribe = JsonDocument.Parse("""{"tracks":[{"location":"remote","sessionId":"publisher-session","trackName":"screen-video"}]}""");

        var valid = registry.ValidateTrackRequest("viewer-session", viewerRoom, viewer, subscribe.RootElement, out _);

        Assert.False(valid);
    }
}

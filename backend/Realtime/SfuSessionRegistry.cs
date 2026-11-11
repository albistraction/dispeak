using System.Text.Json;

namespace Circulo.Api;

/// <summary>
/// Autoriza o proxy SFU. Sessões e tracks são opacas para o cliente, mas só o
/// dono pode mutar sua sessão e só tracks publicados na mesma sala podem ser
/// assinados.
///
/// ARQ-08: o estado vive no <see cref="IVoiceRealtimeBackplane"/> com TTL, não
/// num dicionário do processo. Antes, um restart/deploy esquecia todas as
/// sessões enquanto a PeerConnection de quem transmitia seguia viva no PoP da
/// Cloudflare: quem assistia recebia "Track remota indisponível" e quem
/// transmitia, "Sessão SFU inválida", sem ninguém se recuperar. Com
/// <c>REDIS_URL</c> o registro sobrevive ao restart e é visto por todas as
/// réplicas; sem Redis, o backplane em memória mantém o comportamento de
/// instância única (e o cliente se recupera pelos códigos de erro abaixo).
/// </summary>
public sealed class SfuSessionRegistry(IVoiceRealtimeBackplane backplane)
{
    /// Mesma janela da poda antiga (6 h), mas renovada a cada uso: qualquer
    /// operação do dono e qualquer assinatura de um espectador às tracks dele.
    private static readonly TimeSpan DefaultTtl = TimeSpan.FromHours(6);
    internal TimeSpan TtlOverrideForTests { private get; set; } = TimeSpan.Zero;
    private TimeSpan Ttl => TtlOverrideForTests > TimeSpan.Zero ? TtlOverrideForTests : DefaultTtl;

    /// Códigos estáveis no corpo do 400 (`{ message, code }`): o cliente
    /// decide a recuperação por eles, não pelo texto pt-BR.
    public const string SessionInvalidCode = "sfu_session_invalid";
    public const string RemoteTrackUnavailableCode = "sfu_track_unavailable";
    public const string InvalidRequestCode = "sfu_request_invalid";

    public sealed record ValidationResult(bool Valid, string Error, string Code)
    {
        public static readonly ValidationResult Ok = new(true, "", "");
    }

    public Task RegisterAsync(string sessionId, Guid roomId, Guid userId, CancellationToken cancellationToken) =>
        backplane.RegisterSfuSessionAsync(new SfuSessionRecord(sessionId, roomId, userId, []), Ttl, cancellationToken);

    public async Task<bool> OwnsAsync(string sessionId, Guid roomId, Guid userId, CancellationToken cancellationToken) =>
        await backplane.TouchSfuSessionAsync(sessionId, roomId, Ttl, cancellationToken) is { } session && session.UserId == userId;

    /// A sessão do Cloudflare foi fechada pelo dono (CloudflareSfuSession.close): apaga o registro
    /// em vez de deixá-lo vivo até o TTL. Só o dono, na própria sala.
    public async Task<bool> RemoveAsync(string sessionId, Guid roomId, Guid userId, CancellationToken cancellationToken)
    {
        if (!await OwnsAsync(sessionId, roomId, userId, cancellationToken)) return false;
        await backplane.RemoveSfuSessionAsync(sessionId, cancellationToken);
        return true;
    }

    public async Task<ValidationResult> ValidateTrackRequestAsync(string ownerSessionId, Guid roomId, Guid userId, JsonElement body, CancellationToken cancellationToken)
    {
        if (!await OwnsAsync(ownerSessionId, roomId, userId, cancellationToken)) return new(false, "Sessão SFU inválida.", SessionInvalidCode);
        if (!body.TryGetProperty("tracks", out var tracks) || tracks.ValueKind != JsonValueKind.Array || tracks.GetArrayLength() is < 1 or > 16)
            return new(false, "Lista de tracks inválida.", InvalidRequestCode);

        var publishers = new Dictionary<string, SfuSessionRecord?>(StringComparer.Ordinal);
        foreach (var track in tracks.EnumerateArray())
        {
            var location = track.TryGetProperty("location", out var locationNode) ? locationNode.GetString() : null;
            var trackName = track.TryGetProperty("trackName", out var nameNode) ? nameNode.GetString() : null;
            if (trackName is null || trackName.Length is < 1 or > 160 || (location != "local" && location != "remote"))
                return new(false, "Descrição de track inválida.", InvalidRequestCode);
            if (location != "remote") continue;
            var remoteSessionId = track.TryGetProperty("sessionId", out var sessionNode) ? sessionNode.GetString() : null;
            if (remoteSessionId is null) return new(false, "Track remota indisponível nesta sala.", RemoteTrackUnavailableCode);
            // Ler o registro de quem publica também o renova: um espectador
            // assinando mantém viva a publicação, mesmo que quem transmite não
            // fale com o backend por horas (o envio de mídia não passa aqui).
            if (!publishers.TryGetValue(remoteSessionId, out var publisher))
                publishers[remoteSessionId] = publisher = await backplane.TouchSfuSessionAsync(remoteSessionId, roomId, Ttl, cancellationToken);
            if (publisher is null || !publisher.PublishedTracks.Contains(trackName, StringComparer.Ordinal))
                return new(false, "Track remota indisponível nesta sala.", RemoteTrackUnavailableCode);
        }
        return ValidationResult.Ok;
    }

    /// Troca de camada do simulcast numa assinatura existente (tracks/update): além das regras da
    /// assinatura (dono da sessão, track publicada na mesma sala), só tracks remotas com o `mid` do
    /// receptor e, se houver, um `simulcast.preferredRid` curto. Nada de publicar por este caminho.
    public async Task<ValidationResult> ValidateTrackUpdateAsync(string ownerSessionId, Guid roomId, Guid userId, JsonElement body, CancellationToken cancellationToken)
    {
        var validation = await ValidateTrackRequestAsync(ownerSessionId, roomId, userId, body, cancellationToken);
        if (!validation.Valid) return validation;
        foreach (var track in body.GetProperty("tracks").EnumerateArray())
        {
            var location = track.GetProperty("location").GetString();
            var mid = track.TryGetProperty("mid", out var midNode) && midNode.ValueKind == JsonValueKind.String ? midNode.GetString() : null;
            if (location != "remote" || mid is null || mid.Length is < 1 or > 16)
                return new(false, "Troca de camada inválida.", InvalidRequestCode);
            if (!track.TryGetProperty("simulcast", out var simulcast)) continue;
            var rid = simulcast.ValueKind == JsonValueKind.Object && simulcast.TryGetProperty("preferredRid", out var ridNode) && ridNode.ValueKind == JsonValueKind.String ? ridNode.GetString() : null;
            if (rid is null || rid.Length is < 1 or > 16)
                return new(false, "Troca de camada inválida.", InvalidRequestCode);
        }
        return ValidationResult.Ok;
    }

    public Task RegisterPublishedTracksAsync(string sessionId, JsonElement body, CancellationToken cancellationToken)
    {
        if (!body.TryGetProperty("tracks", out var tracks) || tracks.ValueKind != JsonValueKind.Array) return Task.CompletedTask;
        var names = tracks.EnumerateArray()
            .Where(track => track.TryGetProperty("location", out var location) && location.GetString() == "local")
            .Select(track => track.TryGetProperty("trackName", out var name) ? name.GetString() : null)
            .OfType<string>().Where(name => name.Length > 0).ToArray();
        return backplane.AddSfuPublishedTracksAsync(sessionId, names, Ttl, cancellationToken);
    }

    public Task RemovePublishedTracksAsync(string sessionId, JsonElement body, CancellationToken cancellationToken)
    {
        if (!body.TryGetProperty("tracks", out var tracks) || tracks.ValueKind != JsonValueKind.Array) return Task.CompletedTask;
        var names = tracks.EnumerateArray()
            .Select(track => track.TryGetProperty("trackName", out var name) ? name.GetString() : null)
            .OfType<string>().Where(name => name.Length > 0).ToArray();
        return backplane.RemoveSfuPublishedTracksAsync(sessionId, names, cancellationToken);
    }
}

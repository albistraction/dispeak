using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Serialization;
using StackExchange.Redis;

namespace Circulo.Api;

// Fase 2 (multi-instância): abstração de tudo que a sinalização de voz
// precisa compartilhar entre processos diferentes quando a API roda com mais
// de uma réplica atrás de um load balancer (Railway, por exemplo).
//
// NUNCA trafega mídia (áudio/vídeo/tela) — isso continua exclusivamente
// WebRTC P2P/TURN ou Cloudflare Realtime SFU. O que passa por aqui é: (1)
// relay do mesmo envelope de sinalização que já trafegava dentro de uma
// única instância (offer/answer/ice_candidate), (2) o roster global de quem
// está na sala e presença "quente", (3) tickets/retomada de sessão, (4) o
// snapshot autoritativo da sessão sincronizada.
//
// `InMemoryVoiceRealtimeBackplane` é o padrão em desenvolvimento/instância
// única (nenhuma variável de ambiente nova é obrigatória para rodar local) —
// e também o backplane usado pelos testes de integração cross-instância
// (duas `VoiceSignalingRegistry` diferentes compartilhando o mesmo
// `VoiceBackplaneStore`, sem precisar de um Redis de verdade).
// `RedisVoiceRealtimeBackplane` é usado em produção multi-instância quando
// `REDIS_URL` está configurada — ver Program.cs.

/// Versão do contrato de envelope trafegado pelo backplane — muda só se o
/// formato do envelope em si mudar de um jeito incompatível; instâncias
/// rodando versões diferentes descartam envelopes com versão desconhecida
/// (`HandleBackplaneEventAsync`) em vez de tentar interpretar campos que não existem.
public static class BackplaneContract
{
    public const int Version = 1;
}

/// Envelope tipado e versionado de TODO evento publicado no backplane
/// (sinalização offer/answer/ice_candidate, peer_joined, peer_left,
/// presence_state, transferência de sessão). `EventId` é único por
/// publicação (dedup — ver `EventDeduplicator`); `Generation` é o valor de
/// `VoiceSessionRecord.Generation`/geração da sala no momento da publicação,
/// usado por quem recebe para descartar eventos de uma geração já superada
/// quando fizer sentido (ex.: transferência de sessão).
public sealed record BackplaneEnvelope(
    int ContractVersion,
    string EventId,
    string EventType,
    string OriginInstanceId,
    Guid RoomId,
    Guid? TargetSessionId,
    Guid SessionId,
    long Generation,
    DateTimeOffset CreatedAt,
    JsonElement? Payload)
{
    public const int MaxPayloadJsonLength = 64_000; // SDP cabe folgado; um payload muito maior que isso é sinal de mensagem incompatível/hostil
}

/// Estado de uma sessão de voz no roster GLOBAL (todas as réplicas) — ver
/// `IVoiceRealtimeBackplane.RegisterSessionAsync`. `State` é `"active"`
/// (WebSocket aberto) ou `"lingering"` (caiu, dentro da janela de retomada).
/// `Generation` muda a cada transferência de instância bem-sucedida — usada
/// para remoção condicional (nunca um `TryRemove` cego por sessionId).
public sealed record VoiceSessionRecord(
    Guid RoomId,
    Guid SessionId,
    Guid UserId,
    string InstanceId,
    string DisplayName,
    string? AvatarUrl,
    string AccentColor,
    bool Muted,
    bool OutputMuted,
    bool ScreenSharing,
    bool SyncSession,
    bool SyncSessionConductor,
    DateTimeOffset JoinedAt,
    DateTimeOffset LastSeen,
    string State,
    DateTimeOffset ExpiresAt,
    long Generation,
    VoiceMediaAnnouncement? ScreenAnnouncement = null,
    VoiceMediaAnnouncement? CameraAnnouncement = null);

/// Anúncio atual de tela/webcam pelo SFU de uma sessão (último `sfu_media_state` ativo) — só identificadores
/// opacos que já passavam pelo backend e a flag de E2EE (ADR 0004); nunca SDP, chave ou mídia. É a fonte da verdade
/// que `signal_ready`/`peer_joined` entregam: limpa no `media_stop`, na presença sem tela, no linger e na remoção.
/// `SfuTracksJson` é o array de faixas já validado, guardado como texto (o `cjson` do Redis não distingue array vazio).
public sealed record VoiceMediaAnnouncement(string Kind, string StreamId, string SfuSessionId, string SfuTracksJson, bool E2ee);

/// Ticket opaco armazenado no backplane — permite que uma réplica diferente
/// da que emitiu o ticket o consuma (`TryConsumeTicketAsync` é atômico e de
/// uso único, tipo `GETDEL`). Nunca logado (o token em si já é a chave, não
/// um campo do valor).
/// `Platform` ("web" ou "desktop") alimenta a exclusividade cross-plataforma
/// em `VoiceSignalingRegistry.EvictOtherPlatformSessionsAsync` — default
/// "web" por compatibilidade com tickets antigos/serializados antes desta
/// mudança (nunca existiam com este campo).
public sealed record VoiceTicketRecord(Guid RoomId, Guid SessionId, bool IsResume, Guid UserId, string DisplayName, string? AvatarUrl, string AccentColor, DateTimeOffset ExpiresAt, string Platform = "web");

public sealed record SyncSnapshotRecord(Guid ConductorSessionId, string Epoch, long Revision, DateTimeOffset UpdatedAt, string? PayloadJson);

/// Uma escrita de `sync_state` pedindo para ser aplicada — ver
/// `IVoiceRealtimeBackplane.TryApplySyncStateAsync`, a única porta de
/// entrada para mudar o snapshot autoritativo (fonte única de verdade,
/// nunca "cache local prevalece sobre o backplane").
public sealed record SyncStateWrite(Guid SenderSessionId, string Epoch, long Revision, bool Active, string? PayloadJson);
public sealed record SyncStateApplyOutcome(bool Accepted, SyncSnapshotRecord? Snapshot);

/// Registro de autorização de uma sessão do Cloudflare Realtime SFU (ver
/// SfuSessionRegistry): de quem é, em que sala, e quais tracks ela publicou.
/// Só identificadores opacos — nunca SDP nem mídia. Vive no backplane com TTL
/// para sobreviver a restart/deploy (com Redis) e ser visto por todas as
/// réplicas (ARQ-08), em vez de num dicionário por processo.
public sealed record SfuSessionRecord(string SessionId, Guid RoomId, Guid UserId, IReadOnlyList<string> PublishedTracks);

public interface IVoiceRealtimeBackplane
{
    bool IsHealthy { get; }
    bool IsRequired { get; }

    // ---- Envelope / pub-sub genérico ----
    Task PublishEventAsync(BackplaneEnvelope envelope, CancellationToken cancellationToken);
    /// `onEvent` NUNCA deve lançar sem tratamento — o backplane observa
    /// qualquer exceção do callback (loga e segue), nunca deixa virar uma
    /// task rejeitada sem observação nem derruba a assinatura inteira.
    IDisposable SubscribeEvents(Func<BackplaneEnvelope, Task> onEvent);

    // ---- Roster global / presença ----
    Task RegisterSessionAsync(VoiceSessionRecord record, TimeSpan ttl, CancellationToken cancellationToken);
    Task<bool> RenewSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl, CancellationToken cancellationToken);
    Task<bool> UpdateSessionPresenceAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, bool muted, bool outputMuted, bool screenSharing, bool syncSession, bool syncSessionConductor, TimeSpan ttl, CancellationToken cancellationToken);
    /// Nome, foto e cor de quem trocou o perfil no meio da chamada. Vale em qualquer estado (vaga adormecida inclusive) e
    /// não renova o prazo da sessão: trocar a foto não é sinal de vida.
    Task<bool> UpdateSessionIdentityAsync(Guid roomId, Guid sessionId, string expectedInstanceId, string displayName, string? avatarUrl, string accentColor, CancellationToken cancellationToken);
    /// Também apaga os anúncios de tela/webcam e o `ScreenSharing`: a sala é avisada (`media_stop`) e quem retomar reanuncia.
    Task<VoiceSessionRecord?> MarkSessionLingeringAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl, CancellationToken cancellationToken);
    /// Grava (`announcement` não nulo) ou limpa o anúncio de `kind` ("screen"/"camera") da sessão ativa. A limpeza
    /// com `clearOnlyStreamId` só apaga se o anúncio guardado for daquele stream (a parada de um ID antigo não leva o atual).
    Task<bool> SetSessionMediaAnnouncementAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string kind, VoiceMediaAnnouncement? announcement, string? clearOnlyStreamId, TimeSpan ttl, CancellationToken cancellationToken);
    /// Remoção CONDICIONAL — só remove se `expectedInstanceId`/`expectedGeneration`
    /// ainda baterem (nunca um `TryRemove` cego: uma rotina antiga de limpeza
    /// não pode apagar uma sessão que já foi transferida/retomada por outra
    /// instância enquanto o timer dela corria).
    Task<bool> TryRemoveSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, CancellationToken cancellationToken);
    Task<VoiceSessionRecord?> GetSessionAsync(Guid roomId, Guid sessionId, CancellationToken cancellationToken);
    Task<IReadOnlyList<VoiceSessionRecord>> GetRoomSessionsAsync(Guid roomId, CancellationToken cancellationToken);
    /// Transferência atômica de posse entre instâncias (retomada em outra
    /// réplica) — só sucede se `expectedInstanceId`/`expectedGeneration`
    /// baterem; incrementa `Generation` e troca `InstanceId`/`State` para "active".
    Task<VoiceSessionRecord?> TryTransferSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string newInstanceId, TimeSpan ttl, CancellationToken cancellationToken);

    // ---- Tickets distribuídos ----
    Task StoreTicketAsync(string token, VoiceTicketRecord ticket, TimeSpan ttl, CancellationToken cancellationToken);
    /// Atômico e de uso único (tipo `GETDEL`) — a mesma chamada nunca pode
    /// devolver o mesmo ticket duas vezes, mesmo com duas réplicas chamando ao mesmo tempo.
    Task<VoiceTicketRecord?> TryConsumeTicketAsync(string token, CancellationToken cancellationToken);
    /// Reivindicação atômica de uma vaga adormecida (`state == "lingering"`,
    /// mesma sala/conta) — transiciona para "claimed" com um TTL próprio
    /// (nunca o TTL do ticket sozinho, sempre o menor entre o prazo restante
    /// da vaga e o do ticket) e devolve o registro atualizado, ou `null` se
    /// não havia vaga elegível.
    Task<VoiceSessionRecord?> TryClaimLingeringSessionAsync(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl, CancellationToken cancellationToken);
    /// Retomada iniciada pelo próprio cliente depois de observar a queda do
    /// WebSocket. Aceita `active` OU `lingering`: proxies podem entregar o
    /// 1006 ao navegador antes de o ReceiveAsync do servidor observar o FIN.
    /// A transição para `claimed` é atômica e preserva a mesma sessionId.
    Task<VoiceSessionRecord?> TryClaimSessionForReconnectAsync(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl, CancellationToken cancellationToken);

    // ---- Sessão sincronizada — fonte única de verdade ----
    Task<SyncStateApplyOutcome> TryApplySyncStateAsync(Guid roomId, SyncStateWrite write, TimeSpan ttl, CancellationToken cancellationToken);
    Task<SyncSnapshotRecord?> GetSyncSnapshotAsync(Guid roomId, CancellationToken cancellationToken);
    /// Chamado quando o condutor sai de vez (não uma queda temporária) —
    /// limpa o snapshot só se ele ainda pertencer a esse condutor, e publica
    /// o encerramento (chamador cuida do `PublishEventAsync`).
    Task<bool> ClearSyncSnapshotIfConductorAsync(Guid roomId, Guid conductorSessionId, CancellationToken cancellationToken);
    Task ClearRoomSyncSnapshotAsync(Guid roomId, CancellationToken cancellationToken);

    // ---- Geração da sala (compat local — ver limitação em unresolved.md) ----
    Task<long> NextRoomGenerationAsync(Guid roomId, CancellationToken cancellationToken);
    Task<long> CurrentRoomGenerationAsync(Guid roomId, CancellationToken cancellationToken);

    Task AnnounceInstanceEventAsync(string instanceId, string eventKind, CancellationToken cancellationToken);

    // ---- Autorização do proxy SFU (ver SfuSessionRegistry) ----
    Task RegisterSfuSessionAsync(SfuSessionRecord record, TimeSpan ttl, CancellationToken cancellationToken);
    /// Lê o registro e, só se existir E for da sala `roomId`, renova o TTL de forma atômica
    /// (uso = sessão viva). Sessão de outra sala não é renovada nem devolvida.
    Task<SfuSessionRecord?> TouchSfuSessionAsync(string sessionId, Guid roomId, TimeSpan ttl, CancellationToken cancellationToken);
    Task AddSfuPublishedTracksAsync(string sessionId, IReadOnlyCollection<string> trackNames, TimeSpan ttl, CancellationToken cancellationToken);
    Task RemoveSfuPublishedTracksAsync(string sessionId, IReadOnlyCollection<string> trackNames, CancellationToken cancellationToken);
    /// A sessão do Cloudflare foi encerrada pelo dono: apaga o registro e as tracks.
    Task RemoveSfuSessionAsync(string sessionId, CancellationToken cancellationToken);
}

/// Deduplicação por `eventId` com expiração — cada instância mantém a sua
/// própria (não é um estado compartilhado): o objetivo é só não processar o
/// MESMO evento duas vezes se o transporte reentregar (Redis Pub/Sub não
/// garante exactly-once). TTL curto (eventos são efêmeros por natureza) e
/// limite de tamanho como rede de segurança contra crescer sem fim.
public sealed class EventDeduplicator(TimeSpan ttl, int maxTracked = 4096)
{
    private readonly ConcurrentDictionary<string, DateTimeOffset> _seen = new();

    public bool TryMarkSeen(string eventId)
    {
        var now = DateTimeOffset.UtcNow;
        if (_seen.TryGetValue(eventId, out var expiresAt) && expiresAt > now) return false;
        _seen[eventId] = now.Add(ttl);
        if (_seen.Count > maxTracked)
            foreach (var stale in _seen.Where(entry => entry.Value <= now).Select(entry => entry.Key).ToArray())
                _seen.TryRemove(stale, out _);
        return true;
    }
}

/// Armazenamento compartilhável entre instâncias de
/// `InMemoryVoiceRealtimeBackplane` DENTRO DO MESMO PROCESSO. Em produção
/// cada processo recebe o seu próprio (dev/single-instance); em testes, DUAS
/// `VoiceSignalingRegistry` diferentes recebem backplanes que compartilham o
/// MESMO `VoiceBackplaneStore` — simula duas réplicas conectadas ao mesmo
/// Redis sem precisar de um servidor de verdade. Guarda roster, tickets,
/// vagas adormecidas, snapshot da sessão sincronizada (com histórico de
/// epochs aposentados, não só o último), geração da sala e o barramento de
/// pub/sub — o mesmo conjunto de responsabilidades que `RedisVoiceRealtimeBackplane`
/// implementa contra um Redis de verdade.
public sealed class VoiceBackplaneStore(TimeProvider? time = null)
{
    private sealed record Entry<T>(T Value, DateTimeOffset ExpiresAt);
    // Relógio injetável, usado só pelo registro SFU (testes de TTL determinísticos, sem Task.Delay).
    private readonly TimeProvider _time = time ?? TimeProvider.System;

    // Uma reivindicação de vaga adormecida (TryClaimLingeringSession) perto do
    // fim da janela original de linger sobrava quase zero tempo real de vida
    // no armazenamento (o teto era sempre min(resto do linger, TTL do
    // ticket) — nunca estendia além do prazo original) — a chave literalmente
    // expirava do dicionário ANTES do handshake do WebSocket (mais lento desde
    // a migração pro Railway) conseguir chegar a TryTransferSessionAsync, e
    // ninguém achava mais a reivindicação para completar a retomada. Este piso
    // é uma extensão pequena e DELIBERADA só nesse caso raro (reivindicar
    // tarde demais), nunca uma licença pra lingar indefinidamente — mesmo
    // valor de VoiceSignalingRegistry.ClaimHandshakeGraceSeconds (a folga que
    // o timer antigo de linger também passou a dar antes de desistir de vez).
    private const long MinimumClaimGraceMs = 15_000;
    private readonly ConcurrentDictionary<Guid, Entry<VoiceSessionRecord>> _sessions = new();
    private readonly ConcurrentDictionary<string, Entry<VoiceTicketRecord>> _tickets = new();
    private readonly ConcurrentDictionary<Guid, Entry<SyncSnapshotRecord>> _snapshots = new();
    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<string, long>> _epochHistory = new();
    private readonly ConcurrentDictionary<Guid, long> _epochSequence = new();
    private readonly ConcurrentDictionary<Guid, long> _roomGeneration = new();
    private readonly List<Func<BackplaneEnvelope, Task>> _subscribers = new();
    private readonly object _subGate = new();
    // Um lock por sala evita corrida entre TryApplySyncStateAsync/
    // TryClaimLingeringSessionAsync/TryTransferSessionAsync concorrentes na
    // MESMA sala — equivalente ao que o Lua script garante atomicamente no Redis.
    private readonly ConcurrentDictionary<Guid, object> _roomLocks = new();

    private object RoomLock(Guid roomId) => _roomLocks.GetOrAdd(roomId, _ => new object());

    public IDisposable Subscribe(Func<BackplaneEnvelope, Task> onEvent)
    {
        lock (_subGate) _subscribers.Add(onEvent);
        return new Unsubscriber(() => { lock (_subGate) _subscribers.Remove(onEvent); });
    }

    public async Task PublishAsync(BackplaneEnvelope envelope)
    {
        Func<BackplaneEnvelope, Task>[] snapshot;
        lock (_subGate) snapshot = _subscribers.ToArray();
        foreach (var subscriber in snapshot)
        {
            try { await subscriber(envelope); }
            catch { /* um assinante com bug nunca pode impedir os outros de receber, nem virar exceção não observada */ }
        }
    }

    public void RegisterSession(VoiceSessionRecord record, TimeSpan ttl)
    {
        var expiresAt = DateTimeOffset.UtcNow.Add(ttl);
        _sessions[record.SessionId] = new Entry<VoiceSessionRecord>(record with { ExpiresAt = expiresAt }, expiresAt);
    }

    public bool RenewSession(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl)
    {
        lock (RoomLock(sessionId))
        {
            if (!_sessions.TryGetValue(sessionId, out var entry) || entry.ExpiresAt <= DateTimeOffset.UtcNow) return false;
            var record = entry.Value;
            if (record.RoomId != roomId || record.InstanceId != expectedInstanceId || record.Generation != expectedGeneration || record.State != "active") return false;
            var expiresAt = DateTimeOffset.UtcNow.Add(ttl);
            _sessions[sessionId] = new Entry<VoiceSessionRecord>(record with { LastSeen = DateTimeOffset.UtcNow, ExpiresAt = expiresAt }, expiresAt);
            return true;
        }
    }

    public VoiceSessionRecord? GetSession(Guid sessionId)
    {
        if (_sessions.TryGetValue(sessionId, out var entry) && entry.ExpiresAt > DateTimeOffset.UtcNow) return entry.Value;
        return null;
    }

    public bool UpdateSessionIdentity(Guid roomId, Guid sessionId, string expectedInstanceId, string displayName, string? avatarUrl, string accentColor)
    {
        lock (RoomLock(sessionId))
        {
            if (!_sessions.TryGetValue(sessionId, out var entry) || entry.ExpiresAt <= DateTimeOffset.UtcNow) return false;
            if (entry.Value.RoomId != roomId || entry.Value.InstanceId != expectedInstanceId) return false;
            var updated = entry with { Value = entry.Value with { DisplayName = displayName, AvatarUrl = avatarUrl, AccentColor = accentColor } };
            return _sessions.TryUpdate(sessionId, updated, entry); // uma remoção concorrente vence: nunca ressuscita a sessão
        }
    }

    public IReadOnlyList<VoiceSessionRecord> GetRoomSessions(Guid roomId)
    {
        var now = DateTimeOffset.UtcNow;
        var expired = new List<Guid>();
        var result = new List<VoiceSessionRecord>();
        foreach (var (sessionId, entry) in _sessions)
        {
            if (entry.ExpiresAt <= now) { expired.Add(sessionId); continue; }
            if (entry.Value.RoomId == roomId) result.Add(entry.Value);
        }
        foreach (var sessionId in expired) _sessions.TryRemove(sessionId, out _);
        return result;
    }

    public bool TryRemoveSession(Guid sessionId, string expectedInstanceId, long expectedGeneration)
    {
        if (!_sessions.TryGetValue(sessionId, out var entry)) return false;
        if (entry.Value.InstanceId != expectedInstanceId || entry.Value.Generation != expectedGeneration) return false;
        return _sessions.TryRemove(new KeyValuePair<Guid, Entry<VoiceSessionRecord>>(sessionId, entry));
    }

    public VoiceSessionRecord? UpdateSessionState(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string expectedState, Func<VoiceSessionRecord, VoiceSessionRecord> mutate, TimeSpan ttl)
    {
        lock (RoomLock(sessionId)) // chave por sessionId aqui é suficiente (não é uma seção crítica de sala inteira)
        {
            if (!_sessions.TryGetValue(sessionId, out var entry) || entry.ExpiresAt <= DateTimeOffset.UtcNow) return null;
            var record = entry.Value;
            if (record.RoomId != roomId || record.InstanceId != expectedInstanceId || record.Generation != expectedGeneration || record.State != expectedState) return null;
            var expiresAt = DateTimeOffset.UtcNow.Add(ttl);
            var updated = mutate(record) with { ExpiresAt = expiresAt };
            _sessions[sessionId] = new Entry<VoiceSessionRecord>(updated, expiresAt);
            return updated;
        }
    }

    public VoiceSessionRecord? TryTransferSession(Guid sessionId, string expectedInstanceId, long expectedGeneration, string newInstanceId, TimeSpan ttl)
    {
        lock (RoomLock(sessionId))
        {
            if (!_sessions.TryGetValue(sessionId, out var entry) || entry.ExpiresAt <= DateTimeOffset.UtcNow) return null;
            if (entry.Value.InstanceId != expectedInstanceId || entry.Value.Generation != expectedGeneration || entry.Value.State != "claimed") return null;
            var expiresAt = DateTimeOffset.UtcNow.Add(ttl);
            var updated = entry.Value with { InstanceId = newInstanceId, Generation = entry.Value.Generation + 1, State = "active", LastSeen = DateTimeOffset.UtcNow, ExpiresAt = expiresAt };
            _sessions[sessionId] = new Entry<VoiceSessionRecord>(updated, expiresAt);
            return updated;
        }
    }

    public VoiceSessionRecord? TryClaimLingeringSession(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl)
    {
        lock (RoomLock(sessionId))
        {
            if (!_sessions.TryGetValue(sessionId, out var entry) || entry.ExpiresAt <= DateTimeOffset.UtcNow) return null;
            var record = entry.Value;
            if (record.RoomId != roomId || record.UserId != userId || record.State != "lingering") return null;
            // O teto efetivo é o MENOR entre o que já restava da vaga
            // adormecida e o ttl pedido (normalmente o TTL do ticket) —
            // mesma regra de VoiceSignalingRegistry, agora também aqui. Mas
            // nunca menos que MinimumClaimGraceMs (ver comentário na
            // constante): uma reivindicação bem no fim da janela original
            // ainda ganha uma folga mínima real para o handshake terminar.
            var cappedExpiresAt = entry.ExpiresAt < DateTimeOffset.UtcNow.Add(ttl) ? entry.ExpiresAt : DateTimeOffset.UtcNow.Add(ttl);
            var minimumExpiresAt = DateTimeOffset.UtcNow.AddMilliseconds(MinimumClaimGraceMs);
            var effectiveExpiresAt = cappedExpiresAt > minimumExpiresAt ? cappedExpiresAt : minimumExpiresAt;
            var claimed = record with { State = "claimed", Generation = record.Generation + 1, ExpiresAt = effectiveExpiresAt };
            _sessions[sessionId] = new Entry<VoiceSessionRecord>(claimed, effectiveExpiresAt);
            return claimed;
        }
    }

    public VoiceSessionRecord? TryClaimSessionForReconnect(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl)
    {
        lock (RoomLock(sessionId))
        {
            if (!_sessions.TryGetValue(sessionId, out var entry) || entry.ExpiresAt <= DateTimeOffset.UtcNow) return null;
            var record = entry.Value;
            if (record.RoomId != roomId || record.UserId != userId || record.State is not ("active" or "lingering")) return null;
            var cappedExpiresAt = entry.ExpiresAt < DateTimeOffset.UtcNow.Add(ttl) ? entry.ExpiresAt : DateTimeOffset.UtcNow.Add(ttl);
            var minimumExpiresAt = DateTimeOffset.UtcNow.AddMilliseconds(MinimumClaimGraceMs);
            var effectiveExpiresAt = cappedExpiresAt > minimumExpiresAt ? cappedExpiresAt : minimumExpiresAt;
            var claimed = record with { State = "claimed", Generation = record.Generation + 1, ExpiresAt = effectiveExpiresAt };
            _sessions[sessionId] = new Entry<VoiceSessionRecord>(claimed, effectiveExpiresAt);
            return claimed;
        }
    }

    public void StoreTicket(string token, VoiceTicketRecord ticket, TimeSpan ttl) => _tickets[token] = new Entry<VoiceTicketRecord>(ticket, DateTimeOffset.UtcNow.Add(ttl));

    public VoiceTicketRecord? TryConsumeTicket(string token)
    {
        if (!_tickets.TryRemove(token, out var entry)) return null;
        return entry.ExpiresAt > DateTimeOffset.UtcNow ? entry.Value : null;
    }

    public SyncSnapshotRecord? GetSnapshot(Guid roomId)
    {
        if (_snapshots.TryGetValue(roomId, out var entry) && entry.ExpiresAt > DateTimeOffset.UtcNow) return entry.Value;
        return null;
    }

    /// A mesma regra usada pelo Lua script do Redis (ver
    /// `RedisVoiceRealtimeBackplane`), sob um lock local — fonte única de
    /// verdade também no backplane em memória (nunca "cache local do
    /// VoiceSignalingRegistry decide sozinho"). Histórico de epochs
    /// aposentados por SEQUÊNCIA monotônica (não um set de exclusão de 1
    /// posição só) — corrige o achado real: A aposenta, B começa e aposenta,
    /// uma mensagem bem atrasada de A não pode reabrir nada porque a
    /// sequência de A é menor que a mais alta já vista na sala, mesmo que o
    /// epoch vigente atual já nem seja mais o de B.
    public SyncStateApplyOutcome ApplySyncState(Guid roomId, SyncStateWrite write, TimeSpan ttl)
    {
        lock (RoomLock(roomId))
        {
            var current = GetSnapshot(roomId);
            var isSameEpoch = current?.Epoch == write.Epoch;
            var history = _epochHistory.GetOrAdd(roomId, _ => new ConcurrentDictionary<string, long>());

            if (!isSameEpoch)
            {
                if (history.TryGetValue(write.Epoch, out var knownSequence))
                {
                    var highest = _epochSequence.GetValueOrDefault(roomId);
                    if (knownSequence < highest) return new SyncStateApplyOutcome(false, current); // epoch já superado tentando voltar
                }
                if (current != null && !write.Active) return new SyncStateApplyOutcome(false, current); // "fim" de um epoch que não é mais o vigente — descarta
                var nextSequence = _epochSequence.AddOrUpdate(roomId, 1, (_, value) => value + 1);
                history[write.Epoch] = nextSequence;
            }
            else if (current != null)
            {
                if (current.ConductorSessionId != write.SenderSessionId) return new SyncStateApplyOutcome(false, current);
                if (write.Revision < current.Revision) return new SyncStateApplyOutcome(false, current);
            }

            if (!write.Active)
            {
                _snapshots.TryRemove(roomId, out _);
                return new SyncStateApplyOutcome(true, null);
            }
            var accepted = new SyncSnapshotRecord(write.SenderSessionId, write.Epoch, write.Revision, DateTimeOffset.UtcNow, write.PayloadJson);
            _snapshots[roomId] = new Entry<SyncSnapshotRecord>(accepted, DateTimeOffset.UtcNow.Add(ttl));
            return new SyncStateApplyOutcome(true, accepted);
        }
    }

    public bool ClearSnapshotIfConductor(Guid roomId, Guid conductorSessionId)
    {
        lock (RoomLock(roomId))
        {
            var current = GetSnapshot(roomId);
            if (current is null || current.ConductorSessionId != conductorSessionId) return false;
            _snapshots.TryRemove(roomId, out _);
            return true;
        }
    }

    public void ClearSnapshot(Guid roomId)
    {
        lock (RoomLock(roomId)) _snapshots.TryRemove(roomId, out _);
    }

    public long NextRoomGeneration(Guid roomId) => _roomGeneration.AddOrUpdate(roomId, 1, (_, value) => value + 1);
    public long CurrentRoomGeneration(Guid roomId) => _roomGeneration.GetValueOrDefault(roomId);

    // Mesmo contrato das chaves concord:sfu:* do Redis: registro com TTL,
    // renovado a cada uso, e o conjunto de tracks publicadas junto.
    private readonly ConcurrentDictionary<string, Entry<SfuSessionRecord>> _sfuSessions = new(StringComparer.Ordinal);

    public void RegisterSfuSession(SfuSessionRecord record, TimeSpan ttl)
    {
        var now = _time.GetUtcNow();
        foreach (var stale in _sfuSessions.Where(entry => entry.Value.ExpiresAt <= now).Select(entry => entry.Key).ToArray())
            _sfuSessions.TryRemove(stale, out _);
        _sfuSessions[record.SessionId] = new Entry<SfuSessionRecord>(record, now.Add(ttl));
    }

    public SfuSessionRecord? TouchSfuSession(string sessionId, Guid roomId, TimeSpan ttl)
    {
        lock (_sfuSessions)
        {
            if (!_sfuSessions.TryGetValue(sessionId, out var entry)) return null;
            if (entry.ExpiresAt <= _time.GetUtcNow()) { _sfuSessions.TryRemove(sessionId, out _); return null; }
            if (entry.Value.RoomId != roomId) return null; // outra sala: não renova nem revela
            _sfuSessions[sessionId] = entry with { ExpiresAt = _time.GetUtcNow().Add(ttl) };
            return entry.Value;
        }
    }

    public void UpdateSfuTracks(string sessionId, Func<IReadOnlyList<string>, IReadOnlyList<string>> mutate, TimeSpan? ttl)
    {
        lock (_sfuSessions)
        {
            if (!_sfuSessions.TryGetValue(sessionId, out var entry) || entry.ExpiresAt <= _time.GetUtcNow()) return;
            var updated = entry.Value with { PublishedTracks = mutate(entry.Value.PublishedTracks) };
            _sfuSessions[sessionId] = new Entry<SfuSessionRecord>(updated, ttl is { } extended ? _time.GetUtcNow().Add(extended) : entry.ExpiresAt);
        }
    }

    public void RemoveSfuSession(string sessionId) => _sfuSessions.TryRemove(sessionId, out _);

    private sealed class Unsubscriber(Action dispose) : IDisposable
    {
        public void Dispose() => dispose();
    }
}

/// Implementação padrão para desenvolvimento/instância única — nenhuma
/// variável de ambiente é necessária. Também usada por testes de integração
/// cross-instância passando o MESMO `VoiceBackplaneStore` para duas
/// instâncias desta classe (simula duas réplicas sem precisar de Redis real).
public sealed class InMemoryVoiceRealtimeBackplane(VoiceBackplaneStore? store = null) : IVoiceRealtimeBackplane
{
    private readonly VoiceBackplaneStore _store = store ?? new VoiceBackplaneStore();
    private readonly EventDeduplicator _dedup = new(TimeSpan.FromMinutes(5));

    public bool IsHealthy => true;
    public bool IsRequired => false;

    public Task PublishEventAsync(BackplaneEnvelope envelope, CancellationToken cancellationToken) => _store.PublishAsync(envelope);

    public IDisposable SubscribeEvents(Func<BackplaneEnvelope, Task> onEvent) => _store.Subscribe(async envelope =>
    {
        if (envelope.ContractVersion != BackplaneContract.Version) return; // versão incompatível — descarta em silêncio
        if (!_dedup.TryMarkSeen(envelope.EventId)) return; // já processado (reentrega do transporte)
        try { await onEvent(envelope); }
        catch { /* callback do consumidor nunca pode virar task rejeitada sem observação */ }
    });

    public Task RegisterSessionAsync(VoiceSessionRecord record, TimeSpan ttl, CancellationToken cancellationToken) { _store.RegisterSession(record, ttl); return Task.CompletedTask; }
    public Task<bool> RenewSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl, CancellationToken cancellationToken) =>
        Task.FromResult(_store.RenewSession(roomId, sessionId, expectedInstanceId, expectedGeneration, ttl));
    public Task<bool> UpdateSessionPresenceAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, bool muted, bool outputMuted, bool screenSharing, bool syncSession, bool syncSessionConductor, TimeSpan ttl, CancellationToken cancellationToken)
    {
        // Presença sem tela é a palavra da própria sessão: o anúncio de tela guardado sai junto (mesmo passo atômico).
        var updated = _store.UpdateSessionState(roomId, sessionId, expectedInstanceId, expectedGeneration, "active", record => record with { Muted = muted, OutputMuted = outputMuted, ScreenSharing = screenSharing, SyncSession = syncSession, SyncSessionConductor = syncSessionConductor, LastSeen = DateTimeOffset.UtcNow, ScreenAnnouncement = screenSharing ? record.ScreenAnnouncement : null }, ttl);
        return Task.FromResult(updated is not null);
    }
    public Task<bool> UpdateSessionIdentityAsync(Guid roomId, Guid sessionId, string expectedInstanceId, string displayName, string? avatarUrl, string accentColor, CancellationToken cancellationToken) =>
        Task.FromResult(_store.UpdateSessionIdentity(roomId, sessionId, expectedInstanceId, displayName, avatarUrl, accentColor));
    public Task<VoiceSessionRecord?> MarkSessionLingeringAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl, CancellationToken cancellationToken) =>
        Task.FromResult(_store.UpdateSessionState(roomId, sessionId, expectedInstanceId, expectedGeneration, "active", record => record with { State = "lingering", ScreenSharing = false, SyncSession = false, SyncSessionConductor = false, ScreenAnnouncement = null, CameraAnnouncement = null }, ttl));
    public Task<bool> SetSessionMediaAnnouncementAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string kind, VoiceMediaAnnouncement? announcement, string? clearOnlyStreamId, TimeSpan ttl, CancellationToken cancellationToken)
    {
        static VoiceMediaAnnouncement? Next(VoiceMediaAnnouncement? current, VoiceMediaAnnouncement? announcement, string? clearOnlyStreamId) =>
            announcement ?? (clearOnlyStreamId is null || current?.StreamId == clearOnlyStreamId ? null : current);
        var updated = _store.UpdateSessionState(roomId, sessionId, expectedInstanceId, expectedGeneration, "active", record => kind == "camera"
            ? record with { CameraAnnouncement = Next(record.CameraAnnouncement, announcement, clearOnlyStreamId) }
            : record with { ScreenAnnouncement = Next(record.ScreenAnnouncement, announcement, clearOnlyStreamId) }, ttl);
        return Task.FromResult(updated is not null);
    }
    public Task<bool> TryRemoveSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, CancellationToken cancellationToken) =>
        Task.FromResult(_store.TryRemoveSession(sessionId, expectedInstanceId, expectedGeneration));
    public Task<VoiceSessionRecord?> GetSessionAsync(Guid roomId, Guid sessionId, CancellationToken cancellationToken) => Task.FromResult(_store.GetSession(sessionId));
    public Task<IReadOnlyList<VoiceSessionRecord>> GetRoomSessionsAsync(Guid roomId, CancellationToken cancellationToken) => Task.FromResult(_store.GetRoomSessions(roomId));
    public Task<VoiceSessionRecord?> TryTransferSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string newInstanceId, TimeSpan ttl, CancellationToken cancellationToken) =>
        Task.FromResult(_store.TryTransferSession(sessionId, expectedInstanceId, expectedGeneration, newInstanceId, ttl));

    public Task StoreTicketAsync(string token, VoiceTicketRecord ticket, TimeSpan ttl, CancellationToken cancellationToken) { _store.StoreTicket(token, ticket, ttl); return Task.CompletedTask; }
    public Task<VoiceTicketRecord?> TryConsumeTicketAsync(string token, CancellationToken cancellationToken) => Task.FromResult(_store.TryConsumeTicket(token));
    public Task<VoiceSessionRecord?> TryClaimLingeringSessionAsync(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl, CancellationToken cancellationToken) =>
        Task.FromResult(_store.TryClaimLingeringSession(roomId, sessionId, userId, ttl));
    public Task<VoiceSessionRecord?> TryClaimSessionForReconnectAsync(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl, CancellationToken cancellationToken) =>
        Task.FromResult(_store.TryClaimSessionForReconnect(roomId, sessionId, userId, ttl));

    public Task<SyncStateApplyOutcome> TryApplySyncStateAsync(Guid roomId, SyncStateWrite write, TimeSpan ttl, CancellationToken cancellationToken) => Task.FromResult(_store.ApplySyncState(roomId, write, ttl));
    public Task<SyncSnapshotRecord?> GetSyncSnapshotAsync(Guid roomId, CancellationToken cancellationToken) => Task.FromResult(_store.GetSnapshot(roomId));
    public Task<bool> ClearSyncSnapshotIfConductorAsync(Guid roomId, Guid conductorSessionId, CancellationToken cancellationToken) => Task.FromResult(_store.ClearSnapshotIfConductor(roomId, conductorSessionId));
    public Task ClearRoomSyncSnapshotAsync(Guid roomId, CancellationToken cancellationToken) { _store.ClearSnapshot(roomId); return Task.CompletedTask; }

    public Task<long> NextRoomGenerationAsync(Guid roomId, CancellationToken cancellationToken) => Task.FromResult(_store.NextRoomGeneration(roomId));
    public Task<long> CurrentRoomGenerationAsync(Guid roomId, CancellationToken cancellationToken) => Task.FromResult(_store.CurrentRoomGeneration(roomId));
    public Task AnnounceInstanceEventAsync(string instanceId, string eventKind, CancellationToken cancellationToken) => Task.CompletedTask;

    public Task RegisterSfuSessionAsync(SfuSessionRecord record, TimeSpan ttl, CancellationToken cancellationToken) { _store.RegisterSfuSession(record, ttl); return Task.CompletedTask; }
    public Task<SfuSessionRecord?> TouchSfuSessionAsync(string sessionId, Guid roomId, TimeSpan ttl, CancellationToken cancellationToken) => Task.FromResult(_store.TouchSfuSession(sessionId, roomId, ttl));
    public Task RemoveSfuSessionAsync(string sessionId, CancellationToken cancellationToken) { _store.RemoveSfuSession(sessionId); return Task.CompletedTask; }
    public Task AddSfuPublishedTracksAsync(string sessionId, IReadOnlyCollection<string> trackNames, TimeSpan ttl, CancellationToken cancellationToken)
    {
        _store.UpdateSfuTracks(sessionId, current => current.Union(trackNames, StringComparer.Ordinal).ToArray(), ttl);
        return Task.CompletedTask;
    }
    public Task RemoveSfuPublishedTracksAsync(string sessionId, IReadOnlyCollection<string> trackNames, CancellationToken cancellationToken)
    {
        _store.UpdateSfuTracks(sessionId, current => current.Except(trackNames, StringComparer.Ordinal).ToArray(), null);
        return Task.CompletedTask;
    }
}

/// Implementação de produção multi-instância (`REDIS_URL`). Pub/Sub para o
/// relay de eventos efêmeros (offer/answer/ice/peer_joined/peer_left/
/// presence_state — nunca precisam sobreviver a uma reconexão do Redis: a
/// reconciliação de `signal_ready`/nova negociação já cobre uma mensagem
/// perdida) e chaves com TTL + Lua (compare-and-set atômico) para tudo que é
/// estado (roster, tickets, vaga adormecida, snapshot da sessão
/// sincronizada). Nunca guarda SDP/ICE indefinidamente, nunca é usado para mídia.
public sealed class RedisVoiceRealtimeBackplane : IVoiceRealtimeBackplane, IDisposable
{
    // Mesmo valor e mesma razão de VoiceBackplaneStore.MinimumClaimGraceMs —
    // ver o comentário lá. Duplicado de propósito (script Lua vs. C#), no
    // mesmo espírito das outras duas implementações deste arquivo.
    private const long MinimumClaimGraceMs = 15_000;
    private const string EventsChannel = "concord:voice:events:v1";
    private const string SessionKeyPrefix = "concord:voice:session:v1:"; // + sessionId
    private const string RosterKeyPrefix = "concord:voice:roster:v1:"; // + roomId (SET de sessionIds)
    private const string TicketKeyPrefix = "concord:voice:ticket:v1:"; // + token
    private const string SnapshotKeyPrefix = "concord:voice:sync:v1:"; // + roomId
    private const string EpochHistoryKeyPrefix = "concord:voice:syncepochs:v1:"; // + roomId (HASH epoch->sequence)
    private const string EpochSeqKeyPrefix = "concord:voice:syncseq:v1:"; // + roomId
    private const string GenerationKeyPrefix = "concord:voice:gen:v1:"; // + roomId
    private const string InstanceEventsChannel = "concord:voice:instances:v1";
    private static readonly JsonSerializerOptions WireOptions = new() { PropertyNamingPolicy = null }; // PascalCase — igual ao default do System.Text.Json usado no resto do backend

    // Lua: reivindicação atômica de uma vaga adormecida (ver
    // VoiceBackplaneStore.TryClaimLingeringSession — mesma regra, inclusive o
    // piso mínimo ARGV[5]/ARGV[6]: sem ele, reivindicar perto do fim da
    // janela original de linger deixava a chave expirar do Redis antes do
    // handshake do WebSocket terminar de chegar a TryTransferSessionAsync).
    private const string ClaimLingeringScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return false end
        local rec = cjson.decode(raw)
        if rec.RoomId ~= ARGV[1] or rec.UserId ~= ARGV[2] or rec.State ~= 'lingering' then return false end
        local remaining = redis.call('PTTL', KEYS[1])
        local requested = tonumber(ARGV[3])
        if remaining <= 0 or requested <= 0 then return false end
        local effective = math.min(remaining, requested)
        local minimumMs = tonumber(ARGV[5])
        if effective < minimumMs then effective = minimumMs end
        rec.State = 'claimed'
        rec.Generation = rec.Generation + 1
        if rec.ExpiresAt > ARGV[4] then rec.ExpiresAt = ARGV[4] end
        if rec.ExpiresAt < ARGV[6] then rec.ExpiresAt = ARGV[6] end
        local encoded = cjson.encode(rec)
        redis.call('SET', KEYS[1], encoded, 'PX', effective)
        return encoded
        """;

    // Mesmo CAS acima, mas também aceita `active`. É a retomada explícita do
    // cliente que já observou 1006 enquanto o proxy ainda não soltou o loop
    // antigo no backend; preserva a identidade sem esperar o TTL de 30s.
    private const string ClaimReconnectScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return false end
        local rec = cjson.decode(raw)
        if rec.RoomId ~= ARGV[1] or rec.UserId ~= ARGV[2] or (rec.State ~= 'active' and rec.State ~= 'lingering') then return false end
        local remaining = redis.call('PTTL', KEYS[1])
        local requested = tonumber(ARGV[3])
        if remaining <= 0 or requested <= 0 then return false end
        local effective = math.min(remaining, requested)
        local minimumMs = tonumber(ARGV[5])
        if effective < minimumMs then effective = minimumMs end
        rec.State = 'claimed'
        rec.Generation = rec.Generation + 1
        if rec.ExpiresAt > ARGV[4] then rec.ExpiresAt = ARGV[4] end
        if rec.ExpiresAt < ARGV[6] then rec.ExpiresAt = ARGV[6] end
        local encoded = cjson.encode(rec)
        redis.call('SET', KEYS[1], encoded, 'PX', effective)
        return encoded
        """;

    // Lua: transferência atômica de posse (retomada em outra instância).
    private const string TransferOwnershipScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return false end
        local rec = cjson.decode(raw)
        if rec.InstanceId ~= ARGV[1] or tostring(rec.Generation) ~= ARGV[2] or rec.State ~= 'claimed' then return false end
        rec.InstanceId = ARGV[3]
        rec.Generation = rec.Generation + 1
        rec.State = 'active'
        rec.LastSeen = ARGV[5]
        rec.ExpiresAt = ARGV[6]
        local encoded = cjson.encode(rec)
        redis.call('SET', KEYS[1], encoded, 'EX', ARGV[4])
        return encoded
        """;

    private const string RenewActiveSessionScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return 0 end
        local rec = cjson.decode(raw)
        if rec.RoomId ~= ARGV[1] or rec.InstanceId ~= ARGV[2] or tostring(rec.Generation) ~= ARGV[3] or rec.State ~= 'active' then return 0 end
        rec.LastSeen = ARGV[4]
        rec.ExpiresAt = ARGV[5]
        redis.call('SET', KEYS[1], cjson.encode(rec), 'EX', ARGV[6])
        return 1
        """;

    // ARGV novo (SyncSessionConductor) foi acrescentado no FINAL (ARGV[11]) de
    // propósito — evita renumerar os ARGV existentes e o risco de corromper
    // presença já em produção por um índice errado.
    private const string UpdatePresenceScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return 0 end
        local rec = cjson.decode(raw)
        if rec.RoomId ~= ARGV[1] or rec.InstanceId ~= ARGV[2] or tostring(rec.Generation) ~= ARGV[3] or rec.State ~= 'active' then return 0 end
        rec.Muted = ARGV[4] == '1'
        rec.OutputMuted = ARGV[5] == '1'
        rec.ScreenSharing = ARGV[6] == '1'
        rec.SyncSession = ARGV[7] == '1'
        rec.LastSeen = ARGV[8]
        rec.ExpiresAt = ARGV[9]
        rec.SyncSessionConductor = ARGV[11] == '1'
        if ARGV[6] ~= '1' then rec.ScreenAnnouncement = cjson.null end
        redis.call('SET', KEYS[1], cjson.encode(rec), 'EX', ARGV[10])
        return 1
        """;

    // Lua: troca nome/foto/cor sem mexer no prazo (KEEPTTL). ARGV[4] vazio = sem foto.
    private const string UpdateIdentityScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return 0 end
        local rec = cjson.decode(raw)
        if rec.RoomId ~= ARGV[1] or rec.InstanceId ~= ARGV[2] then return 0 end
        rec.DisplayName = ARGV[3]
        if ARGV[4] == '' then rec.AvatarUrl = cjson.null else rec.AvatarUrl = ARGV[4] end
        rec.AccentColor = ARGV[5]
        redis.call('SET', KEYS[1], cjson.encode(rec), 'KEEPTTL')
        return 1
        """;

    // Lua: grava/limpa o anúncio de tela ou webcam da sessão ativa (ver VoiceMediaAnnouncement). KEYS[1] sessão;
    // ARGV[4] campo ("ScreenAnnouncement"/"CameraAnnouncement", escolhido no C#, nunca entrada do cliente); ARGV[5]
    // anúncio em JSON ou vazio para limpar; ARGV[6] streamId exigido na limpeza (vazio = qualquer um).
    private const string SetMediaAnnouncementScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return 0 end
        local rec = cjson.decode(raw)
        if rec.RoomId ~= ARGV[1] or rec.InstanceId ~= ARGV[2] or tostring(rec.Generation) ~= ARGV[3] or rec.State ~= 'active' then return 0 end
        local field = ARGV[4]
        if ARGV[5] ~= '' then
            rec[field] = cjson.decode(ARGV[5])
        else
            local current = rec[field]
            if ARGV[6] == '' or (type(current) == 'table' and current.StreamId == ARGV[6]) then rec[field] = cjson.null end
        end
        rec.ExpiresAt = ARGV[7]
        redis.call('SET', KEYS[1], cjson.encode(rec), 'EX', ARGV[8])
        return 1
        """;

    private const string MarkLingeringScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return false end
        local rec = cjson.decode(raw)
        if rec.RoomId ~= ARGV[1] or rec.InstanceId ~= ARGV[2] or tostring(rec.Generation) ~= ARGV[3] or rec.State ~= 'active' then return false end
        rec.State = 'lingering'
        rec.ScreenSharing = false
        rec.SyncSession = false
        rec.SyncSessionConductor = false
        rec.ScreenAnnouncement = cjson.null
        rec.CameraAnnouncement = cjson.null
        rec.ExpiresAt = ARGV[4]
        local encoded = cjson.encode(rec)
        redis.call('SET', KEYS[1], encoded, 'PX', ARGV[5])
        return encoded
        """;

    // Lua: remoção condicional (ownership + generation).
    private const string ConditionalRemoveScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return 0 end
        local rec = cjson.decode(raw)
        if rec.InstanceId ~= ARGV[1] or tostring(rec.Generation) ~= ARGV[2] then return 0 end
        redis.call('DEL', KEYS[1])
        return 1
        """;

    // Lua: compare-and-set do snapshot da sessão sincronizada com histórico
    // de epochs por sequência monotônica — mesma regra de
    // VoiceBackplaneStore.ApplySyncState, ver comentário lá para o raciocínio completo.
    private const string ApplySyncStateScript = """
        local snapshotKey, historyKey, seqKey = KEYS[1], KEYS[2], KEYS[3]
        local senderSessionId, epoch, revision, active, payloadJson, updatedAt, ttl =
            ARGV[1], ARGV[2], tonumber(ARGV[3]), ARGV[4] == '1', ARGV[5], ARGV[6], ARGV[7]

        local currentRaw = redis.call('GET', snapshotKey)
        local current = currentRaw and cjson.decode(currentRaw) or nil
        local isSameEpoch = current ~= nil and current.Epoch == epoch

        if not isSameEpoch then
            local knownSeq = redis.call('HGET', historyKey, epoch)
            local highest = tonumber(redis.call('GET', seqKey) or '0')
            if knownSeq and tonumber(knownSeq) < highest then
                return cjson.encode({accepted=false, snapshot=current})
            end
            if current ~= nil and not active then
                return cjson.encode({accepted=false, snapshot=current})
            end
            local nextSeq = highest + 1
            redis.call('SET', seqKey, nextSeq, 'EX', ttl)
            redis.call('HSET', historyKey, epoch, nextSeq)
            redis.call('EXPIRE', historyKey, ttl)
        else
            if current.ConductorSessionId ~= senderSessionId then
                return cjson.encode({accepted=false, snapshot=current})
            end
            if revision < current.Revision then
                return cjson.encode({accepted=false, snapshot=current})
            end
        end

        if not active then
            redis.call('DEL', snapshotKey)
            return cjson.encode({accepted=true, snapshot=nil})
        end
        local accepted = {ConductorSessionId=senderSessionId, Epoch=epoch, Revision=revision, UpdatedAt=updatedAt, PayloadJson=payloadJson}
        redis.call('SET', snapshotKey, cjson.encode(accepted), 'EX', ttl)
        return cjson.encode({accepted=true, snapshot=accepted})
        """;

    // Lua: limpa o snapshot só se ainda pertencer ao condutor informado.
    private const string ClearSnapshotIfConductorScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return 0 end
        local rec = cjson.decode(raw)
        if rec.ConductorSessionId ~= ARGV[1] then return 0 end
        redis.call('DEL', KEYS[1])
        return 1
        """;

    private readonly ConnectionMultiplexer _connection;
    private readonly ILogger<RedisVoiceRealtimeBackplane> _logger;
    private readonly EventDeduplicator _dedup = new(TimeSpan.FromMinutes(5));
    private volatile bool _healthy;

    public RedisVoiceRealtimeBackplane(string connectionString, ILogger<RedisVoiceRealtimeBackplane> logger, bool required)
    {
        _logger = logger;
        IsRequired = required;
        var options = ParseConnectionOptions(connectionString);
        // Reconexão automática com backoff é o comportamento padrão
        // (AbortOnConnectFail=false continua tentando em segundo plano) — só
        // reforçamos os eventos para refletir a saúde real no healthcheck.
        options.AbortOnConnectFail = false;
        options.ConnectRetry = 5;
        options.ConnectTimeout = 5000;
        _connection = ConnectionMultiplexer.Connect(options);
        _healthy = _connection.IsConnected;
        _connection.ConnectionRestored += (_, args) => { _healthy = true; _logger.LogInformation("Backplane Redis: conexão restaurada ({EndPoint})", args.EndPoint); };
        _connection.ConnectionFailed += (_, args) => { _healthy = false; _logger.LogWarning("Backplane Redis: conexão falhou ({EndPoint}, {FailureType})", args.EndPoint, args.FailureType); };
    }

    /// Railway e outros provedores entregam `REDIS_URL` como URI, enquanto o
    /// formato nativo de configuração do StackExchange.Redis é uma lista de
    /// tokens (`host:port,password=...`). Aceitamos ambos sem reformatar o
    /// segredo fora deste processo e sem colocá-lo em logs.
    internal static ConfigurationOptions ParseConnectionOptions(string connectionString)
    {
        if (Uri.TryCreate(connectionString, UriKind.Absolute, out var uri)
            && (uri.Scheme.Equals("redis", StringComparison.OrdinalIgnoreCase)
                || uri.Scheme.Equals("rediss", StringComparison.OrdinalIgnoreCase)))
        {
            if (string.IsNullOrWhiteSpace(uri.Host))
                throw new ArgumentException("REDIS_URL não contém um host válido.", nameof(connectionString));

            var useTls = uri.Scheme.Equals("rediss", StringComparison.OrdinalIgnoreCase);
            var options = new ConfigurationOptions { Ssl = useTls };
            options.EndPoints.Add(uri.Host, uri.IsDefaultPort ? (useTls ? 6380 : 6379) : uri.Port);

            if (!string.IsNullOrEmpty(uri.UserInfo))
            {
                var separator = uri.UserInfo.IndexOf(':');
                if (separator < 0)
                    options.User = Uri.UnescapeDataString(uri.UserInfo);
                else
                {
                    var user = uri.UserInfo[..separator];
                    if (!string.IsNullOrEmpty(user)) options.User = Uri.UnescapeDataString(user);
                    options.Password = Uri.UnescapeDataString(uri.UserInfo[(separator + 1)..]);
                }
            }

            var databaseText = uri.AbsolutePath.Trim('/');
            if (!string.IsNullOrEmpty(databaseText))
            {
                if (!int.TryParse(databaseText, out var database) || database < 0)
                    throw new ArgumentException("REDIS_URL contém um número de banco inválido.", nameof(connectionString));
                options.DefaultDatabase = database;
            }

            return options;
        }

        return ConfigurationOptions.Parse(connectionString);
    }

    public bool IsHealthy => _healthy && _connection.IsConnected;
    public bool IsRequired { get; }

    public async Task PublishEventAsync(BackplaneEnvelope envelope, CancellationToken cancellationToken)
    {
        if (envelope.Payload is { } payload && payload.GetRawText().Length > BackplaneEnvelope.MaxPayloadJsonLength)
        {
            _logger.LogWarning("Backplane Redis: envelope {EventType} descartado por payload maior que o limite ({Length} bytes)", envelope.EventType, payload.GetRawText().Length);
            return;
        }
        var subscriber = _connection.GetSubscriber();
        await subscriber.PublishAsync(RedisChannel.Literal(EventsChannel), JsonSerializer.Serialize(envelope, WireOptions));
    }

    public IDisposable SubscribeEvents(Func<BackplaneEnvelope, Task> onEvent)
    {
        var subscriber = _connection.GetSubscriber();
        void Handler(RedisChannel channel, RedisValue value)
        {
            if (value.IsNullOrEmpty) return;
            BackplaneEnvelope? envelope;
            try { envelope = JsonSerializer.Deserialize<BackplaneEnvelope>((string)value!, WireOptions); }
            catch (JsonException error) { _logger.LogWarning(error, "Backplane Redis: envelope incompatível descartado"); return; }
            if (envelope is null || envelope.ContractVersion != BackplaneContract.Version) return; // versão desconhecida — descarta em silêncio, log seguro (nunca o payload)
            if (!_dedup.TryMarkSeen(envelope.EventId)) return;
            _ = InvokeSafelyAsync(onEvent, envelope);
        }
        subscriber.Subscribe(RedisChannel.Literal(EventsChannel), Handler);
        return new Unsubscriber(() => subscriber.Unsubscribe(RedisChannel.Literal(EventsChannel), Handler));
    }

    private async Task InvokeSafelyAsync(Func<BackplaneEnvelope, Task> onEvent, BackplaneEnvelope envelope)
    {
        // Uma exceção do consumidor nunca pode virar uma task rejeitada sem
        // observação (crashava o processo em versões antigas do .NET, e hoje
        // só gera um log de "unobserved exception" tarde demais para agir) —
        // observa e loga aqui mesmo, na hora.
        try { await onEvent(envelope); }
        catch (Exception error) { _logger.LogWarning(error, "Backplane Redis: callback de evento {EventType} lançou uma exceção", envelope.EventType); }
    }

    public async Task RegisterSessionAsync(VoiceSessionRecord record, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        await db.StringSetAsync(SessionKeyPrefix + record.SessionId.ToString("N"), JsonSerializer.Serialize(record, WireOptions), ttl);
        await db.SetAddAsync(RosterKeyPrefix + record.RoomId.ToString("N"), record.SessionId.ToString("N"));
        await db.KeyExpireAsync(RosterKeyPrefix + record.RoomId.ToString("N"), TimeSpan.FromHours(12)); // teto absoluto — a fonte de verdade real é a própria chave de sessão com TTL curto
    }

    public async Task<bool> RenewSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var now = DateTimeOffset.UtcNow;
        var result = await db.ScriptEvaluateAsync(RenewActiveSessionScript,
            [SessionKeyPrefix + sessionId.ToString("N")],
            [roomId.ToString(), expectedInstanceId, expectedGeneration.ToString(), now.ToString("O"), now.Add(ttl).ToString("O"), (long)ttl.TotalSeconds]);
        return (long)result == 1;
    }

    public async Task<bool> UpdateSessionPresenceAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, bool muted, bool outputMuted, bool screenSharing, bool syncSession, bool syncSessionConductor, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var now = DateTimeOffset.UtcNow;
        // syncSessionConductor vai no ÚLTIMO ARGV (11) de propósito — ver
        // comentário em UpdatePresenceScript.
        var result = await db.ScriptEvaluateAsync(UpdatePresenceScript,
            [SessionKeyPrefix + sessionId.ToString("N")],
            [roomId.ToString(), expectedInstanceId, expectedGeneration.ToString(), muted ? "1" : "0", outputMuted ? "1" : "0", screenSharing ? "1" : "0", syncSession ? "1" : "0", now.ToString("O"), now.Add(ttl).ToString("O"), (long)ttl.TotalSeconds, syncSessionConductor ? "1" : "0"]);
        return (long)result == 1;
    }

    public async Task<bool> UpdateSessionIdentityAsync(Guid roomId, Guid sessionId, string expectedInstanceId, string displayName, string? avatarUrl, string accentColor, CancellationToken cancellationToken)
    {
        var result = await _connection.GetDatabase().ScriptEvaluateAsync(UpdateIdentityScript,
            [SessionKeyPrefix + sessionId.ToString("N")],
            [roomId.ToString(), expectedInstanceId, displayName, avatarUrl ?? "", accentColor]);
        return (long)result == 1;
    }

    public async Task<VoiceSessionRecord?> MarkSessionLingeringAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var expiresAt = DateTimeOffset.UtcNow.Add(ttl);
        var result = await db.ScriptEvaluateAsync(MarkLingeringScript,
            [SessionKeyPrefix + sessionId.ToString("N")],
            [roomId.ToString(), expectedInstanceId, expectedGeneration.ToString(), expiresAt.ToString("O"), Math.Max(1L, (long)ttl.TotalMilliseconds)]);
        return DeserializeScriptResult<VoiceSessionRecord>(result);
    }

    public async Task<bool> SetSessionMediaAnnouncementAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string kind, VoiceMediaAnnouncement? announcement, string? clearOnlyStreamId, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var now = DateTimeOffset.UtcNow;
        var field = kind == "camera" ? nameof(VoiceSessionRecord.CameraAnnouncement) : nameof(VoiceSessionRecord.ScreenAnnouncement);
        var json = announcement is null ? "" : JsonSerializer.Serialize(announcement, WireOptions);
        var result = await db.ScriptEvaluateAsync(SetMediaAnnouncementScript,
            [SessionKeyPrefix + sessionId.ToString("N")],
            [roomId.ToString(), expectedInstanceId, expectedGeneration.ToString(), field, json, clearOnlyStreamId ?? "", now.Add(ttl).ToString("O"), (long)ttl.TotalSeconds]);
        return (long)result == 1;
    }

    public async Task<bool> TryRemoveSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var result = await db.ScriptEvaluateAsync(ConditionalRemoveScript, [SessionKeyPrefix + sessionId.ToString("N")], [expectedInstanceId, expectedGeneration.ToString()]);
        return (long)result == 1;
    }

    public async Task<VoiceSessionRecord?> GetSessionAsync(Guid roomId, Guid sessionId, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var raw = await db.StringGetAsync(SessionKeyPrefix + sessionId.ToString("N"));
        return DeserializeOrNull<VoiceSessionRecord>(raw);
    }

    public async Task<IReadOnlyList<VoiceSessionRecord>> GetRoomSessionsAsync(Guid roomId, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var rosterKey = RosterKeyPrefix + roomId.ToString("N");
        var members = await db.SetMembersAsync(rosterKey);
        if (members.Length == 0) return [];
        var keys = members.Select(member => (RedisKey)(SessionKeyPrefix + member)).ToArray();
        var values = await db.StringGetAsync(keys);
        var result = new List<VoiceSessionRecord>(values.Length);
        var stale = new List<RedisValue>();
        for (var i = 0; i < values.Length; i++)
        {
            var record = DeserializeOrNull<VoiceSessionRecord>(values[i]);
            if (record is null) { stale.Add(members[i]); continue; } // chave de sessão já expirou — limpa o roster preguiçosamente
            if (record.RoomId == roomId) result.Add(record);
        }
        if (stale.Count > 0) await db.SetRemoveAsync(rosterKey, stale.ToArray());
        return result;
    }

    public async Task<VoiceSessionRecord?> TryTransferSessionAsync(Guid roomId, Guid sessionId, string expectedInstanceId, long expectedGeneration, string newInstanceId, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var now = DateTimeOffset.UtcNow;
        var result = await db.ScriptEvaluateAsync(TransferOwnershipScript, [SessionKeyPrefix + sessionId.ToString("N")], [expectedInstanceId, expectedGeneration.ToString(), newInstanceId, (long)ttl.TotalSeconds, now.ToString("O"), now.Add(ttl).ToString("O")]);
        return DeserializeScriptResult<VoiceSessionRecord>(result);
    }

    public async Task StoreTicketAsync(string token, VoiceTicketRecord ticket, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        await db.StringSetAsync(TicketKeyPrefix + token, JsonSerializer.Serialize(ticket, WireOptions), ttl);
    }

    public async Task<VoiceTicketRecord?> TryConsumeTicketAsync(string token, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        // GETDEL — leitura + remoção atômica no próprio servidor: duas
        // réplicas tentando consumir o mesmo token ao mesmo tempo nunca
        // recebem as duas o mesmo ticket.
        var raw = await db.StringGetDeleteAsync(TicketKeyPrefix + token);
        return DeserializeOrNull<VoiceTicketRecord>(raw);
    }

    public async Task<VoiceSessionRecord?> TryClaimLingeringSessionAsync(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var now = DateTimeOffset.UtcNow;
        var result = await db.ScriptEvaluateAsync(ClaimLingeringScript, [SessionKeyPrefix + sessionId.ToString("N")],
            [roomId.ToString(), userId.ToString(), Math.Max(1L, (long)ttl.TotalMilliseconds), now.Add(ttl).ToString("O"), MinimumClaimGraceMs, now.AddMilliseconds(MinimumClaimGraceMs).ToString("O")]);
        return DeserializeScriptResult<VoiceSessionRecord>(result);
    }

    public async Task<VoiceSessionRecord?> TryClaimSessionForReconnectAsync(Guid roomId, Guid sessionId, Guid userId, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var now = DateTimeOffset.UtcNow;
        var result = await db.ScriptEvaluateAsync(ClaimReconnectScript, [SessionKeyPrefix + sessionId.ToString("N")],
            [roomId.ToString(), userId.ToString(), Math.Max(1L, (long)ttl.TotalMilliseconds), now.Add(ttl).ToString("O"), MinimumClaimGraceMs, now.AddMilliseconds(MinimumClaimGraceMs).ToString("O")]);
        return DeserializeScriptResult<VoiceSessionRecord>(result);
    }

    public async Task<SyncStateApplyOutcome> TryApplySyncStateAsync(Guid roomId, SyncStateWrite write, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var keys = new RedisKey[] { SnapshotKeyPrefix + roomId.ToString("N"), EpochHistoryKeyPrefix + roomId.ToString("N"), EpochSeqKeyPrefix + roomId.ToString("N") };
        var args = new RedisValue[]
        {
            write.SenderSessionId.ToString(), write.Epoch, write.Revision, write.Active ? "1" : "0",
            write.PayloadJson ?? "", DateTimeOffset.UtcNow.ToString("O"), (long)ttl.TotalSeconds,
        };
        var result = await db.ScriptEvaluateAsync(ApplySyncStateScript, keys, args);
        var raw = (string?)result;
        if (string.IsNullOrEmpty(raw)) return new SyncStateApplyOutcome(false, null);
        using var document = JsonDocument.Parse(raw);
        var accepted = document.RootElement.GetProperty("accepted").GetBoolean();
        var snapshotElement = document.RootElement.TryGetProperty("snapshot", out var snapshotProp) && snapshotProp.ValueKind != JsonValueKind.Null ? snapshotProp : (JsonElement?)null;
        var snapshot = snapshotElement is null ? null : JsonSerializer.Deserialize<SyncSnapshotRecord>(snapshotElement.Value.GetRawText(), WireOptions);
        return new SyncStateApplyOutcome(accepted, snapshot);
    }

    public async Task<SyncSnapshotRecord?> GetSyncSnapshotAsync(Guid roomId, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var raw = await db.StringGetAsync(SnapshotKeyPrefix + roomId.ToString("N"));
        return DeserializeOrNull<SyncSnapshotRecord>(raw);
    }

    public async Task<bool> ClearSyncSnapshotIfConductorAsync(Guid roomId, Guid conductorSessionId, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var result = await db.ScriptEvaluateAsync(ClearSnapshotIfConductorScript, [SnapshotKeyPrefix + roomId.ToString("N")], [conductorSessionId.ToString()]);
        return (long)result == 1;
    }

    public async Task ClearRoomSyncSnapshotAsync(Guid roomId, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        await db.KeyDeleteAsync(SnapshotKeyPrefix + roomId.ToString("N"));
    }

    public async Task<long> NextRoomGenerationAsync(Guid roomId, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var key = GenerationKeyPrefix + roomId.ToString("N");
        var next = await db.StringIncrementAsync(key);
        await db.KeyExpireAsync(key, TimeSpan.FromHours(12));
        return next;
    }

    public async Task<long> CurrentRoomGenerationAsync(Guid roomId, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var raw = await db.StringGetAsync(GenerationKeyPrefix + roomId.ToString("N"));
        return raw.IsNullOrEmpty ? 0 : (long)raw;
    }

    public async Task AnnounceInstanceEventAsync(string instanceId, string eventKind, CancellationToken cancellationToken)
    {
        var subscriber = _connection.GetSubscriber();
        await subscriber.PublishAsync(RedisChannel.Literal(InstanceEventsChannel), $"{instanceId}|{eventKind}");
    }

    // Autorização do proxy SFU: o dono/sala fica numa chave com TTL e as tracks
    // publicadas num SET irmão com o mesmo TTL. Cada uso renova as duas.
    private const string SfuSessionKeyPrefix = "concord:sfu:session:v1:"; // + sessionId do Cloudflare
    private const string SfuTracksKeyPrefix = "concord:sfu:tracks:v1:"; // + sessionId do Cloudflare (SET de trackNames)
    private sealed record SfuOwnerWire(string SessionId, Guid RoomId, Guid UserId);

    public async Task RegisterSfuSessionAsync(SfuSessionRecord record, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        await db.StringSetAsync(SfuSessionKeyPrefix + record.SessionId, JsonSerializer.Serialize(new SfuOwnerWire(record.SessionId, record.RoomId, record.UserId), WireOptions), ttl);
        await db.KeyDeleteAsync(SfuTracksKeyPrefix + record.SessionId);
        if (record.PublishedTracks.Count > 0) await AddSfuPublishedTracksAsync(record.SessionId, record.PublishedTracks.ToArray(), ttl, cancellationToken);
    }

    // Lua: confere a sala ANTES de renovar e renova as duas chaves no mesmo passo atômico.
    // Devolve { owner JSON, trackName… } ou false (ausente/outra sala).
    private const string TouchSfuSessionScript = """
        local raw = redis.call('GET', KEYS[1])
        if not raw then return false end
        local rec = cjson.decode(raw)
        if rec.RoomId ~= ARGV[1] then return false end
        redis.call('PEXPIRE', KEYS[1], ARGV[2])
        if redis.call('EXISTS', KEYS[2]) == 1 then redis.call('PEXPIRE', KEYS[2], ARGV[2]) end
        local result = { raw }
        for _, name in ipairs(redis.call('SMEMBERS', KEYS[2])) do table.insert(result, name) end
        return result
        """;

    public async Task<SfuSessionRecord?> TouchSfuSessionAsync(string sessionId, Guid roomId, TimeSpan ttl, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        var result = await db.ScriptEvaluateAsync(TouchSfuSessionScript, [SfuSessionKeyPrefix + sessionId, SfuTracksKeyPrefix + sessionId], [roomId.ToString(), Math.Max(1L, (long)ttl.TotalMilliseconds)]);
        if (result.IsNull || result.Resp2Type != ResultType.Array) return null;
        var parts = (RedisResult[])result!;
        if (parts.Length == 0) return null;
        var owner = DeserializeOrNull<SfuOwnerWire>((string?)parts[0]);
        return owner is null ? null : new SfuSessionRecord(owner.SessionId, owner.RoomId, owner.UserId, parts.Skip(1).Select(part => (string?)part ?? "").Where(name => name.Length > 0).ToArray());
    }

    public async Task RemoveSfuSessionAsync(string sessionId, CancellationToken cancellationToken)
    {
        var db = _connection.GetDatabase();
        await db.KeyDeleteAsync([SfuSessionKeyPrefix + sessionId, SfuTracksKeyPrefix + sessionId]);
    }

    public async Task AddSfuPublishedTracksAsync(string sessionId, IReadOnlyCollection<string> trackNames, TimeSpan ttl, CancellationToken cancellationToken)
    {
        if (trackNames.Count == 0) return;
        var db = _connection.GetDatabase();
        if (!await db.KeyExistsAsync(SfuSessionKeyPrefix + sessionId)) return;
        await db.SetAddAsync(SfuTracksKeyPrefix + sessionId, trackNames.Select(name => (RedisValue)name).ToArray());
        await db.KeyExpireAsync(SfuTracksKeyPrefix + sessionId, ttl);
        await db.KeyExpireAsync(SfuSessionKeyPrefix + sessionId, ttl);
    }

    public async Task RemoveSfuPublishedTracksAsync(string sessionId, IReadOnlyCollection<string> trackNames, CancellationToken cancellationToken)
    {
        if (trackNames.Count == 0) return;
        var db = _connection.GetDatabase();
        await db.SetRemoveAsync(SfuTracksKeyPrefix + sessionId, trackNames.Select(name => (RedisValue)name).ToArray());
    }

    private static T? DeserializeOrNull<T>(RedisValue value) where T : class
    {
        if (value.IsNullOrEmpty) return null;
        try { return JsonSerializer.Deserialize<T>((string)value!, WireOptions); }
        catch (JsonException) { return null; } // valor corrompido/formato antigo — trata como ausente em vez de derrubar o request
    }

    private static T? DeserializeScriptResult<T>(RedisResult result) where T : class
    {
        if (result.IsNull) return null;
        var text = (string?)result;
        if (string.IsNullOrEmpty(text) || text == "0") return null; // Lua `false`/`0` vira string vazia ou "0" dependendo do driver
        try { return JsonSerializer.Deserialize<T>(text, WireOptions); }
        catch (JsonException) { return null; }
    }

    public void Dispose() => _connection.Dispose();

    private sealed class Unsubscriber(Action dispose) : IDisposable
    {
        public void Dispose() => dispose();
    }
}

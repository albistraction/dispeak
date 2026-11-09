using System.Threading.Channels;

namespace Circulo.Api;

// `Test_Enqueue` abaixo usa o `InternalsVisibleTo("Circulo.Api.Tests")` já
// declarado em VoiceSignaling.cs (um único assembly attribute por par de
// assemblies é suficiente).

/// Ponte entre `VoiceSignalingRegistry.RosterChanged` (evento síncrono, local
/// ao processo — ver VoiceSignaling.cs) e o push do hub de workspace
/// (WorkspaceRealtimeRegistry), extraída do inline que existia em Program.cs
/// para ficar testável isoladamente (ver VoiceRosterBridgeTests.cs).
///
/// Corrige um bug real: a versão anterior disparava `_ = Task.Run(...)`
/// INDEPENDENTE a cada evento — sem nenhuma relação de ordem entre eles, uma
/// consulta de banco (`resolveMemberIds`) mais lenta para um evento "Joined"
/// podia ser ultrapassada por um "Left" mais rápido do MESMO canal, entregando
/// ao cliente a sequência errada (`Left` antes de `Joined`/`Updated`) e fazendo
/// uma sessão nova "sumir" da sidebar até o próximo evento corrigir sozinho —
/// o pisca-pisca relatado em produção. Aqui, um ÚNICO consumidor (`Channel<T>`
/// com leitor único) processa estritamente na ordem de chegada: o evento N+1
/// só começa a ser resolvido/empurrado depois que o N terminou por completo.
public sealed class VoiceRosterBridge : IDisposable
{
    private readonly Channel<VoiceRosterChange> _events = Channel.CreateUnbounded<VoiceRosterChange>(new UnboundedChannelOptions { SingleReader = true, SingleWriter = false });
    private readonly Func<Guid, CancellationToken, Task<IReadOnlyList<Guid>>> _resolveMemberIds;
    private readonly Func<IEnumerable<Guid>, string, object?, Task> _push;
    private readonly Action<Exception>? _onError;
    private readonly Task _consumer;

    public VoiceRosterBridge(
        VoiceSignalingRegistry registry,
        Func<Guid, CancellationToken, Task<IReadOnlyList<Guid>>> resolveMemberIds,
        Func<IEnumerable<Guid>, string, object?, Task> push,
        Action<Exception>? onError = null)
    {
        _resolveMemberIds = resolveMemberIds;
        _push = push;
        _onError = onError;
        registry.RosterChanged += change => _events.Writer.TryWrite(change);
        _consumer = Task.Run(ConsumeAsync);
    }

    /// Seam só para teste: injeta eventos diretamente, sem precisar de um
    /// VoiceSignalingRegistry real conectado.
    internal bool Test_Enqueue(VoiceRosterChange change) => _events.Writer.TryWrite(change);

    private async Task ConsumeAsync()
    {
        await foreach (var change in _events.Reader.ReadAllAsync())
        {
            try
            {
                var memberIds = await _resolveMemberIds(change.Presence.ChannelId, CancellationToken.None);
                var kind = change.Kind switch { VoiceRosterChangeKind.Left => "left", VoiceRosterChangeKind.Joined => "joined", _ => "updated" };
                await _push(memberIds, "voice_roster_changed", new { kind, revision = change.Revision, rosterEpoch = change.Epoch, member = BuildVoiceMemberPayload(change.Presence) });
            }
            catch (Exception error)
            {
                _onError?.Invoke(error);
            }
        }
    }

    /// Completa `CallStartedAt` por canal num snapshot já agregado (REST
    /// `/api/voice/presence`): o menor `CallStartedAt` conhecido entre os
    /// membros do canal vence (o registro do processo que viu a sala passar
    /// de 0 para 1); sem nenhum (linhas frias do Postgres, sessão em outra
    /// réplica), cai no menor `JoinedAt` dos participantes atuais. Todos os
    /// membros do mesmo canal saem com o MESMO valor.
    public static IReadOnlyList<VoicePresence> WithCallStartedAt(IEnumerable<VoicePresence> members)
    {
        var list = members.ToArray();
        var startedAtByChannel = list.GroupBy(member => member.ChannelId).ToDictionary(group => group.Key, group => group.Min(member => member.CallStartedAt) ?? group.Min(member => member.JoinedAt));
        return list.Select(member => member with { CallStartedAt = startedAtByChannel[member.ChannelId] }).ToArray();
    }

    /// Compartilhado com o endpoint REST `/api/voice/presence` (Program.cs) —
    /// uma única definição do shape público de um membro de voz.
    public static object BuildVoiceMemberPayload(VoicePresence presence) => new
    {
        channelId = presence.ChannelId,
        userId = presence.UserId,
        // Guid.Empty (default de VoicePresence.SessionId) vira null pro
        // frontend — tratado como "sem identidade de sessão conhecida" (ex.:
        // linha fria só do Postgres), nunca como uma sessão real.
        sessionId = presence.SessionId == Guid.Empty ? null : presence.SessionId.ToString(),
        displayName = presence.DisplayName,
        avatarUrl = presence.AvatarUrl,
        accentColor = presence.AccentColor,
        level = presence.Level,
        muted = presence.Muted,
        outputMuted = presence.OutputMuted,
        joinedAt = presence.JoinedAt,
        callStartedAt = presence.CallStartedAt,
        lastSeen = presence.LastSeen,
        screenSharing = presence.ScreenSharing,
        syncSession = presence.SyncSession,
        syncSessionConductor = presence.SyncSessionConductor,
    };

    /// Descarta o consumidor de fundo — só usado para não deixar uma tarefa
    /// órfã em cenários de teste; em produção a ponte vive pela vida inteira
    /// do processo (nunca é descartada).
    public void Dispose() => _events.Writer.TryComplete();
}

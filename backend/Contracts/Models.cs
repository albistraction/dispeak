namespace Circulo.Api;

public sealed record RegisterRequest(string DisplayName, string Username, string Email, string Password);
public sealed record LoginRequest(string Email, string Password);
public sealed record ForgotPasswordRequest(string Email);
public sealed record ResetPasswordRequest(string Token, string Password);
public sealed record ChangePasswordRequest(string CurrentPassword, string NewPassword);
public sealed record ApproveRequest(Guid UserId);

public sealed record AppUser(
    Guid Id,
    string DisplayName,
    string Email,
    string Role,
    string Status,
    DateTimeOffset CreatedAt,
    string? AvatarUrl = null,
    string? BannerUrl = null,
    string? Bio = null,
    string AccentColor = "#68806e",
    string Username = "",
    string PresenceStatus = "online"
);

public sealed record StoredUser(
    AppUser User,
    byte[] PasswordHash,
    byte[] PasswordSalt,
    int PasswordIterations
);

public sealed record RegistrationResult(AppUser User, string? ApprovalToken, bool Created);
public sealed record PasswordResetDelivery(string Email, string DisplayName, string Token);

public sealed record UpdateProfileRequest(string DisplayName, string? Bio, string? AvatarUrl, string? BannerUrl, string? AccentColor);
public sealed record UpdatePresenceStatusRequest(string Status);
/// <summary>Presença efetiva após um sinal de vida; Changed = os outros passam a ver outro estado.</summary>
public sealed record PresenceTouch(string Status, bool Changed);
public sealed record PresenceHeartbeatRequest(Guid SessionId, DateTimeOffset LastActivityAt);
public enum LeaveServerResult { NotMember, Owner, Left }
public sealed record CreateServerRequest(string Name, string? Description = null, string? IconUrl = null, string? BannerUrl = null, string? AccentColor = null);
public sealed record UpdateServerProfileRequest(string Name, string? Description, string? IconUrl, string? BannerUrl, string? AccentColor);
public sealed record CreateChannelRequest(string Name, string Kind);
public sealed record RenameChannelRequest(string Name);
public enum RemoveMemberResult { NotAllowed, NotMember, Owner, Removed }
public sealed record PostMessageRequest(string Body, string? MediaUrl = null, string? MediaKind = null, Guid? ReplyToMessageId = null);
public sealed record BugReportRequest(string Title, string Description);
// Relatório automático de transmissão ruim (ADR 0006): uma parte (quem assiste ou quem transmite) com o log de estatísticas.
public sealed record QualityReportRequest(string? ReportId, string? Role, Guid BroadcasterUserId, string? StreamId, string? Summary, string? Log, string? Kind = null);
public sealed record QualityReportPartKey(Guid AuthorId, string Role);
public sealed record QualityReportState(DateTimeOffset? EmailedAt, string? SkippedReason, IReadOnlyCollection<QualityReportPartKey> Parts);
public sealed record PendingQualityReport(Guid Id, DateTimeOffset CreatedAt, bool HasViewer, bool HasSender, string Kind = QualityReportRules.KindQuality);
public sealed record QualityReportPartView(Guid AuthorId, string AuthorName, string Role, string ClientReportId, string Summary, string Log, DateTimeOffset CreatedAt);
public sealed record QualityReportEmail(Guid Id, Guid RoomId, Guid BroadcasterId, string BroadcasterName, string StreamId, DateTimeOffset CreatedAt, IReadOnlyList<QualityReportPartView> Parts, string Kind = QualityReportRules.KindQuality);
public sealed record EmailAttachment(string FileName, string Content);
public sealed record EditMessageRequest(string Body);
public sealed record ToggleMessageReactionRequest(string Kind, string Value);
public sealed record MessageReaction(string Kind, string Value, int Count, bool ReactedByMe);
public sealed record MessageReply(Guid Id, Guid UserId, string DisplayName, string Body, string? MediaKind);
public sealed record CommunityChannel(Guid Id, Guid ServerId, string Name, string Kind, Guid CreatedBy, DateTimeOffset CreatedAt);
public sealed record ServerCounts(int MemberCount, int OnlineCount);
public sealed record CommunityServer(Guid Id, string Name, Guid OwnerId, DateTimeOffset CreatedAt, IReadOnlyList<CommunityChannel> Channels, string? Description = null, string? IconUrl = null, string? BannerUrl = null, string AccentColor = "#68806e");
public sealed record ChannelMessage(Guid Id, Guid ChannelId, Guid UserId, string DisplayName, string Body, DateTimeOffset CreatedAt, string? MediaUrl = null, string? MediaKind = null, IReadOnlyList<MessageReaction>? Reactions = null, DateTimeOffset? EditedAt = null, MessageReply? ReplyTo = null);
public sealed record CreateDirectConversationRequest(Guid UserId);
// LastMessageAt (2026-11-12): hora da última mensagem da conversa (null = nenhuma); a lista de conversas diretas
// ordena por ela, a mais recente primeiro.
public sealed record DirectConversation(Guid Id, Guid OtherUserId, string OtherDisplayName, DateTimeOffset CreatedAt, string? OtherAvatarUrl = null, string? OtherBio = null, string AccentColor = "#68806e", DateTimeOffset? LastMessageAt = null);
public sealed record CreateFriendRequest(Guid UserId);
public sealed record FriendSummary(Guid Id, string DisplayName, string Username, string? AvatarUrl, string? Bio, string AccentColor, string PresenceStatus);
public sealed record FriendRequestSummary(Guid Id, Guid UserId, string DisplayName, string Username, string? AvatarUrl, DateTimeOffset CreatedAt);
public sealed record FriendOverview(IReadOnlyList<FriendSummary> Friends, IReadOnlyList<FriendRequestSummary> Incoming, IReadOnlyList<FriendRequestSummary> Outgoing);
public sealed record UserSearchResult(Guid Id, string DisplayName, string Username, string? AvatarUrl, string? Bio, string AccentColor, string PresenceStatus, string Relationship);
public sealed record MentionCandidate(Guid Id, string DisplayName, string Username, string? AvatarUrl);
public sealed record MentionNotification(Guid Id, Guid SenderUserId, string SenderDisplayName, string SenderUsername, string? SenderAvatarUrl, string Body, string SourceKind, Guid SourceId, Guid? ServerId, string SourceName, DateTimeOffset CreatedAt, DateTimeOffset? ReadAt);
public sealed record ServerInvite(string Token, Guid ServerId, DateTimeOffset ExpiresAt);
public sealed record InvitePreviewServer(Guid Id, string Name, string? Description, string? IconUrl, string? BannerUrl, int MemberCount, InvitePreviewChannel? Channel = null);
public sealed record InvitePreviewChannel(Guid Id, string Name, IReadOnlyList<string> VoiceMembers);
public sealed record ServerMember(Guid Id, string DisplayName, string Username, string? AvatarUrl, string AccentColor, string PresenceStatus, bool IsOwner, DateTimeOffset JoinedAt, IReadOnlyList<Guid>? RoleIds = null);
// Cargo de servidor (tag de membro): posição maior = mais alto; Hoist = grupo próprio na lista de membros.
public sealed record ServerRole(Guid Id, Guid ServerId, string Name, string? Color, int Position, bool Hoist, DateTimeOffset CreatedAt, int MemberCount = 0);
public sealed record CreateServerRoleRequest(string Name, string? Color = null, bool Hoist = false);
public sealed record UpdateServerRoleRequest(string Name, string? Color = null, bool Hoist = false);
public sealed record ReorderServerRolesRequest(IReadOnlyList<Guid> RoleIds);
public sealed record PrivateCall(Guid Id, Guid ConversationId, Guid CallerId, string CallerDisplayName, Guid CalleeId, string CalleeDisplayName, string Status, DateTimeOffset CreatedAt, DateTimeOffset? AnsweredAt, DateTimeOffset? EndedAt);
public sealed record DirectMessage(Guid Id, Guid ConversationId, Guid UserId, string DisplayName, string Body, DateTimeOffset CreatedAt, string? MediaUrl, string? MediaKind, IReadOnlyList<MessageReaction>? Reactions = null, DateTimeOffset? EditedAt = null, MessageReply? ReplyTo = null);
public sealed record CreateStickerRequest(string Name, string Url);
public sealed record ImportMediaRequest(string? Url);
public sealed record ResolveMediaRequest(string? Url);
public sealed record UserSticker(Guid Id, Guid UserId, string Name, string Url, DateTimeOffset CreatedAt);
public sealed record VoicePresenceRequest(int Level, bool Muted, bool OutputMuted, bool ScreenSharing = false, bool SyncSession = false, bool SyncSessionConductor = false);
// SessionId identifica a conexão WebSocket individual (ver VoiceSignalingRegistry.Client)
// que originou esta amostra — default Guid.Empty para quem veio só do Postgres
// (voice_presence, sem noção de sessão viva), nunca para quem veio do roster
// em memória (VoiceSignalingRegistry.ListPresence/Snapshot sempre preenche).
// É o que permite ao frontend distinguir múltiplas sessões do MESMO usuário
// (duas abas, dois dispositivos) em vez de agregar tudo só por UserId — ver
// app/workspace-client/voice-roster.ts.
// CallStartedAt é o instante em que a CHAMADA do canal começou (a sala passou
// de 0 para 1 participante) — igual para todos, não o JoinedAt de quem está
// sendo descrito. Nulo quando a origem não sabe (linha fria do Postgres);
// VoiceRosterBridge.WithCallStartedAt completa pelo menor JoinedAt do canal.
public sealed record VoicePresence(Guid ChannelId, Guid UserId, string DisplayName, int Level, bool Muted, bool OutputMuted, DateTimeOffset JoinedAt, DateTimeOffset LastSeen, string? AvatarUrl = null, string AccentColor = "#68806e", bool ScreenSharing = false, bool SyncSession = false, bool SyncSessionConductor = false, Guid SessionId = default, DateTimeOffset? CallStartedAt = null);

// Corpo opcional do POST .../signal-ticket — "desktop" ou "web" (ver
// app/concord-desktop.ts isConcordDesktop()); ausente/nulo/qualquer outro
// valor é tratado como "web" por VoiceSignalingRegistry.CreateTicketAsync,
// para compatibilidade com clientes antigos que ainda não enviam corpo.
public sealed record SignalTicketRequest(string? Platform = null);

public sealed record FrontendVersionInfo(string Version, string? Commit, DateTimeOffset? BuiltAt);
public sealed record DesktopUpdateManifest(string Version, string MinimumVersion, string DownloadUrl, string Sha256, bool Mandatory, DateTimeOffset PublishedAt, string? FeedUrl = null, string? LinuxDownloadUrl = null);
public sealed record FilmesJrProgressRequest(int? SeasonNumber, int? EpisodeNumber, double PositionSeconds, double? DurationSeconds = null);
public sealed record FilmesJrProgress(string TitleId, int? SeasonNumber, int? EpisodeNumber, double PositionSeconds, double? DurationSeconds, DateTimeOffset UpdatedAt);

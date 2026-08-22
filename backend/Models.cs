namespace Circulo.Api;

public sealed record RegisterRequest(string DisplayName, string Email, string Password);
public sealed record LoginRequest(string Email, string Password);
public sealed record ApproveRequest(Guid UserId);

public sealed record AppUser(
    Guid Id,
    string DisplayName,
    string Email,
    string Role,
    string Status,
    DateTimeOffset CreatedAt
);

public sealed record StoredUser(
    AppUser User,
    byte[] PasswordHash,
    byte[] PasswordSalt,
    int PasswordIterations
);

public sealed record RegistrationResult(AppUser User, string? ApprovalToken, bool Created);

public sealed record CreateServerRequest(string Name);
public sealed record CreateChannelRequest(string Name, string Kind);
public sealed record PostMessageRequest(string Body);
public sealed record CommunityChannel(Guid Id, Guid ServerId, string Name, string Kind, Guid CreatedBy, DateTimeOffset CreatedAt);
public sealed record CommunityServer(Guid Id, string Name, Guid OwnerId, DateTimeOffset CreatedAt, IReadOnlyList<CommunityChannel> Channels);
public sealed record ChannelMessage(Guid Id, Guid ChannelId, Guid UserId, string DisplayName, string Body, DateTimeOffset CreatedAt);
public sealed record VoicePresenceRequest(int Level, bool Muted);
public sealed record VoicePresence(Guid ChannelId, Guid UserId, string DisplayName, int Level, bool Muted, DateTimeOffset JoinedAt, DateTimeOffset LastSeen);
public sealed record VoiceRtcJoinRequest(Guid SessionId);
public sealed record VoiceRtcSignalRequest(Guid SessionId, Guid TargetSessionId, string Type, string Description);
public sealed record VoiceRtcPeer(Guid SessionId, Guid UserId, string DisplayName);
public sealed record VoiceRtcSignal(long Id, Guid SenderSessionId, string Type, string Description);

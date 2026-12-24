export type PresenceStatus = "online" | "away" | "busy" | "do_not_disturb" | "invisible";
export type User = { id: string; displayName: string; username: string; email: string; role: "admin" | "member"; status: string; presenceStatus: PresenceStatus; createdAt: string; avatarUrl?: string | null; bannerUrl?: string | null; bio?: string | null; accentColor?: string };
export type Channel = { id: string; serverId: string; name: string; kind: "text" | "voice"; createdBy: string; createdAt: string };
export type Server = { id: string; name: string; ownerId: string; createdAt: string; channels: Channel[]; description?: string | null; iconUrl?: string | null; bannerUrl?: string | null; accentColor?: string };
export type DirectConversation = { id: string; otherUserId: string; otherDisplayName: string; createdAt: string; otherAvatarUrl?: string | null; otherBio?: string | null; accentColor?: string; lastMessageAt?: string | null };
export type FriendSummary = { id: string; displayName: string; username: string; avatarUrl?: string | null; bio?: string | null; accentColor?: string; presenceStatus: PresenceStatus };
export type FriendRequestSummary = { id: string; userId: string; displayName: string; username: string; avatarUrl?: string | null; createdAt: string };
export type FriendOverview = { friends: FriendSummary[]; incoming: FriendRequestSummary[]; outgoing: FriendRequestSummary[] };
export type UserSearchResult = FriendSummary & { relationship: "none" | "friend" | "incoming" | "outgoing" };
export type MentionNotification = { id: string; senderUserId: string; senderDisplayName: string; senderUsername: string; senderAvatarUrl?: string | null; body: string; sourceKind: "channel" | "direct"; sourceId: string; serverId?: string | null; sourceName: string; createdAt: string; readAt?: string | null };
export type PrivateCall = { id: string; conversationId: string; callerId: string; callerDisplayName: string; calleeId: string; calleeDisplayName: string; status: "ringing" | "accepted" | "rejected" | "ended"; createdAt: string; answeredAt?: string | null; endedAt?: string | null };
// sessionId identifica a CONEXÃO individual (WebSocket de sinalização de voz
// ou sessão do hub de workspace), não só a conta — permite duas abas/
// dispositivos do mesmo usuário coexistirem na sidebar sem que a saída de uma
// apague a outra (ver app/workspace-client/voice-roster.ts). Ausente/vazio só
// em payloads que não carregam identidade de sessão (ex.: linha fria só do
// Postgres, sem sessão de socket viva conhecida).
export type VoiceMember = { channelId: string; userId: string; sessionId?: string | null; displayName: string; avatarUrl?: string | null; accentColor?: string; level: number; muted: boolean; outputMuted: boolean; joinedAt: string; callStartedAt?: string | null; lastSeen: string; screenSharing?: boolean; syncSession?: boolean; syncSessionConductor?: boolean };
export type ServerMember = { id: string; displayName: string; username: string; avatarUrl?: string | null; accentColor?: string; presenceStatus: PresenceStatus; isOwner: boolean; joinedAt: string; roleIds?: string[] };
/** Cargo do servidor (tag de membro): `position` maior = mais alto; `hoist` = grupo próprio na lista de membros. */
export type ServerRole = { id: string; serverId: string; name: string; color?: string | null; position: number; hoist: boolean; createdAt: string; memberCount: number };
export type MicrophoneOption = { deviceId: string; label: string };
export type InvitePreviewChannel = { id: string; name: string; voiceMembers: string[] };
export type InvitePreviewServer = { id: string; name: string; description?: string | null; iconUrl?: string | null; bannerUrl?: string | null; memberCount: number; channel?: InvitePreviewChannel | null };
export type PendingInvite = { token: string; server: InvitePreviewServer };
export type DeleteTarget =
  | { kind: "server"; id: string; name: string }
  | { kind: "leave-server"; id: string; name: string }
  | { kind: "channel"; id: string; serverId: string; name: string; channelKind: "text" | "voice" }
  | { kind: "member"; id: string; serverId: string; name: string }
  | { kind: "friend"; id: string; name: string };

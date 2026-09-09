"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRightFromBracket, faBars, faBell, faCamera, faCheck, faChevronDown, faChevronRight, faComment, faCopy, faDisplay, faEllipsisVertical, faFilm, faGear, faHeadphones, faMagnifyingGlass, faMicrophone, faMicrophoneSlash, faMoon, faPaperPlane, faPen, faPhone, faPhoneSlash, faPlus, faSun, faTowerBroadcast, faTrashCan, faUserPlus, faUsers, faVideo, faVideoSlash, faVolumeHigh, faVolumeXmark, faWaveSquare, faXmark } from "@fortawesome/free-solid-svg-icons";
import { API_URL, api } from "./api-client";
import { ensureConcordDesktopBridge } from "./concord-desktop";
import { displayedMediaUrl as resolveDisplayedMediaUrl } from "./media-url";
import { dismissOnBackdrop, useEscapeClose } from "./overlay-utils";
import RoomClient, { type RoomClientHandle, type VoiceConnectionStats } from "./room-client";
import { playUiSound, primeUiSounds } from "./ui-sounds";
import { DEFAULT_VOICE_SETTINGS, normalizeVoiceSettings, type VoiceSettings } from "./voice-settings";

type PresenceStatus = "online" | "away" | "busy" | "do_not_disturb" | "invisible";
export type User = { id: string; displayName: string; username: string; email: string; role: "admin" | "member"; status: string; presenceStatus: PresenceStatus; createdAt: string; avatarUrl?: string | null; bannerUrl?: string | null; bio?: string | null; accentColor?: string };
type Channel = { id: string; serverId: string; name: string; kind: "text" | "voice"; createdBy: string; createdAt: string };
type Server = { id: string; name: string; ownerId: string; createdAt: string; channels: Channel[]; description?: string | null; iconUrl?: string | null; bannerUrl?: string | null; accentColor?: string };
type DirectConversation = { id: string; otherUserId: string; otherDisplayName: string; createdAt: string; otherAvatarUrl?: string | null; otherBio?: string | null; accentColor?: string };
type FriendSummary = { id: string; displayName: string; username: string; avatarUrl?: string | null; bio?: string | null; accentColor?: string; presenceStatus: PresenceStatus };
type FriendRequestSummary = { id: string; userId: string; displayName: string; username: string; avatarUrl?: string | null; createdAt: string };
type FriendOverview = { friends: FriendSummary[]; incoming: FriendRequestSummary[]; outgoing: FriendRequestSummary[] };
type UserSearchResult = FriendSummary & { relationship: "none" | "friend" | "incoming" | "outgoing" };
type MentionNotification = { id: string; senderUserId: string; senderDisplayName: string; senderUsername: string; senderAvatarUrl?: string | null; body: string; sourceKind: "channel" | "direct"; sourceId: string; serverId?: string | null; sourceName: string; createdAt: string; readAt?: string | null };
type PrivateCall = { id: string; conversationId: string; callerId: string; callerDisplayName: string; calleeId: string; calleeDisplayName: string; status: "ringing" | "accepted" | "rejected" | "ended"; createdAt: string; answeredAt?: string | null; endedAt?: string | null };
export type VoiceMember = { channelId: string; userId: string; displayName: string; avatarUrl?: string | null; accentColor?: string; level: number; muted: boolean; outputMuted: boolean; joinedAt: string; lastSeen: string };
type ServerMember = { id: string; displayName: string; username: string; avatarUrl?: string | null; accentColor?: string; presenceStatus: PresenceStatus; isOwner: boolean; joinedAt: string };
type MicrophoneOption = { deviceId: string; label: string };
export type InvitePreviewChannel = { id: string; name: string; voiceMembers: string[] };
export type InvitePreviewServer = { id: string; name: string; description?: string | null; iconUrl?: string | null; bannerUrl?: string | null; memberCount: number; channel?: InvitePreviewChannel | null };
type PendingInvite = { token: string; server: InvitePreviewServer };
type DeleteTarget =
  | { kind: "server"; id: string; name: string }
  | { kind: "channel"; id: string; serverId: string; name: string; channelKind: "text" | "voice" }
  | { kind: "friend"; id: string; name: string };
const REALTIME_PRESENCE_GRACE_MS = 12_000;
const USER_PRESENCE_HEARTBEAT_MS = 20_000;
const USER_PRESENCE_IDLE_MS = 5 * 60_000;
const EMPTY_FRIENDS: FriendOverview = { friends: [], incoming: [], outgoing: [] };
const MEDIA_CDN_URL = (process.env.NEXT_PUBLIC_MEDIA_CDN_URL ?? "").replace(/\/$/, "");
const profileMediaUrl = (url?: string | null) => url ? resolveDisplayedMediaUrl(url, MEDIA_CDN_URL, API_URL) : "";
const PRESENCE_LABELS: Record<PresenceStatus, string> = { online: "Disponível", away: "Ausente", busy: "Ocupado", do_not_disturb: "Não incomodar", invisible: "Offline" };
const CHANNEL_LIST_MIN_WIDTH = 248;
const CHANNEL_LIST_MAX_WIDTH = 480;
const CHANNEL_LIST_DEFAULT_WIDTH = 328;
const CHANNEL_LIST_WIDTH_KEY = "concord-channel-list-width";

function ProfileAvatar({ name, url, accent, className = "" }: { name: string; url?: string | null; accent?: string; className?: string }) {
  return <span className={`profile-avatar ${className}`} style={{ "--profile-accent": accent || "#68806e" } as React.CSSProperties}>{url ? <img src={profileMediaUrl(url)} alt="" /> : <span>{name.slice(0, 2).toUpperCase()}</span>}</span>;
}

export default function WorkspaceClient({ user, onLogout, adminPanel }: { user: User; onLogout: () => void; adminPanel?: React.ReactNode }) {
  const [profileUser, setProfileUser] = useState(user);
  const [servers, setServers] = useState<Server[]>([]);
  const [serverId, setServerId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [social, setSocial] = useState<FriendOverview>(EMPTY_FRIENDS);
  const [directConversations, setDirectConversations] = useState<DirectConversation[]>([]);
  const [directId, setDirectId] = useState("");
  const [workspaceMode, setWorkspaceMode] = useState<"servers" | "friends">("servers");
  const [privateCall, setPrivateCall] = useState<PrivateCall | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [serverMenuOpen, setServerMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [mentionNotifications, setMentionNotifications] = useState<MentionNotification[]>([]);
  const [profileView, setProfileView] = useState<User | null>(null);
  const [profileAnchor, setProfileAnchor] = useState<{ left: number; top: number } | null>(null);
  const [ownProfileOpen, setOwnProfileOpen] = useState(false);
  const [presenceMenuOpen, setPresenceMenuOpen] = useState(false);
  const [profileIdCopied, setProfileIdCopied] = useState(false);
  const [friendSearch, setFriendSearch] = useState("");
  const [friendSearchResult, setFriendSearchResult] = useState<UserSearchResult | null>(null);
  const [friendSearchStatus, setFriendSearchStatus] = useState<"idle" | "loading" | "found" | "missing">("idle");
  const [friendSearchError, setFriendSearchError] = useState("");
  const [friendsTab, setFriendsTab] = useState<"online" | "all" | "pending">("online");
  const [friendsFilter, setFriendsFilter] = useState("");
  const [friendMenuFor, setFriendMenuFor] = useState("");
  const [memberVolumeMenu, setMemberVolumeMenu] = useState<{ userId: string; displayName: string; left: number; top: number } | null>(null);
  const [dialog, setDialog] = useState<"server" | "text" | "voice" | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [channelDrawerOpen, setChannelDrawerOpen] = useState(false); // sidebar de canais em drawer, só ≤760px — ver .channel-list.drawer-open no CSS
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [invitingFriendId, setInvitingFriendId] = useState("");
  const [pendingInvite, setPendingInvite] = useState<PendingInvite | null>(null);
  const [pendingVoiceJoin, setPendingVoiceJoin] = useState<{ serverId: string; channelId: string } | null>(null);
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState("");
  const [voiceElapsedSeconds, setVoiceElapsedSeconds] = useState(0);
  const voiceJoinedAtRef = useRef<number | null>(null);
  const [activeVoicePrivate, setActiveVoicePrivate] = useState(false);
  const [voiceMembers, setVoiceMembers] = useState<VoiceMember[]>([]);
  const [masterVolume, setMasterVolume] = useState(1);
  const [memberVolumes, setMemberVolumes] = useState<Record<string, number>>({});
  const [micGain, setMicGain] = useState(1);
  const [quickAudioMenu, setQuickAudioMenu] = useState<"mic" | "output" | "">("");
  const [connectionStatsOpen, setConnectionStatsOpen] = useState(false);
  const [connectionStats, setConnectionStats] = useState<VoiceConnectionStats | null>(null);
  const [connectionStatsLoading, setConnectionStatsLoading] = useState(false);
  const [micTestActive, setMicTestActive] = useState(false);
  const [localVoiceLevel, setLocalVoiceLevel] = useState(0);
  const [, setLocalSpeaking] = useState(false);
  const [microphones, setMicrophones] = useState<MicrophoneOption[]>([]);
  const [selectedMicrophone, setSelectedMicrophone] = useState("");
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [outputMuted, setOutputMuted] = useState(false);
  const [joinMicMuted, setJoinMicMuted] = useState(false);
  const [joinOutputMuted, setJoinOutputMuted] = useState(false);
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<VoiceSettings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"profile" | "voice">("profile");
  const settingsDirtyRef = useRef(false);
  const settingsApplyTimeoutRef = useRef<number | null>(null);
  const [profileDraft, setProfileDraft] = useState({ displayName: user.displayName, bio: user.bio ?? "", avatarUrl: user.avatarUrl ?? "", bannerUrl: user.bannerUrl ?? "", accentColor: user.accentColor ?? "#68806e" });
  const [serverDraft, setServerDraft] = useState<{ name: string; description: string; iconUrl: string; bannerUrl: string; accentColor: string } | null>(null);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);
  const [profileUploading, setProfileUploading] = useState<"avatar" | "banner" | "server-icon" | "server-banner" | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [channelListWidth, setChannelListWidth] = useState(CHANNEL_LIST_DEFAULT_WIDTH);
  const channelListWidthRef = useRef(CHANNEL_LIST_DEFAULT_WIDTH);
  const [mediaState, setMediaState] = useState({ screen: false, camera: false, movie: false });
  const roomRef = useRef<RoomClientHandle>(null);
  const directRoomRef = useRef<RoomClientHandle>(null);
  const localVoiceRef = useRef({ level: 0, muted: false, outputMuted: false });
  const activeVoiceChannelRef = useRef("");
  const presenceHeartbeatPendingRef = useRef<Promise<void> | null>(null);
  const realtimePresenceRef = useRef(new Map<string, { member: VoiceMember; receivedAt: number }>());
  const departedPresenceRef = useRef(new Map<string, number>());
  const privateCallRef = useRef<PrivateCall | null>(null);
  const incomingRequestIdsRef = useRef<Set<string> | null>(null);
  const unreadMentionIdsRef = useRef<Set<string> | null>(null);

  function applySocialOverview(overview: FriendOverview) {
    const previous = incomingRequestIdsRef.current;
    if (previous && overview.incoming.some((request) => !previous.has(request.id))) playUiSound("message");
    incomingRequestIdsRef.current = new Set(overview.incoming.map((request) => request.id));
    setSocial(overview);
  }

  function applyMentionNotifications(notifications: MentionNotification[]) {
    const unread = notifications.filter((item) => !item.readAt);
    const previous = unreadMentionIdsRef.current;
    if (previous && unread.some((item) => !previous.has(item.id))) playUiSound("message");
    unreadMentionIdsRef.current = new Set(unread.map((item) => item.id));
    setMentionNotifications(notifications);
  }

  function clearInviteHash() {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    hash.delete("invite");
    hash.delete("channel");
    window.history.replaceState(null, "", `${window.location.pathname}${hash.toString() ? `#${hash}` : ""}`);
  }

  async function confirmPendingInvite() {
    if (!pendingInvite) return;
    const invite = pendingInvite.token;
    const targetChannel = pendingInvite.server.channel;
    clearInviteHash();
    try {
      await api(`/api/invites/${encodeURIComponent(invite)}/accept`, { method: "POST" });
      setPendingInvite(null);
      await load();
      if (targetChannel) {
        setWorkspaceMode("servers");
        setServerId(pendingInvite.server.id);
        setChannelId(targetChannel.id);
        setPendingVoiceJoin({ serverId: pendingInvite.server.id, channelId: targetChannel.id });
      }
    } catch (caught) {
      setPendingInvite(null);
      setError(caught instanceof Error ? caught.message : "Este convite não é mais válido.");
    }
  }

  function cancelPendingInvite() {
    clearInviteHash();
    setPendingInvite(null);
  }

  async function load() {
    try {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const invite = hash.get("invite");
      const inviteChannel = hash.get("channel");
      if (invite) {
        try {
          const query = inviteChannel ? `?channel=${encodeURIComponent(inviteChannel)}` : "";
          const preview = await api<{ server: InvitePreviewServer }>(`/api/invites/${encodeURIComponent(invite)}/preview${query}`, { cache: "no-store" });
          setPendingInvite({ token: invite, server: preview.server });
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : "Este convite não é mais válido.");
          clearInviteHash();
        }
      }
      const [result, social] = await Promise.all([
        api<{ servers: Server[] }>("/api/servers"),
        Promise.all([api<FriendOverview>("/api/friends"), api<{ conversations: DirectConversation[] }>("/api/direct")]),
      ]);
      setServers(result.servers);
      applySocialOverview(social[0]);
      setDirectConversations(social[1].conversations);
      const hashChannel = new URLSearchParams(window.location.hash.slice(1)).get("channel");
      const target = result.servers.flatMap((server) => server.channels).find((channel) => channel.id === hashChannel);
      const nextServer = target?.serverId ?? (serverId || result.servers[0]?.id || "");
      setServerId(nextServer);
      const available = result.servers.find((server) => server.id === nextServer)?.channels ?? [];
      setChannelId(target?.id ?? (available.some((channel) => channel.id === channelId) ? channelId : available[0]?.id ?? ""));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Falha ao carregar servidores."); }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const saved = localStorage.getItem("concord-theme");
    setTheme(saved === "dark" || saved === "light" ? saved : (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  }, []);
  useEffect(() => {
    const saved = Number(localStorage.getItem(CHANNEL_LIST_WIDTH_KEY));
    if (!saved) return;
    const clamped = Math.min(CHANNEL_LIST_MAX_WIDTH, Math.max(CHANNEL_LIST_MIN_WIDTH, saved));
    channelListWidthRef.current = clamped;
    setChannelListWidth(clamped);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    if (!serverMenuOpen && !notificationsOpen && !ownProfileOpen && !profileView && !friendMenuFor && !memberVolumeMenu && !quickAudioMenu && !connectionStatsOpen && !channelDrawerOpen) return;
    const closeAllFloatingPanels = () => {
      setServerMenuOpen(false);
      setNotificationsOpen(false);
      setOwnProfileOpen(false);
      setPresenceMenuOpen(false);
      setProfileView(null);
      setProfileAnchor(null);
      setFriendMenuFor("");
      setMemberVolumeMenu(null);
      setQuickAudioMenu("");
      setConnectionStatsOpen(false);
      setChannelDrawerOpen(false);
    };
    const dismissFloatingPanels = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (serverMenuOpen && !target.closest(".server-inbox-panel, .server-inbox-trigger")) setServerMenuOpen(false);
      if (notificationsOpen && !target.closest(".notification-panel, .notification-bell")) setNotificationsOpen(false);
      if (ownProfileOpen && !target.closest(".own-profile-popover, .own-profile-trigger")) {
        setOwnProfileOpen(false);
        setPresenceMenuOpen(false);
      }
      if (profileView && !target.closest(".profile-card-popover, .profile-open-button, .chat-message-author")) {
        setProfileView(null);
        setProfileAnchor(null);
      }
      if (friendMenuFor && !target.closest(".friend-more-menu, .friend-more-trigger")) setFriendMenuFor("");
      if (memberVolumeMenu && !target.closest(".member-context-menu")) setMemberVolumeMenu(null);
      if (quickAudioMenu && !target.closest(".voice-quick-menu, .voice-dock-shortcut-caret")) setQuickAudioMenu("");
      if (connectionStatsOpen && !target.closest(".connection-stats-popover, .voice-network-trigger")) setConnectionStatsOpen(false);
      if (channelDrawerOpen && !target.closest(".channel-list, .channel-drawer-toggle")) setChannelDrawerOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") closeAllFloatingPanels(); };
    document.addEventListener("pointerdown", dismissFloatingPanels, true);
    document.addEventListener("keydown", dismissOnEscape);
    return () => { document.removeEventListener("pointerdown", dismissFloatingPanels, true); document.removeEventListener("keydown", dismissOnEscape); };
  }, [serverMenuOpen, notificationsOpen, ownProfileOpen, profileView, friendMenuFor, memberVolumeMenu, quickAudioMenu, connectionStatsOpen, channelDrawerOpen]);
  /* Esc fecha modais não-destrutivos; confirmação de exclusão e ligação recebida ficam de fora de propósito. */
  useEscapeClose(dialog !== null, () => { setDialog(null); setError(""); });
  useEscapeClose(settingsOpen, closeSettingsModal);
  useEscapeClose(serverSettingsOpen, closeServerSettingsModal);
  useEscapeClose(peopleOpen, closePeopleModal);
  useEscapeClose(membersOpen, closeMembersModal);
  useEscapeClose(pendingInvite !== null, cancelPendingInvite);
  useEffect(() => {
    let active = true;
    let pending = false;
    let lastActivityAt = Date.now();
    const sessionId = crypto.randomUUID();
    const controller = new AbortController();
    const heartbeat = async () => {
      if (!active || pending) return;
      pending = true;
      try {
        const result = await api<{ presenceStatus: PresenceStatus }>("/api/presence/heartbeat", {
          method: "POST",
          body: JSON.stringify({ sessionId, lastActivityAt: new Date(lastActivityAt).toISOString() }),
          cache: "no-store",
          signal: controller.signal,
        });
        if (active) setProfileUser((current) => current.presenceStatus === result.presenceStatus ? current : { ...current, presenceStatus: result.presenceStatus });
      } catch (caught) {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) { /* o próximo heartbeat tenta novamente */ }
      } finally {
        pending = false;
      }
    };
    const recordActivity = () => {
      const wasIdle = Date.now() - lastActivityAt >= USER_PRESENCE_IDLE_MS;
      lastActivityAt = Date.now();
      if (wasIdle) void heartbeat();
    };
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") recordActivity(); void heartbeat(); };
    const leave = (event?: PageTransitionEvent) => {
      if (event?.persisted) return;
      navigator.sendBeacon(`${API_URL}/api/presence/leave?sessionId=${encodeURIComponent(sessionId)}`);
    };
    const activityEvents: (keyof DocumentEventMap)[] = ["pointerdown", "pointermove", "keydown", "touchstart", "wheel"];
    for (const eventName of activityEvents) document.addEventListener(eventName, recordActivity, { passive: true });
    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", recordActivity);
    window.addEventListener("pagehide", leave);
    void heartbeat();
    const interval = window.setInterval(heartbeat, USER_PRESENCE_HEARTBEAT_MS);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(interval);
      for (const eventName of activityEvents) document.removeEventListener(eventName, recordActivity);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", recordActivity);
      window.removeEventListener("pagehide", leave);
      void fetch(`${API_URL}/api/presence/leave?sessionId=${encodeURIComponent(sessionId)}`, { method: "POST", credentials: "include", keepalive: true, cache: "no-store" }).catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    let active = true;
    const refreshCall = async () => {
      try {
        const result = await api<{ call: PrivateCall | null }>("/api/private-calls/active", { cache: "no-store" });
        if (!active) return;
        const previous = privateCallRef.current;
        privateCallRef.current = result.call;
        setPrivateCall(result.call);
        if (result.call) {
          setWorkspaceMode("friends");
          setDirectId(result.call.conversationId);
          setChannelId("");
        } else if (previous && activeVoiceChannelRef.current === previous.conversationId) {
          await leaveVoice();
        }
      } catch { /* mantém a chamada atual durante uma falha transitória */ }
    };
    void refreshCall();
    const interval = window.setInterval(refreshCall, 1000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const [overview, conversations] = await Promise.all([api<FriendOverview>("/api/friends", { cache: "no-store" }), api<{ conversations: DirectConversation[] }>("/api/direct", { cache: "no-store" })]);
        if (!active) return;
        applySocialOverview(overview); setDirectConversations(conversations.conversations);
      } catch { /* mantém o último estado durante falhas transitórias */ }
    };
    const interval = window.setInterval(refresh, 4000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);
  useEffect(() => {
    if (!membersOpen || !serverId) return;
    let active = true;
    const refresh = async () => {
      try {
        const result = await api<{ members: ServerMember[] }>(`/api/servers/${serverId}/members`, { cache: "no-store" });
        if (active) setMembers(result.members);
      } catch { /* mantém o último estado durante falhas transitórias */ }
    };
    void refresh();
    const interval = window.setInterval(refresh, 4000);
    return () => { active = false; window.clearInterval(interval); };
  }, [membersOpen, serverId]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const result = await api<{ notifications: MentionNotification[] }>("/api/notifications", { cache: "no-store" });
        if (active) applyMentionNotifications(result.notifications);
      } catch { /* mantém as notificações atuais durante falhas transitórias */ }
    };
    void refresh();
    const interval = window.setInterval(refresh, 3000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);
  useEffect(() => {
    if (!privateCall || privateCall.status !== "ringing") return;
    const sound = privateCall.calleeId === user.id ? "call-ring" : "call-outgoing";
    playUiSound(sound);
    const interval = window.setInterval(() => playUiSound(sound), 3200);
    return () => window.clearInterval(interval);
  }, [privateCall?.id, privateCall?.status, user.id]);
  useEffect(() => {
    if (!privateCall) return;
    const endOnPageHide = () => {
      const endpoint = `${API_URL}/api/private-calls/${privateCall.id}/end`;
      if (!navigator.sendBeacon(endpoint, new Blob([], { type: "text/plain" })))
        void fetch(endpoint, { method: "POST", credentials: "include", keepalive: true, cache: "no-store" });
    };
    window.addEventListener("pagehide", endOnPageHide);
    return () => window.removeEventListener("pagehide", endOnPageHide);
  }, [privateCall?.id]);
  useEffect(() => {
    const savedOutputMuted = localStorage.getItem("concord-join-output-muted") === "1";
    const savedMicMuted = savedOutputMuted || localStorage.getItem("concord-join-mic-muted") === "1";
    setJoinMicMuted(savedMicMuted);
    setJoinOutputMuted(savedOutputMuted);
    setSelectedMicrophone(localStorage.getItem("concord-microphone-device") ?? "");
    try {
      setVoiceSettings(normalizeVoiceSettings(JSON.parse(localStorage.getItem("concord-voice-settings") ?? "null")));
    } catch { setVoiceSettings({ ...DEFAULT_VOICE_SETTINGS }); }
    if (savedOutputMuted) localStorage.setItem("concord-join-mic-muted", "1");
    const savedMasterVolume = Number(localStorage.getItem("concord-master-volume"));
    if (Number.isFinite(savedMasterVolume) && savedMasterVolume > 0) setMasterVolume(Math.min(1, savedMasterVolume));
    try {
      const savedMemberVolumes = JSON.parse(localStorage.getItem("concord-member-volumes") ?? "{}");
      if (savedMemberVolumes && typeof savedMemberVolumes === "object") setMemberVolumes(savedMemberVolumes);
    } catch { /* mantém o padrão vazio */ }
    const savedMicGain = Number(localStorage.getItem("concord-mic-gain"));
    if (Number.isFinite(savedMicGain) && savedMicGain >= 0) setMicGain(Math.min(2, savedMicGain));
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const result = await api<{ members: VoiceMember[] }>("/api/voice/presence", { cache: "no-store" });
        if (!active) return;
        const now = Date.now();
        const merged = new Map(result.members
          .filter((member) => now - (departedPresenceRef.current.get(member.userId) ?? -Infinity) >= REALTIME_PRESENCE_GRACE_MS)
          .map((member) => [member.userId, member]));
        realtimePresenceRef.current.forEach(({ member, receivedAt }, userId) => {
          if (now - receivedAt < REALTIME_PRESENCE_GRACE_MS) merged.set(userId, member);
          else realtimePresenceRef.current.delete(userId);
        });
        departedPresenceRef.current.forEach((departedAt, userId) => {
          if (now - departedAt >= REALTIME_PRESENCE_GRACE_MS) departedPresenceRef.current.delete(userId);
        });
        setVoiceMembers([...merged.values()].sort((left, right) => Date.parse(left.joinedAt) - Date.parse(right.joinedAt)));
      }
      catch { /* a sessão pode estar sendo restaurada */ }
    };
    void refresh();
    const interval = window.setInterval(refresh, 3000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);
  useEffect(() => {
    if (!activeVoiceChannelId) return;
    // O medidor do RoomClient publica atividade pelo WebSocket a cada 80ms.
    // Este envio periódico é apenas um watchdog para restaurar o estado caso
    // uma transição coincida com uma reconexão da sinalização.
    const websocketHeartbeat = () => {
      if (activeVoiceChannelRef.current !== activeVoiceChannelId) return;
      activeRoomRef.current?.updatePresence(localVoiceRef.current.level, localVoiceRef.current.muted, localVoiceRef.current.outputMuted);
    };
    const databaseHeartbeat = () => {
      if (activeVoicePrivate) return;
      if (activeVoiceChannelRef.current !== activeVoiceChannelId || presenceHeartbeatPendingRef.current) return;
      const pending = api(`/api/voice/${activeVoiceChannelId}/presence`, {
        method: "POST",
        body: JSON.stringify(localVoiceRef.current),
        cache: "no-store",
      }).then(() => undefined).catch(() => undefined).finally(() => {
        if (presenceHeartbeatPendingRef.current === pending) presenceHeartbeatPendingRef.current = null;
      });
      presenceHeartbeatPendingRef.current = pending;
    };
    websocketHeartbeat();
    databaseHeartbeat();
    const websocketInterval = window.setInterval(websocketHeartbeat, 5000);
    const databaseInterval = window.setInterval(databaseHeartbeat, 1500);
    return () => {
      window.clearInterval(websocketInterval);
      window.clearInterval(databaseInterval);
    };
  }, [activeVoiceChannelId, activeVoicePrivate]);
  useEffect(() => {
    if (!activeVoiceChannelId) return;
    const leaveOnPageHide = () => {
      const endpoint = `${API_URL}/api/voice/presence/leave`;
      if (!navigator.sendBeacon(endpoint, new Blob([], { type: "text/plain" })))
        void fetch(endpoint, { method: "POST", credentials: "include", keepalive: true, cache: "no-store" });
    };
    window.addEventListener("pagehide", leaveOnPageHide);
    return () => window.removeEventListener("pagehide", leaveOnPageHide);
  }, [activeVoiceChannelId]);
  const server = servers.find((item) => item.id === serverId) ?? null;
  const channel = server?.channels.find((item) => item.id === channelId) ?? server?.channels[0] ?? null;
  const direct = directConversations.find((item) => item.id === directId) ?? null;
  const directChannel: Channel | null = direct ? { id: direct.id, serverId: "direct", name: direct.otherDisplayName, kind: "text", createdBy: user.id, createdAt: direct.createdAt } : null;
  // Chamada de servidor e ligação privada nunca coexistem (mesmo mecanismo
  // de activeVoiceChannelId pros dois), mas cada uma vive num RoomClient
  // fisicamente diferente — servidor e "amigos" ficam montados ao mesmo
  // tempo (ver community-content mais abaixo) só pra chamada não cair
  // quando o usuário troca de aba. Os controles do rodapé (mutar, sair da
  // chamada etc.) sempre agem em quem estiver com a chamada de verdade.
  const activeRoomRef = activeVoicePrivate ? directRoomRef : roomRef;
  useEffect(() => {
    if (!connectionStatsOpen || !activeVoiceChannelId) return;
    let active = true;
    const refresh = async () => {
      setConnectionStatsLoading((current) => current || !connectionStats);
      const stats = await activeRoomRef.current?.getConnectionStats().catch(() => null);
      if (!active) return;
      setConnectionStats(stats ?? null);
      setConnectionStatsLoading(false);
    };
    void refresh();
    const interval = window.setInterval(refresh, 2000);
    return () => { active = false; window.clearInterval(interval); };
  }, [connectionStatsOpen, activeVoiceChannelId, activeVoicePrivate]);
  useEffect(() => {
    if (quickAudioMenu !== "mic") { setMicTestActive(false); setLocalVoiceLevel(0); }
  }, [quickAudioMenu]);
  useEffect(() => {
    if (!pendingVoiceJoin || !channel || channel.id !== pendingVoiceJoin.channelId || channel.kind !== "voice") return;
    setPendingVoiceJoin(null);
    void enterVoice(channel);
  }, [pendingVoiceJoin, channel]);
  useEffect(() => {
    const bridge = ensureConcordDesktopBridge();
    if (!bridge) return;
    if (server) bridge.reportServerContext(server.name, server.iconUrl ? profileMediaUrl(server.iconUrl) : null);
    else if (direct) bridge.reportServerContext(direct.otherDisplayName, direct.otherAvatarUrl ? profileMediaUrl(direct.otherAvatarUrl) : null);
    else bridge.reportServerContext("Concord", null);
  }, [server, direct]);
  // Concord é uma SPA sem roteador: trocar de servidor/amigo/conversa nunca
  // empilhava histórico de navegador de verdade, então nem o botão Voltar do
  // navegador nem as setas do app desktop tinham o que fazer. Isto empilha um
  // estado a cada troca e restaura via popstate — beneficia o navegador comum
  // e o app desktop ao mesmo tempo, sem duplicar lógica.
  const isApplyingHistoryStateRef = useRef(false);
  useEffect(() => {
    if (isApplyingHistoryStateRef.current) { isApplyingHistoryStateRef.current = false; return; }
    history.pushState({ workspaceMode, serverId, channelId, directId }, "");
  }, [workspaceMode, serverId, channelId, directId]);
  useEffect(() => {
    function onPopState(event: PopStateEvent) {
      const state = event.state as { workspaceMode?: "servers" | "friends"; serverId?: string; channelId?: string; directId?: string } | null;
      if (!state) return;
      isApplyingHistoryStateRef.current = true;
      setWorkspaceMode(state.workspaceMode ?? "servers");
      setServerId(state.serverId ?? "");
      setChannelId(state.channelId ?? "");
      setDirectId(state.directId ?? "");
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const grouped = useMemo(() => ({ text: server?.channels.filter((item) => item.kind === "text") ?? [], voice: server?.channels.filter((item) => item.kind === "voice") ?? [] }), [server]);
  const serverInboxItems = useMemo(() => servers.map((item) => {
    const unread = mentionNotifications.filter((notification) => !notification.readAt && notification.sourceKind === "channel" && notification.serverId === item.id).sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
    const channelIds = new Set(item.channels.filter((target) => target.kind === "voice").map((target) => target.id));
    const membersInVoice = voiceMembers.filter((member) => channelIds.has(member.channelId)).length;
    return { server: item, pending: unread.length, preview: unread[0] ? `#${unread[0].sourceName}: ${unread[0].body}` : membersInVoice ? `${membersInVoice} pessoa${membersInVoice === 1 ? "" : "s"} em voz` : "Tudo lido" };
  }), [servers, mentionNotifications, voiceMembers]);
  const serverPendingCount = serverInboxItems.reduce((sum, item) => sum + item.pending, 0);
  const canManageServer = Boolean(server && (server.ownerId === user.id || user.role === "admin"));
  const friendsFilterNormalized = friendsFilter.trim().toLocaleLowerCase("pt-BR");
  const matchesFriendsFilter = (person: { displayName: string; username: string }) => !friendsFilterNormalized || person.displayName.toLocaleLowerCase("pt-BR").includes(friendsFilterNormalized) || person.username.toLocaleLowerCase("pt-BR").includes(friendsFilterNormalized);
  // "Disponível" reaproveita o rótulo já usado por PRESENCE_LABELS.online — o Concord não
  // tem conceito de "offline": todo amigo listado tem uma conta com sessão possível, e
  // quem não quer aparecer usa o status "invisible" (Aparecer offline), não desconecta de fato.
  const friendsHubList = (friendsTab === "online" ? social.friends.filter((friend) => friend.presenceStatus === "online") : social.friends).filter(matchesFriendsFilter);
  const friendsHubIncoming = social.incoming.filter(matchesFriendsFilter);
  const friendsHubOutgoing = social.outgoing.filter(matchesFriendsFilter);
  const voiceChannelLookup = useMemo(() => new Map(servers.flatMap((item) => item.channels.filter((entry) => entry.kind === "voice").map((entry) => [entry.id, { channel: entry, server: item }] as const))), [servers]);
  const activeFriends = useMemo(() => social.friends.map((friend) => {
    const voice = voiceMembers.find((member) => member.userId === friend.id);
    const voiceRoom = voice ? voiceChannelLookup.get(voice.channelId) : undefined;
    if (voiceRoom) return { friend, detail: `em uma sala de voz · ${voiceRoom.channel.name} (${voiceRoom.server.name})` };
    if (privateCall && privateCall.status === "accepted" && (privateCall.callerId === friend.id || privateCall.calleeId === friend.id)) return { friend, detail: "em ligação com você" };
    return null;
  }).filter((item) => item !== null) as { friend: FriendSummary; detail: string }[], [social.friends, voiceMembers, voiceChannelLookup, privateCall]);

  async function createServer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const name = String(new FormData(event.currentTarget).get("name") ?? "");
    try {
      const result = await api<{ server: Server }>("/api/servers", { method: "POST", body: JSON.stringify({ name }) });
      setServers((current) => [...current, result.server]); setServerId(result.server.id); setChannelId(result.server.channels[0]?.id ?? ""); setDialog(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Falha ao criar servidor."); }
  }

  async function createChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!server) return; setError("");
    const data = { name: String(new FormData(event.currentTarget).get("name") ?? ""), kind: dialog };
    try {
      const result = await api<{ channel: Channel }>(`/api/servers/${server.id}/channels`, { method: "POST", body: JSON.stringify(data) });
      setServers((current) => current.map((item) => item.id === server.id ? { ...item, channels: [...item.channels, result.channel] } : item));
      setChannelId(result.channel.id); setDialog(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Falha ao criar sala."); }
  }

  function requestChannelDeletion(target: Channel) {
    setError("");
    setDeleteTarget({ kind: "channel", id: target.id, serverId: target.serverId, name: target.name, channelKind: target.kind });
  }

  function requestFriendRemoval(friend: FriendSummary) {
    setError("");
    setFriendMenuFor("");
    setDeleteTarget({ kind: "friend", id: friend.id, name: friend.displayName });
  }

  async function confirmDeletion() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError("");
    try {
      if (deleteTarget.kind === "server") {
        const removed = servers.find((item) => item.id === deleteTarget.id);
        if (removed?.channels.some((item) => item.id === activeVoiceChannelId)) await leaveVoice();
        await api<void>(`/api/servers/${deleteTarget.id}`, { method: "DELETE" });
        const remaining = servers.filter((item) => item.id !== deleteTarget.id);
        const nextServer = remaining[0] ?? null;
        setServers(remaining);
        setServerId(nextServer?.id ?? "");
        setChannelId(nextServer?.channels[0]?.id ?? "");
      } else if (deleteTarget.kind === "channel") {
        if (activeVoiceChannelId === deleteTarget.id) await leaveVoice();
        await api<void>(`/api/channels/${deleteTarget.id}`, { method: "DELETE" });
        const currentServer = servers.find((item) => item.id === deleteTarget.serverId);
        const remainingChannels = currentServer?.channels.filter((item) => item.id !== deleteTarget.id) ?? [];
        setServers((current) => current.map((item) => item.id === deleteTarget.serverId ? { ...item, channels: remainingChannels } : item));
        if (channelId === deleteTarget.id) setChannelId(remainingChannels[0]?.id ?? "");
      } else {
        await api<void>(`/api/friends/${deleteTarget.id}`, { method: "DELETE" });
        await refreshSocial();
      }
      setDeleteTarget(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível remover este item.");
    } finally {
      setDeleting(false);
    }
  }

  async function registerVoice(channelId: string, isPrivate = false) {
    try {
      if (isPrivate && activeVoiceChannelRef.current && !activeVoicePrivate)
        await api("/api/voice/presence", { method: "DELETE" }).catch(() => undefined);
      if (!isPrivate) await api(`/api/voice/${channelId}/presence`, { method: "POST", body: JSON.stringify(localVoiceRef.current) });
      activeVoiceChannelRef.current = channelId;
      setActiveVoiceChannelId(channelId);
      setActiveVoicePrivate(isPrivate);
      upsertRealtimePresence({
        channelId,
        userId: user.id,
        displayName: profileUser.displayName,
        avatarUrl: profileUser.avatarUrl,
        accentColor: profileUser.accentColor,
        level: localVoiceRef.current.level,
        muted: localVoiceRef.current.muted,
        outputMuted: localVoiceRef.current.outputMuted,
        joinedAt: new Date().toISOString(),
        lastSeen: new Date().toISOString(),
      });
      return true;
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Falha ao entrar na sala de voz."); return false; }
  }

  async function refreshMicrophones() {
    const devices = (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === "audioinput")
      .map((device, index) => ({ deviceId: device.deviceId, label: device.label || `Microfone ${index + 1}` }));
    setMicrophones(devices);
    const preferred = devices.some((device) => device.deviceId === selectedMicrophone) ? selectedMicrophone : devices[0]?.deviceId ?? "";
    setSelectedMicrophone(preferred);
    if (preferred) localStorage.setItem("concord-microphone-device", preferred);
    return preferred;
  }

  async function openSettings() {
    setError("");
    setSettingsTab("profile");
    settingsDirtyRef.current = false;
    setSettingsDraft({ ...voiceSettings });
    setProfileDraft({ displayName: profileUser.displayName, bio: profileUser.bio ?? "", avatarUrl: profileUser.avatarUrl ?? "", bannerUrl: profileUser.bannerUrl ?? "", accentColor: profileUser.accentColor ?? "#68806e" });
    setSettingsOpen(true);
    await refreshMicrophones().catch(() => undefined);
  }

  async function updatePresenceStatus(status: PresenceStatus) {
    const previous = profileUser;
    setProfileUser((current) => ({ ...current, presenceStatus: status }));
    try {
      const result = await api<{ user: User }>("/api/profile/status", { method: "PATCH", body: JSON.stringify({ status }) });
      setProfileUser(result.user);
      setPresenceMenuOpen(false);
    } catch (caught) {
      setProfileUser(previous);
      setError(caught instanceof Error ? caught.message : "Não foi possível alterar o status.");
    }
  }

  async function uploadProfileAsset(file: File, target: "avatar" | "banner" | "server-icon" | "server-banner") {
    setProfileUploading(target); setError("");
    try {
      const form = new FormData(); form.append("file", file);
      const result = await api<{ media: { url: string } }>("/api/media/upload", { method: "POST", body: form });
      if (target === "avatar") setProfileDraft((current) => ({ ...current, avatarUrl: result.media.url }));
      else if (target === "banner") setProfileDraft((current) => ({ ...current, bannerUrl: result.media.url }));
      else if (target === "server-icon") setServerDraft((current) => current ? { ...current, iconUrl: result.media.url } : current);
      else setServerDraft((current) => current ? { ...current, bannerUrl: result.media.url } : current);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível enviar a imagem."); }
    finally { setProfileUploading(null); }
  }

  async function applySettings() {
    if (!settingsDraft) return;
    setSettingsSaving(true);
    setError("");
    try {
      if (activeVoiceChannelId && !await activeRoomRef.current?.applyVoiceSettings(settingsDraft, selectedMicrophone || undefined))
        throw new Error("Não foi possível aplicar as configurações ao microfone atual.");
      const profileResult = await api<{ user: User }>("/api/profile", { method: "PATCH", body: JSON.stringify(profileDraft) });
      setProfileUser(profileResult.user);
      setVoiceSettings(settingsDraft);
      localStorage.setItem("concord-voice-settings", JSON.stringify(settingsDraft));
      if (selectedMicrophone) localStorage.setItem("concord-microphone-device", selectedMicrophone);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Falha ao salvar configurações.");
    } finally { setSettingsSaving(false); }
  }
  useEffect(() => {
    if (!settingsOpen || !settingsDirtyRef.current) return;
    if (settingsApplyTimeoutRef.current) window.clearTimeout(settingsApplyTimeoutRef.current);
    settingsApplyTimeoutRef.current = window.setTimeout(() => { void applySettings(); }, 600);
    return () => { if (settingsApplyTimeoutRef.current) window.clearTimeout(settingsApplyTimeoutRef.current); };
  }, [settingsOpen, settingsDraft, profileDraft, selectedMicrophone]);

  async function copyInviteLink(channelId?: string) {
    if (!server) return;
    try {
      const result = await api<{ invite: { token: string } }>(`/api/servers/${server.id}/invites`, { method: "POST" });
      const channelParam = channelId ? `&channel=${channelId}` : "";
      const link = `${window.location.origin}${window.location.pathname}#invite=${encodeURIComponent(result.invite.token)}${channelParam}`;
      await navigator.clipboard.writeText(link);
      setNotice(channelId ? "Convite da sala de voz copiado. Ao abrir o link, seu amigo entra direto nela." : "Convite do servidor copiado. Ao abrir o link, seu amigo entra automaticamente.");
    } catch { setNotice("Não foi possível copiar o link automaticamente."); }
  }

  useEffect(() => {
    if (!activeVoiceChannelId) { voiceJoinedAtRef.current = null; setVoiceElapsedSeconds(0); return; }
    voiceJoinedAtRef.current = Date.now();
    setVoiceElapsedSeconds(0);
    const interval = window.setInterval(() => {
      if (voiceJoinedAtRef.current) setVoiceElapsedSeconds(Math.floor((Date.now() - voiceJoinedAtRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeVoiceChannelId]);

  function openServerSettings() {
    if (!server) return;
    setError("");
    setServerDraft({ name: server.name, description: server.description ?? "", iconUrl: server.iconUrl ?? "", bannerUrl: server.bannerUrl ?? "", accentColor: server.accentColor ?? "#68806e" });
    setServerSettingsOpen(true);
  }

  async function openMembers() {
    if (!server) return;
    if (membersOpen) {
      setMembersOpen(false);
      return;
    }
    setError("");
    setChannelDrawerOpen(false);
    setMembersOpen(true);
    setMembersLoading(true);
    try {
      const result = await api<{ members: ServerMember[] }>(`/api/servers/${server.id}/members`);
      setMembers(result.members);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível carregar os membros."); }
    finally { setMembersLoading(false); }
  }

  function closeMembersModal() { setMembersOpen(false); }

  async function inviteFriendToServer(friend: FriendSummary) {
    if (!server || invitingFriendId) return;
    setError("");
    setInvitingFriendId(friend.id);
    try {
      const inviteResult = await api<{ invite: { token: string } }>(`/api/servers/${server.id}/invites`, { method: "POST" });
      const link = `${window.location.origin}${window.location.pathname}#invite=${encodeURIComponent(inviteResult.invite.token)}`;
      const conversationResult = await api<{ conversation: DirectConversation }>("/api/direct", { method: "POST", body: JSON.stringify({ userId: friend.id }) });
      setDirectConversations((current) => [...current.filter((item) => item.id !== conversationResult.conversation.id), conversationResult.conversation]);
      await api(`/api/direct/${conversationResult.conversation.id}/messages`, { method: "POST", body: JSON.stringify({ body: link }) });
      setNotice(`Convite enviado a ${friend.displayName}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível enviar o convite.");
    } finally { setInvitingFriendId(""); }
  }

  async function saveServerProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!server || !serverDraft) return;
    setSettingsSaving(true); setError("");
    try {
      const result = await api<{ server: Server }>(`/api/servers/${server.id}`, { method: "PATCH", body: JSON.stringify(serverDraft) });
      setServers((current) => current.map((item) => item.id === server.id ? { ...item, ...result.server, channels: item.channels } : item));
      setServerSettingsOpen(false); setServerDraft(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível salvar o perfil do servidor."); }
    finally { setSettingsSaving(false); }
  }

  async function refreshSocial() {
    const [overview, conversations] = await Promise.all([api<FriendOverview>("/api/friends"), api<{ conversations: DirectConversation[] }>("/api/direct")]);
    applySocialOverview(overview); setDirectConversations(conversations.conversations);
  }

  async function searchFriend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = friendSearch.trim();
    setFriendSearchError("");
    setFriendSearchResult(null);
    if (name.replace(/^@/, "").length < 3) {
      setFriendSearchStatus("missing");
      setFriendSearchError("Digite o @nome exato do usuário.");
      return;
    }
    setFriendSearchStatus("loading");
    try {
      const result = await api<{ user: UserSearchResult }>(`/api/users/search?q=${encodeURIComponent(name)}`, { cache: "no-store" });
      setFriendSearchResult(result.user);
      setFriendSearchStatus("found");
    } catch (caught) {
      setFriendSearchStatus("missing");
      setFriendSearchError(caught instanceof Error ? caught.message : "Usuário não encontrado.");
    }
  }

  async function openProfile(userId: string, anchor?: { left: number; right: number; top: number; bottom: number }) {
    setError("");
    if (anchor) {
      const width = Math.min(330, window.innerWidth - 20);
      const height = 390;
      setProfileAnchor({
        left: Math.max(10, Math.min(anchor.left, window.innerWidth - width - 10)),
        top: Math.max(10, anchor.bottom + height > window.innerHeight ? anchor.top - height - 8 : anchor.bottom + 8),
      });
    }
    try {
      const result = await api<{ user: User }>(`/api/profiles/${userId}`, { cache: "no-store" });
      setProfileView(result.user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível abrir este perfil.");
    }
  }

  async function sendFriendRequest(person: FriendSummary) {
    setError("");
    try {
      await api("/api/friends/requests", { method: "POST", body: JSON.stringify({ userId: person.id }) });
      setFriendSearchResult((current) => current?.id === person.id ? { ...current, relationship: "outgoing" } : current);
      await refreshSocial();
    }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível enviar a solicitação."); }
  }

  async function respondFriendRequest(requestId: string, accept: boolean) {
    setError("");
    try { await api(`/api/friends/requests/${requestId}/${accept ? "accept" : "reject"}`, { method: "POST" }); await refreshSocial(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível responder à solicitação."); }
  }

  async function openMentionNotification(notification: MentionNotification) {
    setMentionNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, readAt: item.readAt ?? new Date().toISOString() } : item));
    unreadMentionIdsRef.current?.delete(notification.id);
    setNotificationsOpen(false);
    if (notification.sourceKind === "direct") {
      setWorkspaceMode("friends");
      setDirectId(notification.sourceId);
      setChannelId("");
    } else {
      setWorkspaceMode("servers");
      setServerId(notification.serverId ?? "");
      setChannelId(notification.sourceId);
      setDirectId("");
    }
    await api(`/api/notifications/${notification.id}/read`, { method: "POST" }).catch(() => undefined);
  }

  async function enterVoice(target: Channel) {
    if (!activeVoicePrivate && activeVoiceChannelId === target.id) {
      selectVoiceChat(target);
      return;
    }
    primeUiSounds();
    const preferredMicrophone = await refreshMicrophones().catch(() => selectedMicrophone);
    if (!await roomRef.current?.prepareMicrophone(preferredMicrophone || undefined)) return;
    const startsMicMuted = joinMicMuted || joinOutputMuted;
    roomRef.current?.setMuted(startsMicMuted);
    roomRef.current?.setOutputMuted(joinOutputMuted);
    setVoiceMuted(startsMicMuted);
    setOutputMuted(joinOutputMuted);
    localVoiceRef.current = { level: 0, muted: startsMicMuted, outputMuted: joinOutputMuted };
    await refreshMicrophones().catch(() => undefined);
    if (await registerVoice(target.id)) {
      setChannelId(target.id);
      setDirectId("");
      setChannelDrawerOpen(false);
      playUiSound("voice-enter");
    }
    else roomRef.current?.leaveVoice();
  }

  async function connectPrivateVoice(target: DirectConversation) {
    primeUiSounds();
    if (activeVoiceChannelRef.current === target.id) return true;
    if (activeVoiceChannelRef.current) await leaveVoice();
    setWorkspaceMode("friends");
    setDirectId(target.id);
    setChannelId("");
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    const preferredMicrophone = await refreshMicrophones().catch(() => selectedMicrophone);
    if (!await directRoomRef.current?.prepareMicrophone(preferredMicrophone || undefined)) return false;
    const startsMicMuted = joinMicMuted || joinOutputMuted;
    directRoomRef.current?.setMuted(startsMicMuted);
    directRoomRef.current?.setOutputMuted(joinOutputMuted);
    setVoiceMuted(startsMicMuted);
    setOutputMuted(joinOutputMuted);
    localVoiceRef.current = { level: 0, muted: startsMicMuted, outputMuted: joinOutputMuted };
    if (await registerVoice(target.id, true)) { playUiSound("voice-enter"); return true; }
    directRoomRef.current?.leaveVoice();
    return false;
  }

  async function startPrivateCall(target: DirectConversation) {
    primeUiSounds();
    setError("");
    setWorkspaceMode("friends");
    setDirectId(target.id);
    setChannelId("");
    try {
      const result = await api<{ call: PrivateCall }>(`/api/direct/${target.id}/calls`, { method: "POST" });
      privateCallRef.current = result.call;
      setPrivateCall(result.call);
      await connectPrivateVoice(target);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível iniciar a ligação."); }
  }

  async function acceptPrivateCall() {
    const call = privateCallRef.current;
    if (!call || call.calleeId !== user.id) return;
    primeUiSounds();
    try {
      const result = await api<{ call: PrivateCall }>(`/api/private-calls/${call.id}/accept`, { method: "POST" });
      privateCallRef.current = result.call;
      setPrivateCall(result.call);
      const target = directConversations.find((item) => item.id === call.conversationId) ?? { id: call.conversationId, otherUserId: call.callerId, otherDisplayName: call.callerDisplayName, createdAt: call.createdAt };
      setDirectConversations((current) => [...current.filter((item) => item.id !== target.id), target]);
      await connectPrivateVoice(target);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível atender a ligação."); }
  }

  async function rejectPrivateCall() {
    const call = privateCallRef.current;
    if (!call) return;
    await api(`/api/private-calls/${call.id}/reject`, { method: "POST" }).catch(() => undefined);
    privateCallRef.current = null;
    setPrivateCall(null);
  }

  async function endPrivateCall() {
    const call = privateCallRef.current;
    if (call) await api(`/api/private-calls/${call.id}/end`, { method: "POST" }).catch(() => undefined);
    privateCallRef.current = null;
    setPrivateCall(null);
    if (activeVoiceChannelRef.current) await leaveVoice();
  }

  async function startDirect(other: FriendSummary) {
    try {
      const result = await api<{ conversation: DirectConversation }>("/api/direct", { method: "POST", body: JSON.stringify({ userId: other.id }) });
      setDirectConversations((current) => [...current.filter((item) => item.id !== result.conversation.id), result.conversation]);
      setWorkspaceMode("friends");
      setDirectId(result.conversation.id);
      setChannelId("");
      closePeopleModal();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível abrir a conversa privada."); }
  }

  async function leaveVoice() {
    primeUiSounds();
    if (activeVoiceChannelId) playUiSound("voice-leave");
    activeRoomRef.current?.leaveVoice();
    activeVoiceChannelRef.current = "";
    setActiveVoiceChannelId("");
    setActiveVoicePrivate(false);
    setVoiceMuted(false);
    setOutputMuted(false);
    localVoiceRef.current = { level: 0, muted: false, outputMuted: false };
    realtimePresenceRef.current.delete(user.id);
    departedPresenceRef.current.set(user.id, Date.now());
    setVoiceMembers((current) => current.filter((member) => member.userId !== user.id));
    await presenceHeartbeatPendingRef.current;
    await api("/api/voice/presence", { method: "DELETE" }).catch(() => undefined);
  }

  function selectText(target: Channel) {
    setWorkspaceMode("servers");
    setChannelId(target.id);
    setDirectId("");
    setChannelDrawerOpen(false);
  }

  function selectVoiceChat(target: Channel) {
    setWorkspaceMode("servers");
    setChannelId(target.id);
    setDirectId("");
    setChannelDrawerOpen(false);
  }

  function selectServer(target: Server) {
    const currentChannel = target.id === serverId && target.channels.some((item) => item.id === channelId) ? channelId : "";
    const nextChannel = currentChannel || target.channels.find((item) => item.kind === "text")?.id || target.channels[0]?.id || "";
    setWorkspaceMode("servers");
    setServerId(target.id);
    setChannelId(nextChannel);
    setDirectId("");
    setMembersOpen(false);
    setServerMenuOpen(false);
    setChannelDrawerOpen(false);
  }

  function startChannelListResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = channelListWidthRef.current;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    function onMove(moveEvent: PointerEvent) {
      const next = Math.min(CHANNEL_LIST_MAX_WIDTH, Math.max(CHANNEL_LIST_MIN_WIDTH, startWidth + (moveEvent.clientX - startX)));
      channelListWidthRef.current = next;
      setChannelListWidth(next);
    }
    function onUp() {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      localStorage.setItem(CHANNEL_LIST_WIDTH_KEY, String(channelListWidthRef.current));
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function upsertRealtimePresence(member: VoiceMember) {
    departedPresenceRef.current.delete(member.userId);
    realtimePresenceRef.current.set(member.userId, { member, receivedAt: Date.now() });
    setVoiceMembers((current) => {
      const previous = current.find((item) => item.userId === member.userId);
      const previousTalking = Boolean(previous && previous.level > 8 && !previous.muted);
      const nextTalking = member.level > 8 && !member.muted;
      if (previous && previous.channelId === member.channelId && previous.displayName === member.displayName && previous.avatarUrl === member.avatarUrl && previous.accentColor === member.accentColor && previous.muted === member.muted && previous.outputMuted === member.outputMuted && previousTalking === nextTalking) return current;
      return [...current.filter((item) => item.userId !== member.userId), member]
        .sort((left, right) => Date.parse(left.joinedAt) - Date.parse(right.joinedAt));
    });
  }

  function removeRealtimePresence(userId: string) {
    realtimePresenceRef.current.delete(userId);
    departedPresenceRef.current.set(userId, Date.now());
    setVoiceMembers((current) => current.filter((member) => member.userId !== userId));
  }

  async function changeMicrophone(deviceId: string) {
    const previous = selectedMicrophone;
    setSelectedMicrophone(deviceId);
    if (!await activeRoomRef.current?.changeMicrophone(deviceId)) setSelectedMicrophone(previous);
    else localStorage.setItem("concord-microphone-device", deviceId);
  }

  function toggleVoiceMute() {
    if (outputMuted) return;
    const next = !voiceMuted;
    activeRoomRef.current?.setMuted(next);
    setVoiceMuted(next);
    updateJoinMicMuted(next);
    localVoiceRef.current = { ...localVoiceRef.current, muted: next, level: next ? 0 : localVoiceRef.current.level };
    playUiSound(next ? "mic-mute" : "mic-unmute");
  }

  function toggleOutputMute() {
    const next = !outputMuted;
    if (next) {
      activeRoomRef.current?.setMuted(true);
      setVoiceMuted(true);
      updateJoinMicMuted(true);
      localVoiceRef.current = { ...localVoiceRef.current, level: 0, muted: true, outputMuted: true };
    } else localVoiceRef.current = { ...localVoiceRef.current, outputMuted: false };
    activeRoomRef.current?.setOutputMuted(next);
    setOutputMuted(next);
    updateJoinOutputMuted(next);
    playUiSound(next ? "audio-mute" : "audio-unmute");
  }

  function changeMasterVolume(value: number) {
    const next = Math.min(1, Math.max(0, value));
    setMasterVolume(next);
    localStorage.setItem("concord-master-volume", String(next));
  }

  function changeMemberVolume(userId: string, value: number) {
    const next = Math.min(1, Math.max(0, value));
    setMemberVolumes((current) => {
      const updated = { ...current, [userId]: next };
      localStorage.setItem("concord-member-volumes", JSON.stringify(updated));
      return updated;
    });
  }

  function changeMicGain(value: number) {
    const next = Math.min(2, Math.max(0, value));
    setMicGain(next);
    localStorage.setItem("concord-mic-gain", String(next));
  }

  function handleLocalVoiceActivity(level: number, muted: boolean) {
    localVoiceRef.current = { ...localVoiceRef.current, level, muted };
    setVoiceMuted(muted);
    const speaking = level > 8 && !muted;
    setLocalSpeaking((current) => current === speaking ? current : speaking);
    if (micTestActive) setLocalVoiceLevel(muted ? 0 : level);
  }

  function toggleMicrophoneControl() {
    primeUiSounds();
    if (activeVoiceChannelId) { toggleVoiceMute(); return; }
    if (joinOutputMuted) return;
    const next = !joinMicMuted;
    updateJoinMicMuted(next);
    playUiSound(next ? "mic-mute" : "mic-unmute");
  }

  function toggleOutputControl() {
    primeUiSounds();
    if (activeVoiceChannelId) { toggleOutputMute(); return; }
    const next = !joinOutputMuted;
    if (next) updateJoinMicMuted(true);
    updateJoinOutputMuted(next);
    playUiSound(next ? "audio-mute" : "audio-unmute");
  }

  async function toggleQuickNoiseSuppression() {
    if (!activeVoiceChannelId) return;
    const next: VoiceSettings = { ...voiceSettings, noiseSuppression: voiceSettings.noiseSuppression !== "light" ? "light" : "strong", noiseGate: "aggressive" };
    if (!await activeRoomRef.current?.applyVoiceSettings(next, selectedMicrophone || undefined)) {
      setError("Não foi possível alterar a supressão de ruído.");
      return;
    }
    setVoiceSettings(next);
    localStorage.setItem("concord-voice-settings", JSON.stringify(next));
  }

  function updateJoinMicMuted(checked: boolean) {
    setJoinMicMuted(checked);
    localStorage.setItem("concord-join-mic-muted", checked ? "1" : "0");
  }

  function updateJoinOutputMuted(checked: boolean) {
    setJoinOutputMuted(checked);
    localStorage.setItem("concord-join-output-muted", checked ? "1" : "0");
  }

  const micControlMuted = activeVoiceChannelId ? voiceMuted : joinMicMuted;
  const outputControlMuted = activeVoiceChannelId ? outputMuted : joinOutputMuted;
  const privateCallOtherName = privateCall ? (privateCall.callerId === user.id ? privateCall.calleeDisplayName : privateCall.callerDisplayName) : "";
  const privateCallOtherId = privateCall ? (privateCall.callerId === user.id ? privateCall.calleeId : privateCall.callerId) : "";
  const privatePeerConnected = Boolean(privateCall && voiceMembers.some((member) => member.channelId === privateCall.conversationId && member.userId === privateCallOtherId));
  const visibleRoomId = workspaceMode === "friends" ? directChannel?.id : channel?.id;
  const mediaControlsAvailable = Boolean(activeVoiceChannelId);
  const syncControlsAvailable = Boolean(activeVoiceChannelId && activeVoiceChannelId === visibleRoomId);
  const unreadMentionCount = mentionNotifications.filter((item) => !item.readAt).length;
  const notificationCount = social.incoming.length + unreadMentionCount;
  const activeVoiceLabel = activeVoiceChannelId
    ? activeVoicePrivate
      ? directConversations.find((item) => item.id === activeVoiceChannelId)?.otherDisplayName ?? "Chamada privada"
      : servers.flatMap((item) => item.channels).find((item) => item.id === activeVoiceChannelId)?.name ?? "Sala de voz"
    : "";
  const activeVoiceServerName = activeVoiceChannelId && !activeVoicePrivate
    ? servers.find((item) => item.channels.some((channel) => channel.id === activeVoiceChannelId))?.name ?? ""
    : "";

  function focusActiveVoice() {
    if (!activeVoiceChannelId) return;
    setOwnProfileOpen(false);
    setPresenceMenuOpen(false);
    if (activeVoicePrivate) {
      setWorkspaceMode("friends");
      setDirectId(activeVoiceChannelId);
      setChannelId("");
      return;
    }
    const targetServer = servers.find((item) => item.channels.some((channel) => channel.id === activeVoiceChannelId));
    if (targetServer) {
      setWorkspaceMode("servers");
      setServerId(targetServer.id);
      setChannelId(activeVoiceChannelId);
      setDirectId("");
    }
  }

  async function copyOwnUserId() {
    await navigator.clipboard.writeText(profileUser.id);
    setProfileIdCopied(true);
    window.setTimeout(() => setProfileIdCopied(false), 1800);
  }

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("concord-theme", next);
  }

  function resetFriendFinder() {
    setFriendSearch("");
    setFriendSearchResult(null);
    setFriendSearchStatus("idle");
    setFriendSearchError("");
  }

  function closePeopleModal() {
    setPeopleOpen(false);
    resetFriendFinder();
    setError("");
  }

  function closeSettingsModal() {
    if (settingsApplyTimeoutRef.current) { window.clearTimeout(settingsApplyTimeoutRef.current); settingsApplyTimeoutRef.current = null; }
    if (settingsDirtyRef.current) void applySettings();
    setSettingsOpen(false);
    setSettingsDraft(null);
    setError("");
  }

  function closeServerSettingsModal() {
    setServerSettingsOpen(false);
    setServerDraft(null);
    setError("");
  }

  function closeDeleteModal() {
    setDeleteTarget(null);
    setError("");
  }

  return (
    <main className="community-shell" data-theme={theme} onPointerDownCapture={() => primeUiSounds()}>
      <header className="community-account">
        <span className="account-logo-lockup"><img src="/concord-mark.png" alt="" /><b>Concord</b></span>
        <button type="button" className="channel-drawer-toggle" aria-expanded={channelDrawerOpen} aria-controls="channel-list-drawer" aria-label={channelDrawerOpen ? "Fechar lista de salas" : "Abrir lista de salas"} onClick={() => { setMembersOpen(false); setChannelDrawerOpen((current) => !current); }} title={channelDrawerOpen ? "Fechar lista de salas" : "Abrir lista de salas"}><FontAwesomeIcon icon={channelDrawerOpen ? faXmark : faBars} fixedWidth /><span>{channelDrawerOpen ? "Fechar" : workspaceMode === "friends" ? "Conversas" : "Salas e voz"}</span></button>
        <nav className="workspace-tabs" aria-label="Áreas do Concord">
          <button type="button" className={`server-inbox-trigger${workspaceMode === "servers" ? " active" : ""}`} aria-expanded={serverMenuOpen} aria-controls="server-inbox-panel" onClick={() => { setNotificationsOpen(false); if (workspaceMode === "friends" && server) { setWorkspaceMode("servers"); setDirectId(""); setServerMenuOpen(false); return; } setServerMenuOpen((current) => !current); }} title={workspaceMode === "friends" && server ? `Voltar para ${server.name}` : "Ver servidores"}>Servidores{serverPendingCount > 0 && <b className="server-tab-count">{serverPendingCount > 99 ? "99+" : serverPendingCount}</b>}<FontAwesomeIcon className="server-trigger-chevron" icon={faChevronDown} /></button>
          {serverMenuOpen && <aside className="server-inbox-panel" id="server-inbox-panel" aria-label="Seus servidores">
            <header><span><small>Caixa de entrada</small><strong>Seus espaços</strong></span>{serverPendingCount > 0 && <output aria-label={`${serverPendingCount} mensagens pendentes`}>{serverPendingCount}</output>}</header>
            <div className="server-inbox-list">{serverInboxItems.length === 0 ? <p>Você ainda não participa de nenhum servidor.</p> : serverInboxItems.map((item) => <div className={`server-inbox-item${item.server.id === serverId && workspaceMode === "servers" ? " selected" : ""}${item.pending ? " has-pending" : ""}`} key={item.server.id}><button type="button" className="server-inbox-item-open" aria-current={item.server.id === serverId && workspaceMode === "servers" ? "page" : undefined} onClick={() => selectServer(item.server)}><ProfileAvatar name={item.server.name} url={item.server.iconUrl} accent={item.server.accentColor} /><span><strong>{item.server.name}</strong><small>{item.preview}</small></span>{item.pending > 0 ? <b>{item.pending > 99 ? "99+" : item.pending}</b> : <i aria-hidden="true" />}</button>{item.server.ownerId === user.id && <button type="button" className="server-inbox-item-remove" onClick={(event) => { event.stopPropagation(); setServerMenuOpen(false); setError(""); setDeleteTarget({ kind: "server", id: item.server.id, name: item.server.name }); }} aria-label={`Remover servidor ${item.server.name}`} title="Remover servidor"><FontAwesomeIcon icon={faTrashCan} /></button>}</div>)}</div>
            <footer><button type="button" onClick={() => { setServerMenuOpen(false); setDialog("server"); }}><FontAwesomeIcon icon={faPlus} /> Criar servidor</button><small>Somente servidores dos quais você é membro.</small></footer>
          </aside>}
          <button type="button" className={workspaceMode === "friends" ? "active" : ""} onClick={() => { setServerMenuOpen(false); setMembersOpen(false); setChannelDrawerOpen(false); if (directId && directId !== activeVoiceChannelId) setDirectId(""); setWorkspaceMode("friends"); }} title="Amigos"><FontAwesomeIcon icon={faUsers} fixedWidth /> Amigos{privateCall?.status === "ringing" && privateCall.calleeId === user.id ? <i /> : null}</button>
        </nav>
        <span className="account-actions"><span>{profileUser.email}</span><button className={`notification-bell${notificationCount ? " has-notifications" : ""}`} onClick={() => { setServerMenuOpen(false); setNotificationsOpen((current) => !current); }} aria-label={notificationCount ? `${notificationCount} notificações` : "Nenhuma notificação"} title="Notificações"><FontAwesomeIcon icon={faBell} fixedWidth />{notificationCount > 0 && <b>{notificationCount > 99 ? "99+" : notificationCount}</b>}</button><button className="theme-icon-toggle" onClick={toggleTheme} aria-label={theme === "dark" ? "Usar tema claro" : "Usar tema escuro"} title={theme === "dark" ? "Tema claro" : "Tema escuro"}><FontAwesomeIcon icon={theme === "dark" ? faSun : faMoon} fixedWidth /></button><button className="icon-only-action" onClick={onLogout} aria-label="Sair" title="Sair"><FontAwesomeIcon icon={faArrowRightFromBracket} fixedWidth /></button></span>
      </header>
      {notificationsOpen && <aside className="notification-panel" aria-label="Notificações"><header><span><FontAwesomeIcon icon={faBell} /> Notificações</span><button onClick={() => setNotificationsOpen(false)} aria-label="Fechar notificações"><FontAwesomeIcon icon={faXmark} /></button></header>{notificationCount === 0 && <p><b>Tudo tranquilo.</b><small>Nenhuma menção ou solicitação pendente.</small></p>}{mentionNotifications.length > 0 && <section className="mention-notifications"><h3>Menções</h3>{mentionNotifications.map((notification) => <button key={notification.id} className={notification.readAt ? "read" : "unread"} onClick={() => void openMentionNotification(notification)}><ProfileAvatar name={notification.senderDisplayName} url={notification.senderAvatarUrl} /><span><b>{notification.senderDisplayName} mencionou você</b><small>{notification.sourceKind === "channel" ? `#${notification.sourceName}` : "Conversa privada"} · {notification.body}</small></span><time>{new Date(notification.createdAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</time></button>)}</section>}{social.incoming.length > 0 && <section className="friend-request-notifications"><h3>Pedidos de amizade</h3>{social.incoming.map((request) => <article key={request.id}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /><span><b>{request.displayName}</b><small>@{request.username} quer adicionar você</small></span><button className="accept-friend" onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`}><FontAwesomeIcon icon={faCheck} /></button><button className="reject-friend" onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`}><FontAwesomeIcon icon={faXmark} /></button></article>)}</section>}</aside>}
      {adminPanel}
      <div className={`community-layout${membersOpen && workspaceMode === "servers" ? " members-panel-open" : ""}`} style={{ "--channel-list-width": `${channelListWidth}px` } as React.CSSProperties}>
        {(channelDrawerOpen || (membersOpen && workspaceMode === "servers")) && <button type="button" className="mobile-workspace-scrim" aria-label="Fechar painel lateral" onClick={() => { setChannelDrawerOpen(false); setMembersOpen(false); }} />}
        <aside className={`channel-list${channelDrawerOpen ? " drawer-open" : ""}`} id="channel-list-drawer">
          <div className="channel-scroll">
            <div className={`channel-server-title${server?.bannerUrl && workspaceMode === "servers" ? " has-banner" : ""}${workspaceMode === "servers" && server?.ownerId === user.id ? " editable" : ""}`} role={workspaceMode === "servers" && server?.ownerId === user.id ? "button" : undefined} tabIndex={workspaceMode === "servers" && server?.ownerId === user.id ? 0 : undefined} onClick={workspaceMode === "servers" && server?.ownerId === user.id ? openServerSettings : undefined} onKeyDown={workspaceMode === "servers" && server?.ownerId === user.id ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openServerSettings(); } } : undefined} title={workspaceMode === "servers" && server?.ownerId === user.id ? "Editar perfil do servidor" : undefined} style={{ "--server-accent": server?.accentColor ?? "#68806e", backgroundImage: server?.bannerUrl && workspaceMode === "servers" ? `linear-gradient(90deg,rgba(24,25,22,.9),rgba(24,25,22,.48)),url(${profileMediaUrl(server.bannerUrl)})` : undefined } as React.CSSProperties}>{workspaceMode === "servers" && server && <ProfileAvatar className="server-title-icon" name={server.name} url={server.iconUrl} accent={server.accentColor} />}<span><small>{workspaceMode === "friends" ? "Área pessoal" : "Servidor conectado"}</small><b>{workspaceMode === "friends" ? "Amigos" : server?.name ?? "Nenhum servidor"}</b>{workspaceMode === "servers" && server?.description && <em>{server.description}</em>}</span>{workspaceMode === "servers" && server && <button type="button" className="server-title-invite" onClick={(event) => { event.stopPropagation(); void copyInviteLink(); }} aria-label="Copiar convite do servidor" title="Copiar convite do servidor"><FontAwesomeIcon icon={faUserPlus} /></button>}{workspaceMode === "servers" && server?.ownerId === user.id && <FontAwesomeIcon className="server-edit-hint" icon={faPen} />}</div>
            {workspaceMode === "servers" ? <>{servers.length === 0 ? <div className="no-server"><p>Você ainda não tem um servidor.</p><button type="button" className="account-primary" onClick={() => setDialog("server")}>Criar o primeiro</button></div> : <>
              <section><div className="channel-heading"><h2>Salas de texto</h2><button onClick={() => setDialog("text")}>+ nova</button></div>{grouped.text.map((item) => <div className="channel-row" key={item.id}><button className={`channel-primary text-channel ${item.id === channel?.id ? "active" : ""}`} onClick={() => selectText(item)} title={item.name}><span>#</span><span className="channel-name">{item.name}</span></button>{(canManageServer || item.createdBy === user.id) && <button className="channel-delete" onClick={() => requestChannelDeletion(item)} aria-label={`Remover sala de texto ${item.name}`} title="Remover sala"><FontAwesomeIcon icon={faTrashCan} fixedWidth /></button>}</div>)}</section>
              <section><div className="channel-heading"><h2>Salas de voz</h2><button onClick={() => setDialog("voice")}>+ nova</button></div>{grouped.voice.map((item) => <div className="voice-tree-item" key={item.id}><div className="channel-row"><button className={`channel-primary voice-channel ${item.id === channel?.id ? "active" : ""} ${item.id === activeVoiceChannelId ? "joined" : ""}`} onClick={() => void enterVoice(item)} title={item.name}><span><FontAwesomeIcon icon={faVolumeHigh} fixedWidth /></span><span className="channel-name">{item.name}</span></button><button type="button" className="channel-chat" onClick={() => selectVoiceChat(item)} aria-label={`Abrir chat da sala ${item.name}`} title="Abrir chat da sala"><FontAwesomeIcon icon={faComment} fixedWidth /></button><button type="button" className="channel-invite" onClick={() => void copyInviteLink(item.id)} aria-label={`Copiar convite da sala de voz ${item.name}`} title="Convidar para esta sala de voz"><FontAwesomeIcon icon={faUserPlus} fixedWidth /></button>{(canManageServer || item.createdBy === user.id) && <button className="channel-delete" onClick={() => requestChannelDeletion(item)} aria-label={`Remover sala de voz ${item.name}`} title="Remover sala"><FontAwesomeIcon icon={faTrashCan} fixedWidth /></button>}</div><div className="voice-tree-members">{voiceMembers.filter((member) => member.channelId === item.id && (member.userId !== user.id || item.id === activeVoiceChannelId)).map((member) => { const isLocal = member.userId === user.id; const level = isLocal ? localVoiceRef.current.level : member.level; const memberMuted = isLocal ? localVoiceRef.current.muted : member.muted; const memberOutputMuted = isLocal ? localVoiceRef.current.outputMuted : member.outputMuted; const avatar = isLocal ? profileUser.avatarUrl : member.avatarUrl; const accent = isLocal ? profileUser.accentColor : member.accentColor; return <div className={`${level > 8 && !memberMuted ? "talking" : ""}${memberMuted ? " mic-muted" : ""}${memberOutputMuted ? " deafened" : ""}`} key={member.userId} onContextMenu={(event) => { if (isLocal) return; event.preventDefault(); const width = 176; const height = 64; setMemberVolumeMenu({ userId: member.userId, displayName: member.displayName, left: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)), top: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)) }); }}><button className={`voice-member-avatar profile-open-button${memberMuted ? " muted" : ""}`} onClick={() => void openProfile(member.userId)} aria-label={`Ver perfil de ${member.displayName}`}><ProfileAvatar name={member.displayName} url={avatar} accent={accent} /></button><span>{member.displayName}</span>{memberOutputMuted && <span className="deafened-indicator" title="Áudio totalmente mutado" aria-label="Áudio totalmente mutado"><FontAwesomeIcon icon={faHeadphones} /></span>}{memberMuted && <small>mudo</small>}</div>; })}</div></div>)}</section>
            </>}</> : <section className="direct-section friends-list"><div className="channel-heading"><h2>Chats privados</h2></div>{social.incoming.length > 0 && <button className="friend-request-alert" onClick={() => setNotificationsOpen(true)}><FontAwesomeIcon icon={faBell} /> {social.incoming.length} solicitação(ões) pendente(s)</button>}{directConversations.length === 0 && <small className="direct-empty">Abra uma conversa pela tela Amigos para ela aparecer aqui.</small>}{directConversations.map((item) => { const isCurrentCall = privateCall?.conversationId === item.id; return <div className="voice-tree-item direct-row" key={item.id}><div className="channel-row"><button className={`channel-primary ${item.id === directId ? "active" : ""}`} onClick={() => { setDirectId(item.id); setChannelId(""); setChannelDrawerOpen(false); }}><ProfileAvatar className="direct-avatar" name={item.otherDisplayName} url={item.otherAvatarUrl} accent={item.accentColor} />{item.otherDisplayName}<small className={isCurrentCall ? "person-in-call" : "person-out-call"}>{isCurrentCall ? (privateCall?.status === "ringing" ? "chamando" : "em ligação") : "chat"}</small></button></div></div>; })}</section>}
          </div>
          <footer className={`voice-dock${activeVoiceChannelId ? " in-voice" : ""}`}>
            {ownProfileOpen && <aside className="own-profile-popover" style={{ "--profile-accent": profileUser.accentColor ?? "#68806e" } as React.CSSProperties}>
              <div className="own-profile-banner" style={{ backgroundImage: profileUser.bannerUrl ? `linear-gradient(90deg,rgba(22,23,20,.18),rgba(22,23,20,.05)),url(${profileMediaUrl(profileUser.bannerUrl)})` : undefined }} />
              <div className="own-profile-body">
                <div className="own-profile-identity"><span className={`presence-avatar ${profileUser.presenceStatus}`}><ProfileAvatar name={profileUser.displayName} url={profileUser.avatarUrl} accent={profileUser.accentColor} /><i /></span><span><b>{profileUser.displayName}</b><small>@{profileUser.username}</small></span></div>
                {profileUser.bio && <p className="own-profile-note">{profileUser.bio}</p>}
                {activeVoiceChannelId && <section className="own-profile-voice"><header><b>Em voz</b><span>•••</span></header><div><span className="voice-activity-symbol"><FontAwesomeIcon icon={faVolumeHigh} /></span><span><b>{activeVoicePrivate ? "Chamada privada" : activeVoiceLabel}</b><small>{activeVoicePrivate ? `com ${activeVoiceLabel}` : `em ${server?.name ?? "servidor"}`}</small></span></div><button type="button" onClick={focusActiveVoice}>Abrir chamada de voz</button></section>}
                <section className="own-profile-actions">
                  <button type="button" onClick={() => { setOwnProfileOpen(false); setPresenceMenuOpen(false); void openSettings(); }}><FontAwesomeIcon icon={faPen} /><span>Editar perfil</span></button>
                  <button type="button" className="presence-menu-trigger" aria-expanded={presenceMenuOpen} onClick={() => setPresenceMenuOpen((current) => !current)}><i className={`presence-dot ${profileUser.presenceStatus}`} /><span>{PRESENCE_LABELS[profileUser.presenceStatus]}</span><FontAwesomeIcon icon={faChevronRight} /></button>
                </section>
                <section className="own-profile-utility"><button type="button" onClick={() => void copyOwnUserId()}><FontAwesomeIcon icon={faCopy} /><span>{profileIdCopied ? "ID copiado" : "Copiar ID do usuário"}</span></button></section>
              </div>
              {presenceMenuOpen && <aside className="presence-menu" aria-label="Escolher status">{([
                ["online", "Disponível", "Você aparece disponível"],
                ["away", "Ausente", "Você aparece ausente"],
                ["busy", "Ocupado", "Você está ocupado"],
                ["do_not_disturb", "Não incomodar", "Mostra que você não quer ser interrompido"],
                ["invisible", "Invisível", "Você aparece offline"],
              ] as [PresenceStatus, string, string][]).map(([status, label, description]) => <button type="button" className={profileUser.presenceStatus === status ? "active" : ""} key={status} onClick={() => void updatePresenceStatus(status)}><i className={`presence-dot ${status}`} /><span><b>{label}</b><small>{description}</small></span>{profileUser.presenceStatus === status && <FontAwesomeIcon icon={faCheck} />}</button>)}</aside>}
            </aside>}
            {activeVoiceChannelId && <><div className="voice-status-bar">
              <button type="button" className="voice-status-icon voice-network-trigger" aria-expanded={connectionStatsOpen} aria-label="Ver estatísticas da conexão" title="Estatísticas da conexão" onClick={() => { setQuickAudioMenu(""); setConnectionStatsOpen((current) => { const next = !current; if (next) { setConnectionStats(null); setConnectionStatsLoading(true); } return next; }); }}><FontAwesomeIcon icon={faTowerBroadcast} fixedWidth /></button>
              <span className="voice-status-copy"><b>Voz conectada</b><small>{activeVoicePrivate ? activeVoiceLabel : `${activeVoiceServerName} / ${activeVoiceLabel}`}</small></span>
              <button type="button" className="voice-status-hangup" aria-label={activeVoicePrivate ? "Encerrar ligação privada" : "Desconectar da sala de voz"} title={activeVoicePrivate ? "Encerrar ligação" : "Desconectar"} onClick={() => void (activeVoicePrivate ? endPrivateCall() : leaveVoice())}><FontAwesomeIcon icon={faPhoneSlash} fixedWidth /></button>
            </div>
            <div className="voice-dock-controls"><div className="join-quick-controls" aria-label="Ações da chamada"><button type="button" className={mediaState.camera ? "media-active" : ""} disabled={!mediaControlsAvailable} aria-pressed={mediaState.camera} aria-label={mediaState.camera ? "Desligar webcam" : "Ligar webcam"} title={mediaControlsAvailable ? (mediaState.camera ? "Desligar webcam" : "Ligar webcam") : "Entre em uma sala de voz para usar a webcam"} onClick={() => activeRoomRef.current?.toggleCamera()}><FontAwesomeIcon icon={mediaState.camera ? faVideo : faVideoSlash} fixedWidth /></button><button type="button" className={mediaState.screen ? "media-active" : ""} disabled={!mediaControlsAvailable} aria-pressed={mediaState.screen} aria-label={mediaState.screen ? "Parar transmissão de tela" : "Transmitir tela"} title={mediaControlsAvailable ? (mediaState.screen ? "Parar transmissão de tela" : "Transmitir tela") : "Entre em uma sala de voz para transmitir"} onClick={() => activeRoomRef.current?.toggleScreenShare()}><FontAwesomeIcon icon={faDisplay} fixedWidth /></button><button type="button" className={mediaState.movie ? "media-active" : ""} disabled={!syncControlsAvailable} aria-pressed={mediaState.movie} aria-label={mediaState.movie ? "Encerrar sessão de filme" : "Abrir sessão de filme"} title={syncControlsAvailable ? (mediaState.movie ? "Encerrar sessão sincronizada" : "Sessão sincronizada") : "Entre na sala exibida para abrir um filme"} onClick={() => activeRoomRef.current?.toggleSyncSession()}><FontAwesomeIcon icon={faFilm} fixedWidth /></button><button type="button" className={`noise-suppression-action${voiceSettings.noiseSuppression !== "light" ? " media-active" : ""}`} aria-pressed={voiceSettings.noiseSuppression !== "light"} aria-label={voiceSettings.noiseSuppression !== "light" ? "Desligar supressão de ruído" : "Ligar supressão de ruído"} title={voiceSettings.noiseSuppression !== "light" ? "Desligar supressão de ruído" : "Ligar supressão de ruído"} onClick={() => void toggleQuickNoiseSuppression()}><FontAwesomeIcon icon={faWaveSquare} fixedWidth /></button></div></div></>}
            <div className="voice-dock-identity">
              <button type="button" className="voice-dock-status own-profile-trigger" onClick={() => { if (ownProfileOpen) setPresenceMenuOpen(false); setOwnProfileOpen(!ownProfileOpen); }} aria-expanded={ownProfileOpen} title={activeVoiceChannelId ? "Conectado à chamada" : "fora da chamada"}><span className={`presence-avatar ${profileUser.presenceStatus}`}><ProfileAvatar className="dock-avatar" name={profileUser.displayName} url={profileUser.avatarUrl} accent={profileUser.accentColor} /><i /></span><span><b>{profileUser.displayName}</b><small>{activeVoiceChannelId ? `Em voz · ${Math.floor(voiceElapsedSeconds / 60)}:${String(voiceElapsedSeconds % 60).padStart(2, "0")}` : `@${profileUser.username}`}</small></span></button>
              <div className="voice-dock-shortcuts">
                <span className="voice-dock-shortcut"><button type="button" className={micControlMuted ? "active" : ""} disabled={outputControlMuted} aria-pressed={micControlMuted} aria-label={micControlMuted ? "Ativar microfone" : "Mutar microfone"} title={outputControlMuted ? "Ative o áudio antes de ativar o microfone" : (activeVoiceChannelId ? (micControlMuted ? "Ativar microfone" : "Mutar microfone") : (micControlMuted ? "Entrar com microfone mudo" : "Entrar com microfone ligado"))} onClick={toggleMicrophoneControl}><FontAwesomeIcon icon={micControlMuted ? faMicrophoneSlash : faMicrophone} fixedWidth /></button><button type="button" className="voice-dock-shortcut-caret" aria-expanded={quickAudioMenu === "mic"} aria-label="Mais opções de microfone" title="Mais opções de microfone" onClick={() => setQuickAudioMenu((current) => current === "mic" ? "" : "mic")}><FontAwesomeIcon icon={faChevronDown} fixedWidth /></button></span>
                <span className="voice-dock-shortcut"><button type="button" className={outputControlMuted ? "active" : ""} aria-pressed={outputControlMuted} aria-label={outputControlMuted ? "Ativar som" : "Mutar som"} title={activeVoiceChannelId ? (outputControlMuted ? "Ativar som" : "Mutar som e microfone") : (outputControlMuted ? "Entrar com som mudo" : "Entrar com som e microfone mudos")} onClick={toggleOutputControl}><FontAwesomeIcon icon={outputControlMuted ? faVolumeXmark : faHeadphones} fixedWidth /></button><button type="button" className="voice-dock-shortcut-caret" aria-expanded={quickAudioMenu === "output"} aria-label="Mais opções de áudio" title="Mais opções de áudio" onClick={() => setQuickAudioMenu((current) => current === "output" ? "" : "output")}><FontAwesomeIcon icon={faChevronDown} fixedWidth /></button></span>
                <button type="button" className="voice-dock-gear" aria-label="Configurações de voz" title="Configurações de voz" onClick={() => void openSettings()}><FontAwesomeIcon icon={faGear} fixedWidth /></button>
              </div>
            </div>
            {connectionStatsOpen && <div className="connection-stats-popover" role="dialog" aria-label="Estatísticas da conexão">
              <header className="voice-quick-header"><span><FontAwesomeIcon icon={faTowerBroadcast} /><b>Conexão de voz</b></span><button type="button" onClick={() => setConnectionStatsOpen(false)} aria-label="Fechar estatísticas"><FontAwesomeIcon icon={faXmark} /></button></header>
              {connectionStatsLoading && !connectionStats ? <p className="connection-stats-loading">Medindo conexão…</p> : <div className="connection-stats-grid">
                <span><small>Estado</small><b className={`connection-quality ${connectionStats?.status ?? "waiting"}`}>{connectionStats?.status === "connected" ? "Conectada" : connectionStats?.status === "failed" ? "Falhou" : connectionStats?.status === "connecting" ? "Conectando" : connectionStats?.status === "offline" ? "Offline" : "Aguardando"}</b></span>
                <span><small>Participantes</small><b>{connectionStats?.peers ?? 0}</b></span>
                <span><small>Latência</small><b>{connectionStats?.latencyMs == null ? "—" : `${connectionStats.latencyMs} ms`}</b></span>
                <span><small>Perda</small><b>{connectionStats?.packetLossPercent == null ? "—" : `${connectionStats.packetLossPercent}%`}</b></span>
                <span><small>Jitter</small><b>{connectionStats?.jitterMs == null ? "—" : `${connectionStats.jitterMs} ms`}</b></span>
                <span><small>Rota</small><b>{connectionStats?.route === "relay" ? "TURN" : connectionStats?.route === "direct" ? "P2P direta" : connectionStats?.route === "mixed" ? "P2P + TURN" : "—"}{connectionStats?.protocol ? ` · ${connectionStats.protocol}` : ""}</b></span>
              </div>}
              <p className="connection-stats-note">Atualiza automaticamente a cada 2 segundos.</p>
            </div>}
            {quickAudioMenu === "mic" && <div className="voice-quick-menu" role="dialog" aria-label="Opções de microfone">
              <header className="voice-quick-header"><span><FontAwesomeIcon icon={faMicrophone} /><b>Microfone</b></span><button type="button" onClick={() => setQuickAudioMenu("")} aria-label="Fechar opções de microfone"><FontAwesomeIcon icon={faXmark} /></button></header>
              <label className="voice-quick-row voice-quick-device"><span><small>Dispositivo de entrada</small><b>{microphones.find((item) => item.deviceId === selectedMicrophone)?.label ?? "Padrão do sistema"}</b></span><FontAwesomeIcon icon={faChevronRight} /><select value={selectedMicrophone} onChange={(event) => { if (activeVoiceChannelId) void changeMicrophone(event.target.value); else setSelectedMicrophone(event.target.value); }} aria-label="Dispositivo de entrada">{microphones.length ? microphones.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>) : <option value="">Padrão do sistema</option>}</select></label>
              <section className="voice-noise-panel"><label><span><b>Supressão de ruído</b><small>Reduz teclado, ventilador e ruído contínuo. Sua voz é processada apenas neste dispositivo.</small></span><span className="toggle-switch"><input type="checkbox" checked={voiceSettings.noiseSuppression !== "light"} disabled={!activeVoiceChannelId} onChange={() => void toggleQuickNoiseSuppression()} aria-label="Supressão de ruído" /><i /></span></label><div className="voice-mic-test"><b>Teste do microfone</b><div><button type="button" disabled={!activeVoiceChannelId} onClick={() => setMicTestActive((current) => !current)}>{micTestActive ? "Parar" : "Testar"}</button><span className="voice-mic-test-meter" aria-label={micTestActive ? `Nível do microfone ${localVoiceLevel}%` : "Teste inativo"}>{Array.from({ length: 18 }, (_, index) => <i className={micTestActive && localVoiceLevel >= (index + 1) * 5 ? "active" : ""} key={index} />)}</span></div></div><footer><span>Processado localmente pelo Concord</span><button type="button" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}>Ajustes avançados</button></footer></section>
              <div className="voice-quick-row voice-quick-slider"><span><small>Ganho de entrada</small><b>{Math.round(micGain * 100)}%</b></span><input type="range" min={0} max={200} value={Math.round(micGain * 100)} onChange={(event) => changeMicGain(Number(event.target.value) / 100)} aria-label="Volume de entrada" /></div>
              <span className="voice-quick-divider" aria-hidden="true" />
              <button type="button" className="voice-quick-row voice-quick-link" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}><FontAwesomeIcon icon={faGear} fixedWidth /><span>Configurações de voz</span></button>
            </div>}
            {quickAudioMenu === "output" && <div className="voice-quick-menu" role="dialog" aria-label="Opções de áudio">
              <header className="voice-quick-header"><span><FontAwesomeIcon icon={faHeadphones} /><b>Áudio da chamada</b></span><button type="button" onClick={() => setQuickAudioMenu("")} aria-label="Fechar opções de áudio"><FontAwesomeIcon icon={faXmark} /></button></header>
              <div className="voice-quick-row voice-quick-slider"><span><small>Volume das vozes</small><b>{Math.round(masterVolume * 100)}%</b></span><input type="range" min={0} max={100} value={Math.round(masterVolume * 100)} onChange={(event) => changeMasterVolume(Number(event.target.value) / 100)} aria-label="Volume geral da chamada" /><p>Não altera filmes nem transmissões.</p></div>
              <span className="voice-quick-divider" aria-hidden="true" />
              <button type="button" className="voice-quick-row voice-quick-link" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}><FontAwesomeIcon icon={faGear} fixedWidth /><span>Configurações de voz</span></button>
            </div>}
          </footer>
          <div className="channel-list-resizer" role="slider" aria-orientation="vertical" aria-label="Redimensionar lista de canais" aria-valuenow={channelListWidth} aria-valuemin={CHANNEL_LIST_MIN_WIDTH} aria-valuemax={CHANNEL_LIST_MAX_WIDTH} tabIndex={0} onPointerDown={startChannelListResize} onKeyDown={(event) => { if (event.key === "ArrowLeft") { const next = Math.max(CHANNEL_LIST_MIN_WIDTH, channelListWidthRef.current - 16); channelListWidthRef.current = next; setChannelListWidth(next); localStorage.setItem(CHANNEL_LIST_WIDTH_KEY, String(next)); } else if (event.key === "ArrowRight") { const next = Math.min(CHANNEL_LIST_MAX_WIDTH, channelListWidthRef.current + 16); channelListWidthRef.current = next; setChannelListWidth(next); localStorage.setItem(CHANNEL_LIST_WIDTH_KEY, String(next)); } }} />
        </aside>
        <section className="community-content">
          {directChannel && <div style={{ display: workspaceMode === "friends" ? undefined : "none" }} className={`private-workspace ${privateCall?.conversationId === directChannel.id ? "has-private-call" : ""}`}>{privateCall?.conversationId === directChannel.id && <section className="private-call-stage" aria-live="polite"><div className="private-call-heading"><span><small>Ligação privada</small><b>{privateCall.status === "ringing" ? (privateCall.callerId === user.id ? `Ligando para ${privateCallOtherName}…` : `${privateCallOtherName} está ligando…`) : `Em ligação com ${privateCallOtherName}`}</b></span><span className={`call-status ${privateCall.status}`}>{privateCall.status === "ringing" ? "CHAMANDO" : "CONECTADA"}</span></div><div className="private-call-participants"><article className="connected"><ProfileAvatar name={profileUser.displayName} url={profileUser.avatarUrl} accent={profileUser.accentColor} /><b>{profileUser.displayName}</b><small>você</small></article><article className={privatePeerConnected ? "connected" : "waiting"}><ProfileAvatar name={privateCallOtherName} url={direct.otherAvatarUrl} accent={direct.accentColor} /><b>{privateCallOtherName}</b><small>{privatePeerConnected ? "na ligação" : privateCall.status === "ringing" ? "aguardando atender" : "conectando…"}</small></article></div><button className="private-hangup" onClick={() => void endPrivateCall()}><FontAwesomeIcon icon={faPhoneSlash} fixedWidth /> Encerrar</button></section>}<RoomClient ref={directRoomRef} user={profileUser} channel={directChannel} messageScope="direct" directPeerName={direct.otherDisplayName} directPeerId={direct.otherUserId} masterVolume={masterVolume} memberVolumes={memberVolumes} micGain={micGain} onOpenProfile={(userId, anchor) => void openProfile(userId, anchor)} onStartPrivateCall={privateCall ? undefined : () => void startPrivateCall(direct)} callRoomId={directChannel.id} activeVoiceChannelId={activeVoicePrivate ? activeVoiceChannelId : ""} voiceSettings={voiceSettings} onMediaStateChange={setMediaState} onVoicePresenceUpsert={upsertRealtimePresence} onVoicePresenceRemove={removeRealtimePresence} onVoiceChannelUnavailable={() => { void endPrivateCall(); void load(); }} onLocalVoiceActivity={handleLocalVoiceActivity} mobileVoiceLabel={activeVoiceLabel} mobileVoiceHangupTitle="Encerrar ligação" onMobileVoiceHangup={() => void endPrivateCall()} /></div>}
          {workspaceMode === "friends" && !directChannel && <div className="friends-hub">
            <section className="friends-hub-main">
              <div className="friends-hub-tabs" role="tablist" aria-label="Filtrar amigos">
                <button type="button" role="tab" aria-selected={friendsTab === "online"} className={friendsTab === "online" ? "active" : ""} onClick={() => setFriendsTab("online")}>Disponível</button>
                <button type="button" role="tab" aria-selected={friendsTab === "all"} className={friendsTab === "all" ? "active" : ""} onClick={() => setFriendsTab("all")}>Todos</button>
                <button type="button" role="tab" aria-selected={friendsTab === "pending"} className={friendsTab === "pending" ? "active" : ""} onClick={() => setFriendsTab("pending")}>Pendente{social.incoming.length > 0 && <b className="friends-hub-tab-count">{social.incoming.length}</b>}</button>
                <button type="button" className="friends-hub-add" onClick={() => setPeopleOpen(true)}><FontAwesomeIcon icon={faUserPlus} /> Adicionar amigo</button>
              </div>
              <form className="friends-hub-search" onSubmit={(event) => event.preventDefault()}>
                <label htmlFor="friends-filter"><FontAwesomeIcon icon={faMagnifyingGlass} /><span className="visually-hidden">Buscar amigos</span></label>
                <input id="friends-filter" value={friendsFilter} onChange={(event) => setFriendsFilter(event.target.value)} placeholder="Buscar" autoComplete="off" />
              </form>
              {friendsTab === "pending" ? <div className="friends-hub-pending">
                {friendsHubIncoming.length === 0 && friendsHubOutgoing.length === 0 && <p className="friends-hub-empty">Nenhuma solicitação pendente.</p>}
                {friendsHubIncoming.length > 0 && <section><h2 className="friends-hub-heading">Solicitações recebidas — {friendsHubIncoming.length}</h2>{friendsHubIncoming.map((request) => <article className="friends-hub-request" key={request.id}><button className="profile-open-button" onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span><b>{request.displayName}</b><small>@{request.username}</small></span><button className="accept-friend" onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`}><FontAwesomeIcon icon={faCheck} /></button><button className="reject-friend" onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`}><FontAwesomeIcon icon={faXmark} /></button></article>)}</section>}
                {friendsHubOutgoing.length > 0 && <section><h2 className="friends-hub-heading">Aguardando resposta — {friendsHubOutgoing.length}</h2>{friendsHubOutgoing.map((request) => <article className="friends-hub-request" key={request.id}><button className="profile-open-button" onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span><b>{request.displayName}</b><small>@{request.username}</small></span></article>)}</section>}
              </div> : <>
                <h2 className="friends-hub-heading">{friendsTab === "online" ? "Disponível" : "Todos"} — {friendsHubList.length}</h2>
                {friendsHubList.length === 0 ? <p className="friends-hub-empty">{social.friends.length === 0 ? "Você ainda não tem amigos. Que tal adicionar um?" : friendsTab === "online" ? "Ninguém disponível agora." : "Nenhum amigo encontrado para essa busca."}</p> : <ul className="friends-hub-list">
                  {friendsHubList.map((friend) => <li key={friend.id}>
                    <button className="profile-open-button" onClick={() => void openProfile(friend.id)} aria-label={`Ver perfil de ${friend.displayName}`}><span className={`presence-avatar ${friend.presenceStatus}`}><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} /><i /></span></button>
                    <span className="friends-hub-identity"><b>{friend.displayName}</b><small>{PRESENCE_LABELS[friend.presenceStatus]}</small></span>
                    <button type="button" className="icon-action" onClick={() => void startDirect(friend)} aria-label={`Enviar mensagem para ${friend.displayName}`} title="Enviar mensagem"><FontAwesomeIcon icon={faComment} /></button>
                    <span className="friends-hub-more">
                      <button type="button" className="icon-action friend-more-trigger" aria-expanded={friendMenuFor === friend.id} aria-label={`Mais ações para ${friend.displayName}`} title="Mais ações" onClick={() => setFriendMenuFor((current) => current === friend.id ? "" : friend.id)}><FontAwesomeIcon icon={faEllipsisVertical} /></button>
                      {friendMenuFor === friend.id && <div className="friend-more-menu" role="menu"><button type="button" role="menuitem" onClick={() => requestFriendRemoval(friend)}><FontAwesomeIcon icon={faXmark} /> Remover amizade</button></div>}
                    </span>
                  </li>)}
                </ul>}
              </>}
            </section>
            <aside className="friends-active-now">
              <h2>Ativo agora</h2>
              {activeFriends.length === 0 ? <p className="friends-hub-empty">Nenhum amigo em sala de voz ou ligação agora.</p> : <ul>{activeFriends.map(({ friend, detail }) => <li key={friend.id}><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} /><span><b>{friend.displayName}</b><small>{detail}</small></span></li>)}</ul>}
            </aside>
          </div>}
          <div style={{ display: workspaceMode === "servers" ? undefined : "none", height: "100%", minHeight: 0, overflow: "hidden" }}>
          {channel && server ? <RoomClient ref={roomRef} user={profileUser} channel={channel} callRoomId={channel.id} activeVoiceChannelId={activeVoicePrivate ? "" : activeVoiceChannelId} masterVolume={masterVolume} memberVolumes={memberVolumes} micGain={micGain} voiceSettings={voiceSettings} onOpenProfile={(userId, anchor) => void openProfile(userId, anchor)} onOpenMembers={() => void openMembers()} membersPanelOpen={membersOpen} onMediaStateChange={setMediaState} onVoicePresenceUpsert={upsertRealtimePresence} onVoicePresenceRemove={removeRealtimePresence} onVoiceChannelUnavailable={() => { void leaveVoice(); void load(); }} onLocalVoiceActivity={handleLocalVoiceActivity} mobileVoiceLabel={`${activeVoiceServerName} / ${activeVoiceLabel}`} mobileVoiceHangupTitle="Desconectar" onMobileVoiceHangup={() => void leaveVoice()} /> : <div className="empty-community"><h1>Crie ou entre em um servidor</h1><p>Servidores são privados e aparecem somente para membros.</p></div>}
          </div>
        </section>
        {membersOpen && workspaceMode === "servers" && <aside className="members-sidebar" id="server-members-panel" aria-label={server ? `Membros de ${server.name}` : "Membros do servidor"}>
          <header className="members-sidebar-header"><span><FontAwesomeIcon icon={faUsers} /><span><b>Membros</b><small>{server?.name}</small></span></span><button type="button" onClick={closeMembersModal} aria-label="Fechar membros" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></header>
          <div className="members-sidebar-scroll social-dialog">
            {!membersLoading && social.friends.filter((friend) => !members.some((member) => member.id === friend.id)).length > 0 && <section><h2>Convidar amigos</h2>{social.friends.filter((friend) => !members.some((member) => member.id === friend.id)).map((friend) => <article key={friend.id}><button className="profile-open-button" onClick={() => void openProfile(friend.id)} aria-label={`Ver perfil de ${friend.displayName}`}><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} /></button><span><b>{friend.displayName}</b><small>@{friend.username}</small></span><button className="search-add-action" disabled={invitingFriendId === friend.id} onClick={() => void inviteFriendToServer(friend)} aria-label={`Convidar ${friend.displayName} para o servidor`}><FontAwesomeIcon icon={faPaperPlane} /><span className="members-invite-label">{invitingFriendId === friend.id ? "Enviando…" : "Convidar"}</span></button></article>)}</section>}
            <section><h2>{membersLoading ? "Carregando…" : `${members.length} membro${members.length === 1 ? "" : "s"}`}</h2>
              {!membersLoading && members.map((member) => <article key={member.id}><button className="profile-open-button" onClick={() => void openProfile(member.id)} aria-label={`Ver perfil de ${member.displayName}`}><ProfileAvatar name={member.displayName} url={member.avatarUrl} accent={member.accentColor} /></button><span><b>{member.displayName}</b><small>@{member.username} · {PRESENCE_LABELS[member.presenceStatus]}</small></span>{member.isOwner && <span className="member-owner-mark" title="Dono do servidor">Dono</span>}</article>)}
            </section>
            {error && <p className="form-error">{error}</p>}
          </div>
        </aside>}
      </div>
      {privateCall?.status === "ringing" && privateCall.calleeId === user.id && <div className="retro-modal incoming-call-modal" role="dialog" aria-modal="true" onPointerDown={(event) => dismissOnBackdrop(event, () => void rejectPrivateCall())}><section><div className="window-title"><span>Ligação recebida</span><button type="button" className="modal-close" onClick={() => void rejectPrivateCall()} aria-label="Fechar" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></div><div className="incoming-call"><i className="incoming-avatar">{privateCall.callerDisplayName.slice(0, 2).toUpperCase()}</i><small>CHAMADA PRIVADA</small><h2>{privateCall.callerDisplayName}</h2><p>está ligando para você…</p><div><button className="reject-call" onClick={() => void rejectPrivateCall()}><FontAwesomeIcon icon={faXmark} /> Recusar</button><button className="accept-call" onClick={() => void acceptPrivateCall()}><FontAwesomeIcon icon={faPhone} /> Atender</button></div></div></section></div>}
      {dialog && <div className="retro-modal" role="dialog" aria-modal="true" onPointerDown={(event) => dismissOnBackdrop(event, () => { setDialog(null); setError(""); })}><section><div className="window-title"><span>{dialog === "server" ? "Criar servidor" : `Criar sala de ${dialog === "text" ? "texto" : "voz"}`}</span><button type="button" className="modal-close" onClick={() => { setDialog(null); setError(""); }} aria-label="Fechar" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></div><form className="classic-dialog app-form" onSubmit={dialog === "server" ? createServer : createChannel}>
        <label>{dialog === "server" ? "Nome do servidor" : "Nome da sala"}<input name="name" minLength={2} maxLength={60} required /></label>
        {error && <p className="form-error">{error}</p>}<button className="account-primary">Criar</button>
      </form></section></div>}
      {settingsOpen && settingsDraft && <div className="retro-modal settings-modal user-settings-modal" role="dialog" aria-modal="true" onPointerDown={(event) => dismissOnBackdrop(event, closeSettingsModal)}><section><div className="window-title"><span>Configurações pessoais</span><button type="button" className="modal-close" disabled={settingsSaving} onClick={closeSettingsModal} aria-label="Fechar" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></div><div className="settings-layout"><nav className="settings-nav"><button type="button" className={settingsTab === "profile" ? "active" : ""} onClick={() => setSettingsTab("profile")}>Perfil</button><button type="button" className={settingsTab === "voice" ? "active" : ""} onClick={() => setSettingsTab("voice")}>Voz e vídeo</button></nav><div className="settings-dialog app-form">
        {settingsTab === "profile" && <fieldset className="profile-settings"><legend>Seu perfil</legend><div className="settings-section-intro"><h2>Perfil</h2><p>Escolha como seu nome, apresentação e identidade visual aparecem no Concord.</p></div><div className="profile-preview user-profile-preview" style={{ "--profile-accent": profileDraft.accentColor } as React.CSSProperties}><div className="profile-preview-cover" style={{ backgroundImage: profileDraft.bannerUrl ? `linear-gradient(90deg,rgba(24,25,22,.25),rgba(24,25,22,.1)),url(${profileMediaUrl(profileDraft.bannerUrl)})` : undefined }} /><label className="avatar-upload-trigger" title={profileUploading === "avatar" ? "Enviando foto de perfil…" : "Alterar foto de perfil"}><ProfileAvatar name={profileDraft.displayName || "Você"} url={profileDraft.avatarUrl} accent={profileDraft.accentColor} /><span className="avatar-upload-overlay" aria-hidden="true"><FontAwesomeIcon icon={faCamera} /></span><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={Boolean(profileUploading)} onChange={(event) => { settingsDirtyRef.current = true; const file = event.target.files?.[0]; if (file) void uploadProfileAsset(file, "avatar"); event.currentTarget.value = ""; }} /></label><span className="profile-preview-copy"><b>{profileDraft.displayName || "Seu nome"}</b><small>@{profileUser.username} · {profileDraft.bio || "Escreva uma apresentação curta."}</small></span><label className="banner-upload-trigger" title={profileUploading === "banner" ? "Enviando banner…" : "Alterar banner"}><FontAwesomeIcon icon={faCamera} /><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={Boolean(profileUploading)} onChange={(event) => { settingsDirtyRef.current = true; const file = event.target.files?.[0]; if (file) void uploadProfileAsset(file, "banner"); event.currentTarget.value = ""; }} /></label></div><label className="profile-displayname">Nome de exibição<input value={profileDraft.displayName} minLength={2} maxLength={80} onChange={(event) => { settingsDirtyRef.current = true; setProfileDraft((current) => ({ ...current, displayName: event.target.value })); }} required /></label><label className="profile-bio">Sobre você<textarea value={profileDraft.bio} maxLength={280} rows={3} onChange={(event) => { settingsDirtyRef.current = true; setProfileDraft((current) => ({ ...current, bio: event.target.value })); }} placeholder="Jogos, filmes e o que seus amigos devem saber…" /></label><label className="accent-picker">Cor do perfil<input type="color" value={profileDraft.accentColor} onChange={(event) => { settingsDirtyRef.current = true; setProfileDraft((current) => ({ ...current, accentColor: event.target.value })); }} /></label></fieldset>}
        {settingsTab === "voice" && <><fieldset><legend>Voz e microfone</legend><label>Microfone<select value={selectedMicrophone} onChange={(event) => { settingsDirtyRef.current = true; if (activeVoiceChannelId) void changeMicrophone(event.target.value); else setSelectedMicrophone(event.target.value); }}>{microphones.length ? microphones.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>) : <option value="">padrão do sistema</option>}</select></label>{activeVoiceChannelId && <label className="voice-master-volume"><FontAwesomeIcon icon={masterVolume === 0 ? faVolumeXmark : faVolumeHigh} fixedWidth /><span className="voice-master-volume-label">Volume da chamada</span><input type="range" min={0} max={100} value={Math.round(masterVolume * 100)} onChange={(event) => changeMasterVolume(Number(event.target.value) / 100)} aria-label="Volume da chamada" /><small>{Math.round(masterVolume * 100)}%</small></label>}<label className="toggle-row">Supressão de ruído<span className="toggle-switch"><input type="checkbox" checked={settingsDraft.noiseSuppression !== "light"} onChange={(event) => { settingsDirtyRef.current = true; setSettingsDraft((current) => current ? { ...current, noiseSuppression: event.target.checked ? "strong" : "light", noiseGate: "aggressive" } : current); }} /><i /></span></label><div className="settings-checks"><label><input type="checkbox" checked={settingsDraft.echoCancellation} onChange={(event) => { settingsDirtyRef.current = true; setSettingsDraft((current) => current ? { ...current, echoCancellation: event.target.checked } : current); }} /> Cancelamento de eco</label><label><input type="checkbox" checked={settingsDraft.autoGainControl} onChange={(event) => { settingsDirtyRef.current = true; setSettingsDraft((current) => current ? { ...current, autoGainControl: event.target.checked } : current); }} /> Ganho automático do microfone</label></div></fieldset>
<fieldset><legend>Ao entrar em uma chamada</legend><div className="settings-checks"><label><input type="checkbox" checked={joinMicMuted} disabled={joinOutputMuted} onChange={(event) => updateJoinMicMuted(event.target.checked)} /> Entrar com microfone mudo</label><label><input type="checkbox" checked={joinOutputMuted} onChange={(event) => { if (event.target.checked) updateJoinMicMuted(true); updateJoinOutputMuted(event.target.checked); }} /> Entrar sem ouvir áudio</label></div></fieldset></>}
        {error && <p className="form-error">{error}</p>}
      </div></div></section></div>}
      {serverSettingsOpen && serverDraft && server && <div className="retro-modal settings-modal server-settings-modal" role="dialog" aria-modal="true" onPointerDown={(event) => dismissOnBackdrop(event, closeServerSettingsModal)}>
        <section>
          <div className="window-title"><span>Configurações do servidor</span><button type="button" className="modal-close" disabled={settingsSaving} onClick={closeServerSettingsModal} aria-label="Fechar" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></div>
          <div className="settings-layout">
            <nav className="settings-nav server-settings-nav" aria-label="Configurações do servidor"><small>Servidor de {server.name}</small><button type="button" className="active">Perfil do servidor</button></nav>
            <form className="settings-dialog app-form server-profile-form" onSubmit={saveServerProfile}>
              <fieldset className="profile-settings"><legend>Identidade de {server.name}</legend><div className="settings-section-intro"><h2>Perfil do servidor</h2><p>Defina como o servidor aparece para membros e em links de convite.</p></div><div className="profile-preview server-profile-preview" style={{ "--profile-accent": serverDraft.accentColor } as React.CSSProperties}><div className="profile-preview-cover" style={{ backgroundImage: serverDraft.bannerUrl ? `linear-gradient(90deg,rgba(24,25,22,.28),rgba(24,25,22,.12)),url(${profileMediaUrl(serverDraft.bannerUrl)})` : undefined }} /><label className="avatar-upload-trigger" title={profileUploading === "server-icon" ? "Enviando ícone…" : "Alterar ícone do servidor"}><ProfileAvatar name={serverDraft.name || "Servidor"} url={serverDraft.iconUrl} accent={serverDraft.accentColor} /><span className="avatar-upload-overlay" aria-hidden="true"><FontAwesomeIcon icon={faCamera} /></span><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={Boolean(profileUploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadProfileAsset(file, "server-icon"); event.currentTarget.value = ""; }} /></label><span className="profile-preview-copy"><b>{serverDraft.name || "Servidor"}</b><small>{serverDraft.description || "Servidor privado do Concord"}</small></span><label className="banner-upload-trigger" title={profileUploading === "server-banner" ? "Enviando banner…" : "Alterar banner"}><FontAwesomeIcon icon={faCamera} /><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={Boolean(profileUploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadProfileAsset(file, "server-banner"); event.currentTarget.value = ""; }} /></label></div><label>Nome<input value={serverDraft.name} minLength={2} maxLength={60} onChange={(event) => setServerDraft((current) => current ? { ...current, name: event.target.value } : current)} required /></label><label className="profile-bio">Descrição<textarea value={serverDraft.description} maxLength={280} rows={3} onChange={(event) => setServerDraft((current) => current ? { ...current, description: event.target.value } : current)} /></label><label className="accent-picker">Cor do servidor<input type="color" value={serverDraft.accentColor} onChange={(event) => setServerDraft((current) => current ? { ...current, accentColor: event.target.value } : current)} /></label></fieldset>
              {error && <p className="form-error">{error}</p>}<div className="settings-actions"><button type="button" onClick={closeServerSettingsModal}>Cancelar</button><button className="account-primary" disabled={settingsSaving}>{settingsSaving ? "Salvando…" : "Salvar perfil"}</button></div>
            </form>
          </div>
        </section>
      </div>}
      {peopleOpen && <div className="retro-modal social-modal" role="dialog" aria-modal="true" onPointerDown={(event) => dismissOnBackdrop(event, closePeopleModal)}><section><div className="window-title"><span>Adicionar amigo</span><button type="button" className="modal-close" onClick={closePeopleModal} aria-label="Fechar" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></div><div className="social-dialog">
        <section className="friend-search-section"><h2>Encontrar uma pessoa</h2><p>Use o @nome permanente escolhido por ela no cadastro.</p><form className="friend-search-form" onSubmit={searchFriend}><label><FontAwesomeIcon icon={faMagnifyingGlass} /><input value={friendSearch} onChange={(event) => { setFriendSearch(event.target.value); setFriendSearchStatus("idle"); setFriendSearchResult(null); setFriendSearchError(""); }} minLength={3} maxLength={33} placeholder="@nome" autoComplete="off" /></label><button disabled={friendSearchStatus === "loading"}>{friendSearchStatus === "loading" ? "Buscando…" : "Buscar"}</button></form>{friendSearchStatus === "idle" && <div className="friend-search-hint">Nenhuma conta é exibida até você fazer uma busca.</div>}{friendSearchStatus === "missing" && <div className="friend-search-empty"><FontAwesomeIcon icon={faMagnifyingGlass} /><span><b>Não encontramos esse usuário.</b><small>{friendSearchError || "Confira se o @nome foi digitado corretamente."}</small></span></div>}{friendSearchStatus === "found" && friendSearchResult && <article className="friend-search-result"><button className="profile-open-button" onClick={() => void openProfile(friendSearchResult.id)} aria-label={`Ver perfil de ${friendSearchResult.displayName}`}><ProfileAvatar name={friendSearchResult.displayName} url={friendSearchResult.avatarUrl} accent={friendSearchResult.accentColor} /></button><span><b>{friendSearchResult.displayName}</b><small>@{friendSearchResult.username}</small></span>{friendSearchResult.relationship === "none" ? <button className="search-add-action" onClick={() => void sendFriendRequest(friendSearchResult)} aria-label={`Adicionar ${friendSearchResult.displayName}`}><FontAwesomeIcon icon={faUserPlus} /> Adicionar</button> : friendSearchResult.relationship === "friend" ? <><button className="search-add-action" onClick={() => void startDirect(friendSearchResult)} aria-label={`Conversar com ${friendSearchResult.displayName}`}><FontAwesomeIcon icon={faComment} /> Conversar</button><span className="friend-relationship friend">Já é seu amigo</span></> : <span className={`friend-relationship ${friendSearchResult.relationship}`}>{friendSearchResult.relationship === "outgoing" ? "Solicitação enviada" : "Pedido recebido — veja o sino"}</span>}</article>}</section>
        {error && <p className="form-error">{error}</p>}
        {social.incoming.length > 0 && <section><h2>Solicitações recebidas</h2>{social.incoming.map((request) => <article key={request.id}><button className="profile-open-button" onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span><b>{request.displayName}</b><small>@{request.username}</small></span><button className="accept-friend" onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`}><FontAwesomeIcon icon={faCheck} /></button><button className="reject-friend" onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`}><FontAwesomeIcon icon={faXmark} /></button></article>)}</section>}
        {social.outgoing.length > 0 && <section><h2>Aguardando resposta</h2>{social.outgoing.map((request) => <article key={request.id}><button className="profile-open-button" onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span><b>{request.displayName}</b><small>@{request.username}</small></span></article>)}</section>}
      </div></section></div>}
      {pendingInvite && <div className="retro-modal invite-preview-modal" role="dialog" aria-modal="true" onPointerDown={(event) => dismissOnBackdrop(event, cancelPendingInvite)}><section><div className="window-title"><span>Convite para servidor</span><button type="button" className="modal-close" onClick={cancelPendingInvite} aria-label="Fechar" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></div><div className="classic-dialog invite-preview-dialog"><ProfileAvatar name={pendingInvite.server.name} url={pendingInvite.server.iconUrl} /><h2>{pendingInvite.server.name}</h2>{pendingInvite.server.description && <p className="invite-preview-description">{pendingInvite.server.description}</p>}<p>{pendingInvite.server.memberCount} membro{pendingInvite.server.memberCount === 1 ? "" : "s"}</p>{error && <p className="form-error">{error}</p>}{pendingInvite.server.channel ? <div className="voice-invite-card"><div className="voice-invite-heading"><FontAwesomeIcon icon={faVolumeHigh} fixedWidth /><b>{pendingInvite.server.channel.name}</b></div><p className="voice-invite-status">{pendingInvite.server.channel.voiceMembers.length === 0 ? "Ninguém está em voz" : pendingInvite.server.channel.voiceMembers.join(", ")}</p><button type="button" className="voice-invite-join" onClick={() => void confirmPendingInvite()}><FontAwesomeIcon icon={faVolumeHigh} fixedWidth /> Entrar na chamada de voz</button><small className="voice-invite-note">Apenas membros do servidor podem ver quem está em um canal de voz.</small></div> : <div className="invite-preview-actions"><button type="button" onClick={cancelPendingInvite}>Cancelar</button><button type="button" className="account-primary" onClick={() => void confirmPendingInvite()}>Entrar</button></div>}</div></section></div>}
      {profileView && <aside className="profile-card-popover" role="dialog" aria-label={`Perfil de ${profileView.displayName}`} style={profileAnchor ? { left: profileAnchor.left, top: profileAnchor.top } : undefined}><button className="profile-popover-close" onClick={() => { setProfileView(null); setProfileAnchor(null); }} aria-label="Fechar perfil"><FontAwesomeIcon icon={faXmark} /></button><article className="public-profile-card" style={{ "--profile-accent": profileView.accentColor ?? "#68806e" } as React.CSSProperties}><div className="public-profile-banner" style={{ backgroundImage: profileView.bannerUrl ? `linear-gradient(90deg,rgba(22,23,20,.22),rgba(22,23,20,.08)),url(${profileMediaUrl(profileView.bannerUrl)})` : undefined }} /><span className={`presence-avatar public ${profileView.presenceStatus}`}><ProfileAvatar name={profileView.displayName} url={profileView.avatarUrl} accent={profileView.accentColor} /><i /></span><div className="public-profile-copy"><h2>{profileView.displayName}</h2><small>@{profileView.username} · {PRESENCE_LABELS[profileView.presenceStatus]}</small><p>{profileView.bio || "Este usuário ainda não escreveu uma apresentação."}</p></div></article></aside>}
      {deleteTarget && <div className="retro-modal" role="dialog" aria-modal="true" onPointerDown={(event) => dismissOnBackdrop(event, closeDeleteModal)}><section><div className="window-title"><span>Confirmar remoção</span><button type="button" className="modal-close" disabled={deleting} onClick={closeDeleteModal} aria-label="Fechar" title="Fechar"><FontAwesomeIcon icon={faXmark} /></button></div><div className="classic-dialog delete-dialog"><span className="delete-symbol"><FontAwesomeIcon icon={faTrashCan} /></span><h2>{deleteTarget.kind === "server" ? "Remover servidor?" : deleteTarget.kind === "channel" ? "Remover sala?" : "Desfazer amizade?"}</h2><p><b>{deleteTarget.name}</b>{deleteTarget.kind === "friend" ? " deixará de ser seu amigo." : " será removido permanentemente."}</p><p>{deleteTarget.kind === "server" ? "Todas as salas, mensagens e chamadas deste servidor também serão apagadas." : deleteTarget.kind === "channel" ? `As mensagens${deleteTarget.channelKind === "voice" ? " e a chamada ativa" : ""} desta sala também serão apagadas.` : "Vocês podem voltar a ser amigos depois, mas o pedido precisa ser enviado de novo. As conversas privadas continuam disponíveis."}</p>{error && <p className="form-error">{error}</p>}<div className="delete-actions"><button type="button" disabled={deleting} onClick={closeDeleteModal}>Cancelar</button><button type="button" className="danger-button" disabled={deleting} onClick={() => void confirmDeletion()}>{deleting ? "Removendo…" : deleteTarget.kind === "friend" ? "Desfazer amizade" : "Remover definitivamente"}</button></div></div></section></div>}
      {memberVolumeMenu && <div className="member-context-menu" role="menu" style={{ left: memberVolumeMenu.left, top: memberVolumeMenu.top }}>
        <div className="member-context-menu-header">{memberVolumeMenu.displayName}</div>
        <div className="member-context-menu-item">
          <FontAwesomeIcon icon={(memberVolumes[memberVolumeMenu.userId] ?? 1) === 0 ? faVolumeXmark : faVolumeHigh} fixedWidth />
          <input type="range" min={0} max={100} value={Math.round((memberVolumes[memberVolumeMenu.userId] ?? 1) * 100)} onChange={(event) => changeMemberVolume(memberVolumeMenu.userId, Number(event.target.value) / 100)} aria-label={`Volume de ${memberVolumeMenu.displayName}`} />
          <small>{Math.round((memberVolumes[memberVolumeMenu.userId] ?? 1) * 100)}%</small>
        </div>
      </div>}
      {notice && <div className="retro-toast">{notice}</div>}
    </main>
  );
}

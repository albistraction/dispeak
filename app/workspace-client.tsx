"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { RiBugFill, RiNotificationFill, RiCameraFill, RiChat3Fill, RiCheckboxCircleFill, RiCastFill, RiHeadphoneFill, RiMicFill, RiMicOffFill, RiArrowDownSFill, RiArrowRightSFill, RiPhoneFill, RiPlayFill, RiSendPlaneFill, RiVolumeUpFill, RiVolumeMuteFill, RiDeleteBinFill } from "@remixicon/react";
import { RiFileCopyFill, RiPencilFill, RiGroupFill, RiMoonFill, RiLogoutBoxRFill, RiMenuFill, RiMore2Fill, RiMovieFill, RiAddFill, RiSearchFill, RiSettings3Fill, RiVoiceprintFill, RiSunFill, RiSignalTowerFill, RiSoundModuleFill, RiUserAddFill, RiVideoOnFill, RiVideoOffFill, RiCloseFill, RiSidebarFoldFill, RiSidebarUnfoldFill, RiHashtag, RiArrowDownSLine, RiVipCrownFill } from "@remixicon/react";
import { API_URL, api, prefetch } from "./api-client";
import { BugReportWidget, type BugReportHandle } from "./bug-report";
import { ensureConcordDesktopBridge } from "./concord-desktop";
import { useEscapeClose } from "./overlay-utils";
import { extractYouTubeVideoId } from "./playback-sync";
import { computeBackoffDelayMs } from "./room-client/connection-recovery";
import RoomClient, { type RoomClientHandle, type VoiceConnectionStats } from "./room-client";
import { playUiSound, primeUiSounds } from "./ui-sounds";
import { Badge, Button, Dialog, FormError, IconButton, ImageCropDialog, InlineLabel, Select, TextArea, TextInput, Toast, type CropKind } from "./ui";
import { DEFAULT_VOICE_SETTINGS, NOISE_SUPPRESSION_DESCRIPTIONS, NOISE_SUPPRESSION_LABELS, NOISE_SUPPRESSION_ORDER, normalizeVoiceSettings, type NoiseSuppressionProfile, type VoiceSettings } from "./voice-settings";
import type { Channel, DeleteTarget, DirectConversation, FriendOverview, FriendSummary, InvitePreviewServer, MentionNotification, MicrophoneOption, PendingInvite, PresenceStatus, PrivateCall, Server, ServerMember, User, UserSearchResult, VoiceMember } from "./workspace-client/types";
import { PRESENCE_DOT_CLASS, ProfileAvatar, PresenceRing } from "./workspace-client/profile-avatar";
import { profileMediaUrl } from "./workspace-client/media-cdn";
import { ServerRail } from "./workspace-client/server-rail";
import { createRevisionTracker, createVoiceRosterStore, deriveVisibleMembers, hasAnyActiveSession, isStaleRevision, recordAppliedRevision, reconcileVoiceRosterSnapshot, removeVoiceSession, sessionKeyFor, upsertVoiceSession } from "./workspace-client/voice-roster";

export type { InvitePreviewChannel, InvitePreviewServer, User, VoiceMember } from "./workspace-client/types";

const REALTIME_PRESENCE_GRACE_MS = 12_000;
const USER_PRESENCE_HEARTBEAT_MS = 20_000;
const USER_PRESENCE_IDLE_MS = 5 * 60_000;
const WORKSPACE_TICKET_TIMEOUT_MS = 8_000;
const WORKSPACE_SOCKET_OPEN_TIMEOUT_MS = 10_000;
const WORKSPACE_HEARTBEAT_MS = 15_000;
const WORKSPACE_STALE_AFTER_MS = 45_000;
const EMPTY_FRIENDS: FriendOverview = { friends: [], incoming: [], outgoing: [] };
const PRESENCE_LABELS: Record<PresenceStatus, string> = { online: "Disponível", away: "Ausente", busy: "Ocupado", do_not_disturb: "Não incomodar", invisible: "Offline" };
const CHANNEL_LIST_MIN_WIDTH = 220;
const CHANNEL_LIST_MAX_WIDTH = 400;
const CHANNEL_LIST_DEFAULT_WIDTH = 317;
const RAIL_WIDTH = 72;
/* faixa que a barra de servidores e a coluna de canais reservam embaixo para o painel do usuário flutuante
   (58 de altura a 8 da borda; ele cobre 16px do fim da lista). Cresce com a dock de voz — ver userDockRef. */
const USER_DOCK_MIN_INSET = 50;
const USER_DOCK_OVERLAP = 8;
/* banner do servidor: primeiro item da lista de canais, 136 de altura; o cabeçalho de 49 flutua sobre o topo dele e ganha fundo quando ele sai de baixo (136 − 49) */
const CHANNEL_BANNER_SCROLL_OFFSET = 87;
const CHANNEL_LIST_WIDTH_KEY = "concord-channel-list-width";
const MEMBERS_OPEN_KEY = "concord-members-open";
const COLLAPSED_CATEGORIES_KEY = "concord-collapsed-categories";
const WIDE_LAYOUT_QUERY = "(min-width: 1024px)";
const SERVER_MENU_ITEM = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-stone-700 hover:bg-brand-500 hover:text-white dark:text-stone-200 dark:hover:bg-brand-500 dark:hover:text-white";
const channelRowClass = (active: boolean) => `group flex min-h-8 items-center gap-0.5 rounded-lg pr-2 transition-colors ${active ? "bg-stone-300/60 font-medium text-stone-900 dark:bg-white/10 dark:text-white" : "font-normal text-stone-500 hover:bg-stone-200/70 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-white/5 dark:hover:text-stone-100"}`;
/* link do canal: 32 de altura, padding 4 8, ícone 20 a 8 da esquerda, texto 16 */
const CHANNEL_LINK_CLASS = "flex h-8 min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-left text-base leading-5";
const CHANNEL_ACTION_BASE = "hidden h-6 w-6 shrink-0 place-items-center rounded-md text-stone-500 transition-colors group-hover:grid group-focus-within:grid dark:text-stone-400";
const CHANNEL_ACTION_CLASS = `${CHANNEL_ACTION_BASE} hover:text-stone-800 dark:hover:text-stone-100`;
const CHANNEL_DELETE_ACTION_CLASS = `${CHANNEL_ACTION_BASE} hover:text-red-600 dark:hover:text-red-400`;
/* painel do usuário: botões de 32 com raio 8; mic e fone são divididos (32 + 1 + seta de 16) */
const DOCK_ICON_CLASS = "!rounded-lg";
const DOCK_SPLIT_MAIN_CLASS = "!rounded-l-lg !rounded-r-none";
const DOCK_SPLIT_CARET_CLASS = "voice-dock-shortcut-caret !w-4 !rounded-l-none !rounded-r-lg";
const DOCK_DANGER_ICON_CLASS = "!text-red-600 dark:!text-red-400";
const isWideLayout = () => typeof window !== "undefined" && window.matchMedia(WIDE_LAYOUT_QUERY).matches;
const MEDIA_DOCK_ACTION_BASE = "!h-8 !w-full !rounded-lg";
const mediaDockActionClass = (active: boolean) => `${MEDIA_DOCK_ACTION_BASE} ${active
  ? "!bg-brand-500 !text-white hover:!bg-brand-600"
  : "!bg-stone-100 !text-stone-600 hover:!bg-stone-200 dark:!bg-white/5 dark:!text-stone-300 dark:hover:!bg-white/10"}`;

type LiveWatchKind = "screen" | "camera" | "sync";
type ProfileAssetTarget = "avatar" | "banner" | "server-icon" | "server-banner";
type SoundboardSound = { id: string; title: string; mp3Url: string };
type LiveActivityPopover = {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  accentColor?: string;
  serverId: string;
  channelId: string;
  channelName: string;
  screenSharing: boolean;
  syncSession: boolean;
  previewStream: MediaStream | null;
  // Sessão sincronizada nunca tem stream pra assinar (mídia não passa pelo
  // Concord) — isto é só metadado (ver getSyncPreview em room-client.tsx).
  syncPreview: { kind: "video" | "youtube"; mediaUrl: string; mediaTitle: string } | null;
  left: number;
  top: number;
};

function LiveActivityPreview({ activity }: { activity: LiveActivityPopover }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activity.previewStream) return;
    video.srcObject = activity.previewStream;
    void video.play().catch(() => undefined);
    return () => { if (video.srcObject === activity.previewStream) video.srcObject = null; };
  }, [activity.previewStream]);

  const youtubeId = activity.syncPreview?.kind === "youtube" ? extractYouTubeVideoId(activity.syncPreview.mediaUrl) : null;

  return <div className="relative aspect-video w-full overflow-hidden bg-stone-950">
    {activity.previewStream
      ? <video ref={videoRef} className="h-full w-full bg-black object-contain" autoPlay playsInline muted aria-label={`Prévia da transmissão de ${activity.displayName}`} />
      : youtubeId
      // Só a miniatura pública do vídeo — não é ao vivo (a posição real só o
      // player de quem está assistindo sabe), mas identifica o que está passando.
      ? <div className="relative h-full w-full">
        <img className="h-full w-full object-cover" src={`https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`} alt="" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-transparent" />
        <span className="absolute left-3 right-3 top-3 truncate text-center text-[10px] font-medium text-white/80">{activity.syncPreview!.mediaTitle}</span>
      </div>
      : activity.syncPreview
      // URL direta: o próprio navegador de quem visualiza carrega o mesmo
      // arquivo que o condutor já carrega (nunca passa pelo Concord) — dá
      // pra tocar de verdade aqui, não só uma miniatura.
      ? <video className="h-full w-full bg-black object-contain" src={activity.syncPreview.mediaUrl} autoPlay loop muted playsInline aria-label={`Prévia de ${activity.syncPreview.mediaTitle}`} />
      : <div className="absolute inset-0 grid place-items-center" style={{ backgroundColor: activity.accentColor ?? "#68806e" }}>
        <div className="absolute inset-0 bg-gradient-to-br from-black/5 via-black/25 to-black/70" />
        <ProfileAvatar name={activity.displayName} url={activity.avatarUrl} accent={activity.accentColor} size="2xl" className="relative ring-2 ring-white/60" />
        <span className="absolute left-3 right-3 top-3 truncate text-center text-[10px] font-medium text-white/70">Prévia disponível ao conectar à sala</span>
      </div>}
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent" />
  </div>;
}

/* Categoria recolhível da coluna de canais (salas de texto, salas de voz, chats privados). */
function ChannelCategory({ label, collapsed, onToggle, onCreate, createLabel, children }: { label: string; collapsed: boolean; onToggle: () => void; onCreate?: () => void; createLabel?: string; children: React.ReactNode }) {
  return <li className="pt-4">
    <div className="flex h-6 items-center pl-4 pr-2">
      <h2 className="min-w-0 flex-1"><button type="button" className="flex w-full min-w-0 items-center gap-1 text-left text-sm/[18px] font-medium text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100" aria-expanded={!collapsed} onClick={onToggle}><span className="truncate">{label}</span><RiArrowDownSLine className={`h-3 w-3 shrink-0 transition-transform ${collapsed ? "-rotate-90" : ""}`} /></button></h2>
      {onCreate && <button type="button" className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-stone-500 hover:bg-stone-200 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-100" onClick={onCreate} aria-label={createLabel} data-tooltip={createLabel}><RiAddFill className="h-4 w-4" /></button>}
    </div>
    <ul className="grid px-2" aria-label={label}>{children}</ul>
  </li>;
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
  // topo do painel de notificações: 8px abaixo do cabeçalho onde está o sino (57 = 49 + 8; a faixa de admin empurra o cabeçalho para baixo)
  const [notificationsTop, setNotificationsTop] = useState(57);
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
  // Coluna fixa de membros em telas largas (aberta por padrão, preferência lembrada); gaveta sobreposta nas estreitas.
  const [membersOpen, setMembersOpen] = useState(() => isWideLayout() && localStorage.getItem(MEMBERS_OPEN_KEY) !== "0");
  const [wideLayout, setWideLayout] = useState(isWideLayout);
  const [collapsedCategories, setCollapsedCategories] = useState<string[]>(() => { if (typeof window === "undefined") return []; try { const saved: unknown = JSON.parse(localStorage.getItem(COLLAPSED_CATEGORIES_KEY) ?? "[]"); return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string") : []; } catch { return []; } });
  const [channelDrawerOpen, setChannelDrawerOpen] = useState(false); // sidebar de canais em drawer, só ≤760px — ver .channel-list.drawer-open no CSS
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [invitingFriendId, setInvitingFriendId] = useState("");
  const [pendingInvite, setPendingInvite] = useState<PendingInvite | null>(null);
  const [pendingVoiceJoin, setPendingVoiceJoin] = useState<{ serverId: string; channelId: string; watch?: { userId: string; kind: LiveWatchKind } } | null>(null);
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
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [soundboardTab, setSoundboardTab] = useState<"search" | "trending">("trending");
  const [soundboardQuery, setSoundboardQuery] = useState("");
  const [soundboardResults, setSoundboardResults] = useState<SoundboardSound[]>([]);
  const [soundboardTrending, setSoundboardTrending] = useState<SoundboardSound[]>([]);
  const [soundboardLoading, setSoundboardLoading] = useState(false);
  const [soundboardError, setSoundboardError] = useState("");
  const [soundboardJustPlayed, setSoundboardJustPlayed] = useState("");
  const [micTestActive, setMicTestActive] = useState(false);
  const [micListenEnabled, setMicListenEnabled] = useState(false);
  const micMonitorAudioRef = useRef<HTMLAudioElement | null>(null);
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
  // "Sair de todos os dispositivos" (ver docs/agent-index/unresolved.md item
  // 8, recurso de segurança que faltava): confirmação de 2 cliques em vez de
  // um modal novo — o 1º clique troca o rótulo por 4s, o 2º de verdade chama
  // a API. Encerra a sessão atual também (quem pediu espera isso).
  const [logoutAllConfirming, setLogoutAllConfirming] = useState(false);
  async function logoutAllDevices() {
    if (!logoutAllConfirming) {
      setLogoutAllConfirming(true);
      window.setTimeout(() => setLogoutAllConfirming(false), 4000);
      return;
    }
    setLogoutAllConfirming(false);
    await api("/api/auth/logout-all", { method: "POST" }).catch(() => undefined);
    onLogout();
  }
  const [settingsTab, setSettingsTab] = useState<"profile" | "voice">("profile");
  const settingsDirtyRef = useRef(false);
  const settingsApplyTimeoutRef = useRef<number | null>(null);
  const [profileDraft, setProfileDraft] = useState({ displayName: user.displayName, bio: user.bio ?? "", avatarUrl: user.avatarUrl ?? "", bannerUrl: user.bannerUrl ?? "", accentColor: user.accentColor ?? "#68806e" });
  const [serverDraft, setServerDraft] = useState<{ name: string; description: string; iconUrl: string; bannerUrl: string; accentColor: string } | null>(null);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);
  const [profileUploading, setProfileUploading] = useState<ProfileAssetTarget | null>(null);
  const [imageCrop, setImageCrop] = useState<{ file: File; target: ProfileAssetTarget } | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [channelListWidth, setChannelListWidth] = useState(CHANNEL_LIST_DEFAULT_WIDTH);
  const channelListWidthRef = useRef(CHANNEL_LIST_DEFAULT_WIDTH);
  const userDockRef = useRef<HTMLElement>(null);
  const [userDockInset, setUserDockInset] = useState(USER_DOCK_MIN_INSET);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [channelBannerScrolled, setChannelBannerScrolled] = useState(false);
  const [bugCelebrating, setBugCelebrating] = useState(false);
  const bugReportRef = useRef<BugReportHandle>(null);
  const [activityPopover, setActivityPopover] = useState<LiveActivityPopover | null>(null);
  const isInitialLoadRef = useRef(true);
  const [mediaState, setMediaState] = useState({ screen: false, camera: false, movie: false, movieConductor: false });
  const roomRef = useRef<RoomClientHandle>(null);
  const directRoomRef = useRef<RoomClientHandle>(null);
  const localVoiceRef = useRef({ level: 0, muted: false, outputMuted: false, screenSharing: false, syncSession: false });
  const activeVoiceChannelRef = useRef("");
  // Presença de voz "quente" reconciliada POR SESSÃO (não só por usuário) —
  // ver app/workspace-client/voice-roster.ts. Corrige o bug real de duas
  // abas/dispositivos do mesmo usuário: a saída de uma sessão nunca apaga a
  // outra, só o usuário some quando NENHUMA sessão dele continua ativa.
  const voiceRosterStoreRef = useRef(createVoiceRosterStore());
  // Revisão monotônica por canal já aplicada (ver VoiceRosterChange.Revision
  // no backend) — segunda linha de defesa contra um evento entregue fora de
  // ordem, complementar à entrega ordenada por consumidor único do backend
  // (VoiceRosterBridge).
  const voiceRosterRevisionRef = useRef(createRevisionTracker());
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
    /* só a primeiríssima chamada (disparada no mount) reaproveita o prefetch que
       page.tsx começou em paralelo com a checagem de sessão — qualquer load()
       posterior (criar servidor, voz caiu, etc.) precisa de dado fresco de verdade */
    const reuseInitialPrefetch = isInitialLoadRef.current;
    isInitialLoadRef.current = false;
    const fetchServers = reuseInitialPrefetch ? prefetch<{ servers: Server[] }> : api<{ servers: Server[] }>;
    const fetchFriends = reuseInitialPrefetch ? prefetch<FriendOverview> : api<FriendOverview>;
    const fetchDirect = reuseInitialPrefetch ? prefetch<{ conversations: DirectConversation[] }> : api<{ conversations: DirectConversation[] }>;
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
        fetchServers("/api/servers"),
        Promise.all([fetchFriends("/api/friends"), fetchDirect("/api/direct")]),
      ]);
      setServers(result.servers);
      /* aquece o cache HTTP do navegador pros ícones dos servidores assim que a lista
         chega — quando o usuário realmente vir a barra lateral, a imagem já baixou */
      for (const item of result.servers) { if (item.iconUrl) new Image().src = profileMediaUrl(item.iconUrl); }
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
    /* espelha no <html> para que conteúdo portalizado (createPortal para document.body,
       ex.: o modal de sessão sincronizada em room-client.tsx) também fique dentro do
       escopo [data-theme] usado pelas variantes dark: do Tailwind */
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);
  useEffect(() => {
    setSidebarCollapsed(localStorage.getItem("concord-sidebar-collapsed") === "1");
  }, []);
  useEffect(() => {
    const query = window.matchMedia(WIDE_LAYOUT_QUERY);
    const onChange = () => setWideLayout(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  function toggleCategory(key: string) {
    setCollapsedCategories((current) => {
      const next = current.includes(key) ? current.filter((item) => item !== key) : [...current, key];
      localStorage.setItem(COLLAPSED_CATEGORIES_KEY, JSON.stringify(next));
      return next;
    });
  }
  function toggleSidebarCollapsed() {
    setSidebarCollapsed((current) => {
      const next = !current;
      localStorage.setItem("concord-sidebar-collapsed", next ? "1" : "0");
      return next;
    });
  }
  useEffect(() => {
    const saved = Number(localStorage.getItem(CHANNEL_LIST_WIDTH_KEY));
    if (!saved) return;
    const clamped = Math.min(CHANNEL_LIST_MAX_WIDTH, Math.max(CHANNEL_LIST_MIN_WIDTH, saved));
    channelListWidthRef.current = clamped;
    setChannelListWidth(clamped);
  }, []);
  // A dock flutuante cresce quando a voz conecta (status + ações da chamada): a faixa reservada acompanha a altura real.
  useEffect(() => {
    const dock = userDockRef.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    let active = true;
    const observer = new ResizeObserver(() => { if (active && dock.offsetHeight > 0) setUserDockInset(Math.max(USER_DOCK_MIN_INSET, dock.offsetHeight - USER_DOCK_OVERLAP)); });
    observer.observe(dock);
    return () => { active = false; observer.disconnect(); };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    if (!serverMenuOpen && !notificationsOpen && !ownProfileOpen && !profileView && !activityPopover && !friendMenuFor && !memberVolumeMenu && !quickAudioMenu && !connectionStatsOpen && !soundboardOpen && !channelDrawerOpen) return;
    const closeAllFloatingPanels = () => {
      setServerMenuOpen(false);
      setNotificationsOpen(false);
      setOwnProfileOpen(false);
      setPresenceMenuOpen(false);
      setProfileView(null);
      setProfileAnchor(null);
      setActivityPopover(null);
      setFriendMenuFor("");
      setMemberVolumeMenu(null);
      setQuickAudioMenu("");
      setConnectionStatsOpen(false);
      setSoundboardOpen(false);
      setChannelDrawerOpen(false);
    };
    const dismissFloatingPanels = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (serverMenuOpen && !target.closest(".server-menu-panel, .server-menu-trigger")) setServerMenuOpen(false);
      if (notificationsOpen && !target.closest(".notification-panel, .notification-bell")) setNotificationsOpen(false);
      if (ownProfileOpen && !target.closest(".own-profile-popover, .own-profile-trigger")) {
        setOwnProfileOpen(false);
        setPresenceMenuOpen(false);
      }
      if (profileView && !target.closest(".profile-card-popover, .profile-open-button, .chat-message-author, button[aria-label^='Ver perfil de']")) {
        setProfileView(null);
        setProfileAnchor(null);
      }
      if (activityPopover && !target.closest(".live-activity-popover, .live-activity-trigger")) setActivityPopover(null);
      if (friendMenuFor && !target.closest(".friend-more-menu, .friend-more-trigger")) setFriendMenuFor("");
      if (memberVolumeMenu && !target.closest(".member-context-menu")) setMemberVolumeMenu(null);
      if (quickAudioMenu && !target.closest(".voice-quick-menu, .voice-dock-shortcut-caret")) setQuickAudioMenu("");
      if (connectionStatsOpen && !target.closest(".connection-stats-popover, .voice-network-trigger")) setConnectionStatsOpen(false);
      if (soundboardOpen && !target.closest(".soundboard-popover, .soundboard-trigger")) setSoundboardOpen(false);
      if (channelDrawerOpen && !target.closest(".channel-list, .channel-drawer-toggle")) setChannelDrawerOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") closeAllFloatingPanels(); };
    document.addEventListener("pointerdown", dismissFloatingPanels, true);
    document.addEventListener("keydown", dismissOnEscape);
    return () => { document.removeEventListener("pointerdown", dismissFloatingPanels, true); document.removeEventListener("keydown", dismissOnEscape); };
  }, [serverMenuOpen, notificationsOpen, ownProfileOpen, profileView, activityPopover, friendMenuFor, memberVolumeMenu, quickAudioMenu, connectionStatsOpen, soundboardOpen, channelDrawerOpen]);
  /* Esc fecha modais não-destrutivos; confirmação de exclusão e ligação recebida ficam de fora de propósito. */
  useEscapeClose(dialog !== null, () => { setDialog(null); setError(""); });
  useEscapeClose(settingsOpen && !imageCrop, closeSettingsModal);
  useEscapeClose(serverSettingsOpen && !imageCrop, closeServerSettingsModal);
  useEscapeClose(Boolean(imageCrop), () => setImageCrop(null));
  useEscapeClose(peopleOpen, closePeopleModal);
  useEscapeClose(membersOpen && !wideLayout, closeMembersModal);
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
  // async function (não const) de propósito: fica hoisted no escopo do componente,
  // então o hub de tempo real abaixo (workspaceEventHandlersRef) e o efeito de
  // resync de reconexão podem referenciá-la mesmo definida mais adiante no arquivo.
  async function refreshCall() {
    try {
      const result = await api<{ call: PrivateCall | null }>("/api/private-calls/active", { cache: "no-store" });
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
  }
  useEffect(() => { void refreshCall(); }, []);
  async function refreshMembers() {
    if (!membersOpen || !server) return;
    try {
      const result = await api<{ members: ServerMember[] }>(`/api/servers/${server.id}/members`, { cache: "no-store" });
      setMembers(result.members);
    } catch { /* mantém o último estado durante falhas transitórias */ }
  }
  async function refreshMentions() {
    try {
      const result = await api<{ notifications: MentionNotification[] }>("/api/notifications", { cache: "no-store" });
      applyMentionNotifications(result.notifications);
    } catch { /* mantém as notificações atuais durante falhas transitórias */ }
  }
  useEffect(() => { void refreshMentions(); }, []);
  // Substitui o polling REST periódico (chamada privada a cada 1s, amizades/DMs
  // a cada 4s, membros do servidor a cada 4s quando o painel está aberto,
  // menções a cada 3s e presença de voz global a cada 3s — ver histórico de
  // commits) por UMA conexão WebSocket de sessão de usuário (não por sala; a
  // sala de voz continua com sua própria sinalização em RoomClient/VoiceSignaling.cs).
  // Ticket de curta duração via REST, igual ao padrão já usado pela sinalização
  // de voz — ver backend/WorkspaceRealtime.cs. Sem retomada/linger de propósito:
  // ao contrário da malha de voz, uma queda deste socket não tem nenhum efeito
  // colateral visível a outros usuários, então uma reconexão simplesmente
  // resincroniza cada fatia por REST em vez de tentar preservar/repetir eventos.
  // refreshSocial() lança em falha (outros chamadores tratam o erro pra mostrar
  // mensagem) — aqui o disparo é em segundo plano, então engole a falha
  // transitória como todo o resto desta seção (o próximo evento tenta de novo).
  const refreshSocialSilently = () => void refreshSocial().catch(() => undefined);
  const workspaceEventHandlersRef = useRef<{ handle: (type: string, payload: unknown) => void; resyncAll: () => Promise<void> }>({ handle: () => {}, resyncAll: async () => {} });
  workspaceEventHandlersRef.current.handle = (type, payload) => {
    if (type === "call_changed") void refreshCall();
    else if (type === "social_changed") refreshSocialSilently();
    else if (type === "members_changed") void refreshMembers();
    else if (type === "mention_changed") void refreshMentions();
    else if (type === "voice_roster_changed") applyVoiceRosterChange(payload);
  };
  workspaceEventHandlersRef.current.resyncAll = async () => {
    await Promise.all([refreshCall(), refreshSocial().catch(() => undefined), refreshMembers(), refreshMentions(), refreshVoiceRoster()]);
  };
  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let socketOpenTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let livenessTimer: number | null = null;
    let ticketController: AbortController | null = null;
    let connecting = false;
    let reconnectAttempt = 0;
    let everConnected = false;
    let lastServerActivityAt = 0;
    const clearConnectionTimers = () => {
      if (socketOpenTimer !== null) window.clearTimeout(socketOpenTimer);
      if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
      if (livenessTimer !== null) window.clearInterval(livenessTimer);
      socketOpenTimer = null;
      heartbeatTimer = null;
      livenessTimer = null;
    };
    const scheduleReconnect = () => {
      if (!active || reconnectTimer !== null) return;
      const delay = computeBackoffDelayMs(reconnectAttempt, { baseMs: 1000, capMs: 8000 });
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(() => { reconnectTimer = null; void connect(); }, delay);
    };
    const nudgeReconnect = () => {
      if (!active) return;
      if (connecting || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
      socket = null;
      if (reconnectTimer !== null) { window.clearTimeout(reconnectTimer); reconnectTimer = null; }
      void connect();
    };
    const handleOnline = () => nudgeReconnect();
    const handleVisible = () => { if (document.visibilityState === "visible") nudgeReconnect(); };
    const connect = async () => {
      if (!active || socket || connecting) return;
      connecting = true;
      const controller = new AbortController();
      ticketController = controller;
      const ticketTimeout = window.setTimeout(() => controller.abort(), WORKSPACE_TICKET_TIMEOUT_MS);
      try {
        const result = await api<{ ticket: string }>("/api/workspace/signal-ticket", { method: "POST", cache: "no-store", signal: controller.signal });
        if (!active) return;
        const webSocketBase = API_URL.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
        const nextSocket = new WebSocket(`${webSocketBase}/ws/workspace?ticket=${encodeURIComponent(result.ticket)}`);
        socket = nextSocket;
        socketOpenTimer = window.setTimeout(() => {
          socketOpenTimer = null;
          if (socket === nextSocket && nextSocket.readyState !== WebSocket.OPEN) nextSocket.close();
        }, WORKSPACE_SOCKET_OPEN_TIMEOUT_MS);
        nextSocket.onopen = () => {
          if (socketOpenTimer !== null) { window.clearTimeout(socketOpenTimer); socketOpenTimer = null; }
          reconnectAttempt = 0;
          lastServerActivityAt = Date.now();
          const sendHeartbeat = () => {
            if (nextSocket.readyState === WebSocket.OPEN) nextSocket.send(JSON.stringify({ type: "heartbeat" }));
          };
          sendHeartbeat();
          heartbeatTimer = window.setInterval(sendHeartbeat, WORKSPACE_HEARTBEAT_MS);
          livenessTimer = window.setInterval(() => {
            if (nextSocket.readyState === WebSocket.OPEN && Date.now() - lastServerActivityAt >= WORKSPACE_STALE_AFTER_MS)
              nextSocket.close(4000, "heartbeat timeout");
          }, WORKSPACE_HEARTBEAT_MS);
          // A primeira conexão da montagem não precisa de resync: load() e os
          // efeitos de fetch inicial de cada fatia já cobrem isso. Só uma
          // reconexão de verdade pode ter perdido eventos enquanto caiu.
          if (everConnected) void workspaceEventHandlersRef.current.resyncAll();
          everConnected = true;
        };
        nextSocket.onmessage = (event) => {
          let parsed: { type?: string; payload?: unknown };
          try { parsed = JSON.parse(String(event.data)); } catch { return; }
          lastServerActivityAt = Date.now();
          if (parsed.type === "heartbeat_ack") return;
          if (typeof parsed.type === "string") workspaceEventHandlersRef.current.handle(parsed.type, parsed.payload);
        };
        nextSocket.onclose = () => {
          if (socket !== nextSocket) return;
          socket = null;
          clearConnectionTimers();
          if (active) scheduleReconnect();
        };
        nextSocket.onerror = () => nextSocket.close();
      } catch { if (active) scheduleReconnect(); }
      finally {
        window.clearTimeout(ticketTimeout);
        if (ticketController === controller) ticketController = null;
        connecting = false;
      }
    };
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisible);
    window.addEventListener("pageshow", handleVisible);
    void connect();
    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisible);
      window.removeEventListener("pageshow", handleVisible);
      ticketController?.abort();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      clearConnectionTimers();
      socket?.close(1000, "workspace desmontado");
    };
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
    // Mesma ressalva do efeito de presença de voz logo abaixo: um `pagehide`
    // que entra no BFCache (`event.persisted === true`) não é um encerramento
    // de verdade — a página volta pelo `pageshow` segundos depois. Encerrar a
    // ligação privada nesse caso derrubaria uma chamada que continuaria
    // funcionando se a aba não tivesse sido "congelada" achando que era saída.
    const endOnPageHide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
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
  // Seed inicial (mount) e resync depois de uma reconexão do hub — dali em
  // diante, join/saída/mudo/surdo/tela/sessão sincronizada chegam por push
  // (evento "voice_roster_changed", ver applyVoiceRosterChange) em vez de
  // poll. Reconciliação AUTORITATIVA de verdade (ver
  // reconcileVoiceRosterSnapshot): antes esta função só adicionava
  // participantes — nunca removia quem não estava mais no snapshot, deixando
  // fantasma depois de uma reconexão do hub que perdeu um "left" no meio.
  async function refreshVoiceRoster() {
    // Capturado ANTES do fetch: uma sessão que chegar por push (voice_roster_changed)
    // enquanto o snapshot ainda está em voo é mais NOVA que ele — a
    // reconciliação nunca pode apagá-la só porque o snapshot (mais velho) não
    // a contém ainda.
    const fetchStartedAt = Date.now();
    try {
      const result = await api<{ members: VoiceMember[] }>("/api/voice/presence", { cache: "no-store" });
      reconcileVoiceRosterSnapshot(voiceRosterStoreRef.current, result.members, {
        now: Date.now(),
        fetchStartedAt,
        isRecentlyDeparted: (userId) => Date.now() - (departedPresenceRef.current.get(userId) ?? -Infinity) < REALTIME_PRESENCE_GRACE_MS,
      });
      setVoiceMembers(deriveVisibleMembers(voiceRosterStoreRef.current));
    } catch { /* a sessão pode estar sendo restaurada */ }
  }
  useEffect(() => { void refreshVoiceRoster(); }, []);
  function applyVoiceRosterChange(payload: unknown) {
    const data = payload as { kind?: string; member?: VoiceMember; revision?: number } | null;
    if (!data?.member) return;
    const channelId = data.member.channelId;
    // Segunda linha de defesa contra evento fora de ordem — a entrega em si
    // já é ordenada por um único consumidor no backend (VoiceRosterBridge).
    if (isStaleRevision(voiceRosterRevisionRef.current, channelId, data.revision)) return;
    recordAppliedRevision(voiceRosterRevisionRef.current, channelId, data.revision);
    if (data.kind === "left") removeRealtimePresence(data.member.userId, data.member.sessionId ?? undefined);
    else upsertRealtimePresence(data.member);
  }
  useEffect(() => {
    /* mantém o próprio indicador de "transmitindo tela"/"sessão sincronizada" (visível
       pros outros na sidebar sem precisar entrar na call) em sincronia com o dock local */
    localVoiceRef.current = { ...localVoiceRef.current, screenSharing: mediaState.screen, syncSession: mediaState.movie };
  }, [mediaState.screen, mediaState.movie]);
  useEffect(() => {
    if (!activeVoiceChannelId) return;
    // `pagehide` dispara não só ao fechar a aba de verdade, mas também ao
    // entrar no BFCache (navegação para trás/frente, troca de app no celular
    // que suspende a aba) — nesses casos `event.persisted === true` e a
    // página volta pelo `pageshow` (ver o efeito de reconexão do hub) sem que
    // a sinalização de voz ou a malha WebRTC tenham necessariamente caído.
    // Sem esta checagem, um `pagehide` temporário apagava a presença de uma
    // chamada que ia ser retomada instantes depois — bug real relatado como
    // "sumiu da sidebar sem sair da call".
    const leaveOnPageHide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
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
    if (quickAudioMenu !== "mic") { setMicTestActive(false); setMicListenEnabled(false); setLocalVoiceLevel(0); }
  }, [quickAudioMenu]);
  // Mesmo padrão de debounce + AbortController do GIF search (app/room-client.tsx) — troca de endpoint pro soundboard MyInstants.
  useEffect(() => {
    if (!soundboardOpen) return;
    const query = soundboardQuery.trim();
    if (query.length < 2) { setSoundboardResults([]); setSoundboardError(""); return; }
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setSoundboardLoading(true);
      setSoundboardError("");
      try {
        const result = await api<{ results: SoundboardSound[] }>(`/api/myinstants/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        setSoundboardResults(result.results);
      } catch (caught) {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) setSoundboardError(caught instanceof Error ? caught.message : "Não foi possível buscar sons.");
      } finally {
        if (!controller.signal.aborted) setSoundboardLoading(false);
      }
    }, 350);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [soundboardOpen, soundboardQuery]);
  useEffect(() => {
    if (!soundboardOpen || soundboardTab !== "trending" || soundboardQuery.trim().length >= 2 || soundboardTrending.length) return;
    const controller = new AbortController();
    setSoundboardLoading(true);
    api<{ results: SoundboardSound[] }>("/api/myinstants/trending", { signal: controller.signal })
      .then((result) => setSoundboardTrending(result.results))
      .catch((caught) => { if (!(caught instanceof DOMException && caught.name === "AbortError")) setSoundboardError(caught instanceof Error ? caught.message : "Não foi possível carregar os sons em alta."); })
      .finally(() => { if (!controller.signal.aborted) setSoundboardLoading(false); });
    return () => controller.abort();
  }, [soundboardOpen, soundboardTab, soundboardQuery, soundboardTrending.length]);
  // Monitoração do teste de microfone: liga a própria voz processada (saída
  // do supressor, já em uso pela chamada) num <audio> local só enquanto o
  // teste E "ouvir minha voz" estiverem ativos. Reexecuta ao trocar de modo
  // de supressão (voiceSettings muda depois de applyVoiceSettings), então a
  // troca de Desligado/Padrão/Forte durante o teste sempre religa na saída
  // nova sem precisar reabrir o microfone. O cleanup roda em toda
  // reexecução e na desmontagem — nunca deixa a reprodução tocando sozinha.
  useEffect(() => {
    const audio = micMonitorAudioRef.current;
    if (!audio) return;
    if (!micTestActive || !micListenEnabled || !activeVoiceChannelId) { audio.pause(); audio.srcObject = null; return; }
    const stream = activeRoomRef.current?.getMicMonitorStream() ?? null;
    audio.srcObject = stream;
    if (stream) void audio.play().catch(() => undefined);
    return () => { audio.pause(); audio.srcObject = null; };
  }, [micTestActive, micListenEnabled, activeVoiceChannelId, voiceSettings.noiseSuppression, voiceSettings.noiseGate, activeRoomRef]);
  useEffect(() => {
    if (!pendingVoiceJoin || !channel || channel.id !== pendingVoiceJoin.channelId || channel.kind !== "voice") return;
    const pending = pendingVoiceJoin;
    setPendingVoiceJoin(null);
    void enterVoice(channel).then(() => {
      if (pending.watch) roomRef.current?.watchLive(pending.watch.userId, pending.watch.kind);
    });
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
  const canManageServer = Boolean(server && (server.ownerId === user.id || user.role === "admin"));
  const serverKey = server?.id ?? "";
  // A lista de membros também alimenta os avatares do chat, então carrega a cada troca de servidor (uma chamada, não polling).
  useEffect(() => {
    if (!serverKey) return;
    let active = true;
    api<{ members: ServerMember[] }>(`/api/servers/${serverKey}/members`, { cache: "no-store" })
      .then((result) => { if (active) setMembers(result.members); })
      .catch(() => undefined)
      .finally(() => { if (active) setMembersLoading(false); });
    return () => { active = false; };
  }, [serverKey]);
  const memberGroups = useMemo(() => [
    { label: "Dono", members: members.filter((member) => member.isOwner) },
    { label: "Disponível", members: members.filter((member) => !member.isOwner && member.presenceStatus !== "invisible") },
    { label: "Offline", members: members.filter((member) => !member.isOwner && member.presenceStatus === "invisible") },
  ].filter((group) => group.members.length > 0), [members]);
  const voiceUserIds = useMemo(() => { const channelIds = new Set(server?.channels.map((item) => item.id) ?? []); return new Set(voiceMembers.filter((member) => channelIds.has(member.channelId)).map((member) => member.userId)); }, [voiceMembers, server]);
  const authorDirectory = useMemo(() => {
    const directory = new Map<string, { avatarUrl?: string | null; accentColor?: string }>();
    for (const member of members) directory.set(member.id, { avatarUrl: member.avatarUrl, accentColor: member.accentColor });
    for (const friend of social.friends) directory.set(friend.id, { avatarUrl: friend.avatarUrl, accentColor: friend.accentColor });
    for (const item of directConversations) directory.set(item.otherUserId, { avatarUrl: item.otherAvatarUrl, accentColor: item.accentColor });
    directory.set(profileUser.id, { avatarUrl: profileUser.avatarUrl, accentColor: profileUser.accentColor });
    return directory;
  }, [members, social.friends, directConversations, profileUser]);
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

  function prepareProfileAsset(file: File, target: ProfileAssetTarget) {
    setError("");
    setImageCrop({ file, target });
  }

  async function confirmProfileAsset(file: File) {
    const target = imageCrop?.target;
    if (!target) return;
    if (target === "avatar" || target === "banner") settingsDirtyRef.current = true;
    setImageCrop(null);
    await uploadProfileAsset(file, target);
  }

  async function uploadProfileAsset(file: File, target: ProfileAssetTarget) {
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
    if (isWideLayout()) localStorage.setItem(MEMBERS_OPEN_KEY, membersOpen ? "0" : "1");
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

  function closeMembersModal() { if (isWideLayout()) localStorage.setItem(MEMBERS_OPEN_KEY, "0"); setMembersOpen(false); }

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
    const [overview, conversations] = await Promise.all([api<FriendOverview>("/api/friends", { cache: "no-store" }), api<{ conversations: DirectConversation[] }>("/api/direct", { cache: "no-store" })]);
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
    const activeTrigger = document.activeElement instanceof HTMLElement
      ? document.activeElement.getBoundingClientRect()
      : null;
    const resolvedAnchor = anchor ?? activeTrigger;
    if (resolvedAnchor) {
      const width = Math.min(330, window.innerWidth - 20);
      const height = 390;
      setProfileAnchor({
        left: Math.max(10, Math.min(resolvedAnchor.left, window.innerWidth - width - 10)),
        top: Math.max(10, resolvedAnchor.bottom + height > window.innerHeight ? resolvedAnchor.top - height - 8 : resolvedAnchor.bottom + 8),
      });
    } else {
      setProfileAnchor(null);
    }
    try {
      const result = await api<{ user: User }>(`/api/profiles/${userId}`, { cache: "no-store" });
      setProfileView(result.user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível abrir este perfil.");
    }
  }

  function openLiveActivity(member: VoiceMember, target: Channel, anchor: { left: number; right: number; top: number; bottom: number }) {
    const width = Math.min(360, window.innerWidth - 20);
    const height = member.screenSharing && member.syncSession ? 510 : 410;
    setServerMenuOpen(false);
    setNotificationsOpen(false);
    setOwnProfileOpen(false);
    setPresenceMenuOpen(false);
    setProfileView(null);
    setProfileAnchor(null);
    setActivityPopover({
      userId: member.userId,
      displayName: member.displayName,
      avatarUrl: member.userId === user.id ? profileUser.avatarUrl : member.avatarUrl,
      accentColor: member.userId === user.id ? profileUser.accentColor : member.accentColor,
      serverId: target.serverId,
      channelId: target.id,
      channelName: target.name,
      screenSharing: Boolean(member.screenSharing),
      syncSession: Boolean(member.syncSession),
      previewStream: member.screenSharing && activeVoiceChannelId === target.id && !activeVoicePrivate
        ? roomRef.current?.getLivePreview(member.userId, "screen") ?? null
        : null,
      syncPreview: member.syncSession && activeVoiceChannelId === target.id && !activeVoicePrivate
        ? roomRef.current?.getSyncPreview() ?? null
        : null,
      left: Math.max(10, Math.min(anchor.left, window.innerWidth - width - 10)),
      top: Math.max(10, anchor.bottom + height > window.innerHeight ? anchor.top - height - 8 : anchor.bottom + 8),
    });
  }

  async function watchLive(activity: LiveActivityPopover, kind: LiveWatchKind) {
    const targetServer = servers.find((item) => item.id === activity.serverId);
    const target = targetServer?.channels.find((item) => item.id === activity.channelId && item.kind === "voice");
    if (!targetServer || !target) {
      setActivityPopover(null);
      setNotice("Essa transmissão não está mais disponível.");
      return;
    }
    setActivityPopover(null);
    if (activeVoiceChannelId && (activeVoicePrivate || activeVoiceChannelId !== target.id)) await leaveVoice();
    setWorkspaceMode("servers");
    setServerId(targetServer.id);
    setChannelId(target.id);
    setDirectId("");
    setChannelDrawerOpen(false);
    setPendingVoiceJoin({ serverId: targetServer.id, channelId: target.id, watch: { userId: activity.userId, kind } });
    setNotice(kind === "sync" ? "Abrindo a sessão sincronizada…" : kind === "camera" ? "Abrindo a webcam…" : "Abrindo a transmissão…");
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
    localVoiceRef.current = { level: 0, muted: startsMicMuted, outputMuted: joinOutputMuted, screenSharing: false, syncSession: false };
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
    localVoiceRef.current = { level: 0, muted: startsMicMuted, outputMuted: joinOutputMuted, screenSharing: false, syncSession: false };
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
    localVoiceRef.current = { level: 0, muted: false, outputMuted: false, screenSharing: false, syncSession: false };
    // Saída LOCAL explícita — sem sessionId remove TODAS as sessões próprias
    // conhecidas nesta aba (não há nada a preservar: fomos nós que saímos).
    removeVoiceSession(voiceRosterStoreRef.current, user.id);
    departedPresenceRef.current.set(user.id, Date.now());
    setVoiceMembers((current) => current.filter((member) => member.userId !== user.id));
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
    if (target.id !== serverId) { setMembers([]); setMembersLoading(true); }
    setWorkspaceMode("servers");
    setServerId(target.id);
    setChannelId(nextChannel);
    setDirectId("");
    if (!isWideLayout()) setMembersOpen(false);
    setServerMenuOpen(false);
  }

  /* botão "início" da barra de servidores — mesma regra do antigo atalho Amigos do cabeçalho: não larga a conversa em ligação */
  function openFriendsHome() {
    setServerMenuOpen(false);
    if (directId && directId !== activeVoiceChannelId) setDirectId("");
    setWorkspaceMode("friends");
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

  // Reconciliada POR SESSÃO (ver app/workspace-client/voice-roster.ts) — a UI
  // continua mostrando uma linha por usuário (deriveVisibleMembers escolhe a
  // sessão mais recente como representante), mas uma saída só apaga a sessão
  // que saiu de verdade, nunca o usuário inteiro enquanto outra sessão dele
  // (duas abas, dois dispositivos) continuar ativa.
  function upsertRealtimePresence(rawMember: VoiceMember) {
    departedPresenceRef.current.delete(rawMember.userId);
    const sessions = voiceRosterStoreRef.current.get(rawMember.userId);
    const previousForSession = sessions?.get(sessionKeyFor(rawMember.sessionId))?.member;
    // voiceMemberFromPeer (caminho P2P) não sabe se o par está transmitindo tela ou
    // numa sessão sincronizada — preserva o último valor que veio do backend em vez
    // de apagar pra undefined a cada atualização de nível/mudo vinda da malha.
    const member: VoiceMember = { ...rawMember, screenSharing: rawMember.screenSharing ?? previousForSession?.screenSharing, syncSession: rawMember.syncSession ?? previousForSession?.syncSession, syncSessionConductor: rawMember.syncSessionConductor ?? previousForSession?.syncSessionConductor };
    upsertVoiceSession(voiceRosterStoreRef.current, member, Date.now());
    setVoiceMembers((current) => {
      const previousShown = current.find((item) => item.userId === member.userId);
      const previousTalking = Boolean(previousShown && previousShown.level > 8 && !previousShown.muted);
      const nextVisible = deriveVisibleMembers(voiceRosterStoreRef.current);
      const nextShown = nextVisible.find((item) => item.userId === member.userId);
      const nextTalking = Boolean(nextShown && nextShown.level > 8 && !nextShown.muted);
      // Só troca a referência do array (re-renderiza) se o que a UI mostra
      // para este usuário realmente mudou — evita re-render a cada amostra de
      // nível de uma sessão que nem é a representante no momento.
      if (previousShown && nextShown && previousShown.channelId === nextShown.channelId && previousShown.displayName === nextShown.displayName && previousShown.avatarUrl === nextShown.avatarUrl && previousShown.accentColor === nextShown.accentColor && previousShown.muted === nextShown.muted && previousShown.outputMuted === nextShown.outputMuted && previousShown.screenSharing === nextShown.screenSharing && previousShown.syncSession === nextShown.syncSession && previousShown.syncSessionConductor === nextShown.syncSessionConductor && previousTalking === nextTalking) return current;
      return nextVisible;
    });
  }

  function removeRealtimePresence(userId: string, sessionId?: string) {
    removeVoiceSession(voiceRosterStoreRef.current, userId, sessionId);
    departedPresenceRef.current.set(userId, Date.now());
    setVoiceMembers((current) => {
      // Outra sessão do mesmo usuário continua ativa (duas abas/dispositivos,
      // ou uma vaga em linger sobrepondo a reconexão) — não some da sidebar,
      // só atualiza para refletir a sessão remanescente mais recente.
      if (hasAnyActiveSession(voiceRosterStoreRef.current, userId)) return deriveVisibleMembers(voiceRosterStoreRef.current);
      return current.filter((member) => member.userId !== userId);
    });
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

  // Seleção = ação, igual ao envio de GIF (sendGif em room-client.tsx): clicar
  // já toca, sem passo de confirmação. O feedback visual (opacidade) some sozinho.
  function triggerSoundboardSound(sound: SoundboardSound) {
    setSoundboardJustPlayed(sound.id);
    window.setTimeout(() => setSoundboardJustPlayed((current) => current === sound.id ? "" : current), 400);
    void activeRoomRef.current?.playSoundboardSound(sound.mp3Url);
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

  // Seletor explícito de 3 modos (Desligado/Padrão/Forte) — o botão rápido do
  // dock (toggleQuickNoiseSuppression acima) continua um atalho binário
  // ligar/desligar; este é o controle granular do menu de áudio e das
  // configurações. Troca de modo nunca derruba a chamada: applyVoiceSettings
  // já faz replaceTrack nos senders existentes (ver room-client.tsx).
  async function setNoiseSuppressionMode(mode: NoiseSuppressionProfile) {
    if (!activeVoiceChannelId) return;
    const next: VoiceSettings = { ...voiceSettings, noiseSuppression: mode, noiseGate: mode === "strong" ? "aggressive" : voiceSettings.noiseGate };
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

  const isDark = theme === "dark";
  const channelVoiceCount = channel?.kind === "voice" ? voiceMembers.filter((member) => member.channelId === channel.id).length : 0;
  const channelTopic = !channel || !server ? "" : channel.kind === "voice" ? `Sala de voz · ${channelVoiceCount === 0 ? "ninguém conectado" : `${channelVoiceCount} conectado${channelVoiceCount === 1 ? "" : "s"}`}` : server.description || `Sala de texto de ${server.name}`;
  const navigationButton = <button type="button" className="channel-drawer-toggle -ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-800 md:hidden dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-100" aria-expanded={channelDrawerOpen} aria-controls="channel-list-drawer" aria-label={channelDrawerOpen ? "Fechar lista de salas" : "Abrir lista de salas"} onClick={() => { setMembersOpen(false); setChannelDrawerOpen((current) => !current); }}>{channelDrawerOpen ? <RiCloseFill className="h-5 w-5" /> : <RiMenuFill className="h-5 w-5" />}</button>;
  /* reportar bug, notificações e tema na ponta direita de todo cabeçalho de 49px (canal, conversa privada, Amigos): botões de 32, raio 8, ícone 20, gap 8 */
  const headerActions = <span className="header-actions ml-auto flex shrink-0 items-center gap-2">
    <IconButton size="sm" className={`bug-report-trigger ${bugCelebrating ? "pointer-events-none opacity-0" : ""}`} onClick={(event) => bugReportRef.current?.open(event.currentTarget)} aria-label="Reportar um bug" title="Reportar um bug"><RiBugFill className="h-5 w-5" /></IconButton>
    <IconButton size="sm" className="notification-bell relative" active={notificationsOpen} onClick={(event) => { const header = event.currentTarget.closest("section, header"); setNotificationsTop(header ? Math.round(header.getBoundingClientRect().bottom) + 8 : 57); setServerMenuOpen(false); setNotificationsOpen((current) => !current); }} aria-expanded={notificationsOpen} aria-controls="notification-panel" aria-label={notificationCount ? `${notificationCount} notificações` : "Nenhuma notificação"} title="Notificações"><RiNotificationFill className="h-5 w-5" />{notificationCount > 0 && <span className="absolute -right-0.5 -top-0.5"><Badge tone="danger">{notificationCount > 99 ? "99+" : notificationCount}</Badge></span>}</IconButton>
    <IconButton size="sm" onClick={toggleTheme} aria-label={isDark ? "Usar tema claro" : "Usar tema escuro"} title={isDark ? "Tema claro" : "Tema escuro"}>{isDark ? <RiSunFill className="h-5 w-5" /> : <RiMoonFill className="h-5 w-5" />}</IconButton>
  </span>;
  const channelBanner = workspaceMode === "servers" && server?.bannerUrl ? server.bannerUrl : "";
  const bannerUnderHeader = Boolean(channelBanner) && !channelBannerScrolled;
  const imageCropKind: CropKind | null = imageCrop
    ? imageCrop.target === "avatar" || imageCrop.target === "server-icon"
      ? "avatar"
      : imageCrop.target === "banner" ? "profile-banner" : "server-banner"
    : null;
  return (
    <div className="community-shell flex min-h-0 flex-col bg-white text-stone-900 dark:bg-stone-800 dark:text-stone-100" data-theme={theme} onPointerDownCapture={() => primeUiSounds()}>
      {adminPanel}
      {notificationsOpen && <aside className="notification-panel fixed inset-x-2 top-[57px] z-[700] grid max-h-[70vh] gap-0 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl sm:left-auto sm:w-80 dark:border-stone-700 dark:bg-stone-900" style={{ top: notificationsTop }} id="notification-panel" aria-label="Notificações">
        <header className="flex items-center justify-between border-b border-stone-200 px-4 py-3 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiNotificationFill className="h-4 w-4" /> Notificações</span><button onClick={() => setNotificationsOpen(false)} aria-label="Fechar notificações" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button></header>
        <div className="thin-scroll overflow-y-auto p-2">
          {notificationCount === 0 && <p className="p-3 text-xs text-stone-500 dark:text-stone-400"><b className="block text-stone-700 dark:text-stone-200">Tudo tranquilo.</b>Nenhuma menção ou solicitação pendente.</p>}
          {mentionNotifications.length > 0 && <section><h3 className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-stone-400">Menções</h3>{mentionNotifications.map((notification) => <button key={notification.id} className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-stone-100 dark:hover:bg-white/5 ${notification.readAt ? "opacity-60" : ""}`} onClick={() => void openMentionNotification(notification)}><ProfileAvatar name={notification.senderDisplayName} url={notification.senderAvatarUrl} /><span className="min-w-0 flex-1"><b className="block text-xs">{notification.senderDisplayName} mencionou você</b><small className="block truncate text-[11px] text-stone-500 dark:text-stone-400">{notification.sourceKind === "channel" ? `#${notification.sourceName}` : "Conversa privada"} · {notification.body}</small></span><time className="shrink-0 text-[10px] text-stone-400">{new Date(notification.createdAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</time></button>)}</section>}
          {social.incoming.length > 0 && <section><h3 className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-stone-400">Pedidos de amizade</h3>{social.incoming.map((request) => <article key={request.id} className="flex items-center gap-2.5 rounded-lg px-2 py-2"><ProfileAvatar name={request.displayName} url={request.avatarUrl} /><span className="min-w-0 flex-1"><b className="block text-xs">{request.displayName}</b><small className="block text-[11px] text-stone-500 dark:text-stone-400">@{request.username} quer adicionar você</small></span><IconButton size="sm" className="text-brand-600" onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`}><RiCheckboxCircleFill className="h-3.5 w-3.5" /></IconButton><IconButton size="sm" className="text-red-600" onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`}><RiCloseFill className="h-3.5 w-3.5" /></IconButton></article>)}</section>}
        </div>
      </aside>}
      <div className="relative flex min-h-0 flex-1">
        {channelDrawerOpen && <button type="button" className="fixed inset-0 z-30 bg-stone-950/40 md:hidden" aria-label="Fechar painel lateral" onClick={() => { setChannelDrawerOpen(false); setMembersOpen(false); }} />}
        <div className={`channel-list peer fixed inset-y-0 left-0 z-40 flex max-w-[calc(100vw-3rem)] shadow-2xl transition-transform md:static md:max-w-none md:translate-x-0 md:shadow-none ${channelDrawerOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`} id="channel-list-drawer">
          <ServerRail items={serverInboxItems} activeServerId={workspaceMode === "servers" ? serverId : ""} homeActive={workspaceMode === "friends"} homeBadge={social.incoming.length + (privateCall?.status === "ringing" && privateCall.calleeId === user.id ? 1 : 0)} onHome={openFriendsHome} onSelect={selectServer} onCreate={() => { setServerMenuOpen(false); setDialog("server"); }} bottomInset={sidebarCollapsed && wideLayout ? 0 : userDockInset} footer={sidebarCollapsed ? <span className="flex flex-col items-center gap-1.5" aria-label="Controles de voz">
              <IconButton active={micControlMuted} disabled={outputControlMuted} aria-pressed={micControlMuted} aria-label={micControlMuted ? "Ativar microfone" : "Mutar microfone"} title={micControlMuted ? "Ativar microfone" : "Mutar microfone"} onClick={toggleMicrophoneControl}>{micControlMuted ? <RiMicOffFill className="h-4 w-4" /> : <RiMicFill className="h-4 w-4" />}</IconButton>
              <IconButton active={outputControlMuted} aria-pressed={outputControlMuted} aria-label={outputControlMuted ? "Ativar som" : "Mutar som"} title={outputControlMuted ? "Ativar som" : "Mutar som"} onClick={toggleOutputControl}>{outputControlMuted ? <RiVolumeMuteFill className="h-4 w-4" /> : <RiHeadphoneFill className="h-4 w-4" />}</IconButton>
              {activeVoiceChannelId && <IconButton className="text-red-600 hover:bg-red-100 dark:hover:bg-red-950/40" aria-label={activeVoicePrivate ? "Encerrar ligação privada" : "Desconectar da sala de voz"} title={activeVoicePrivate ? "Encerrar ligação" : "Desconectar"} onClick={() => void (activeVoicePrivate ? endPrivateCall() : leaveVoice())}><RiPhoneFill className="h-4 w-4 rotate-[135deg]" /></IconButton>}
              <IconButton aria-label="Configurações de voz" title="Configurações de voz" onClick={() => void openSettings()}><RiSettings3Fill className="h-4 w-4" /></IconButton>
            </span> : undefined} />
          <nav className={`relative flex min-w-0 flex-col bg-stone-100 dark:bg-stone-900 ${sidebarCollapsed ? "md:hidden" : ""}`} style={{ width: channelListWidth, paddingBottom: userDockInset }} aria-label="Canais">
            {/* 49px (48 + borda), padding 8, também com banner: o gatilho ocupa os 32 internos e o nome cai a 16 da borda, alinhado aos ícones dos canais.
                Com banner, a linha flutua sobre o topo dele (texto claro sobre o gradiente escuro) e só ganha fundo e borda quando a lista rola o banner para baixo dela. */}
            <header className={`h-[49px] p-2 shrink-0 border-b font-medium ${channelBanner ? `absolute inset-x-0 top-0 z-10 transition-colors ${channelBannerScrolled ? "border-stone-200 bg-stone-100 dark:border-stone-950/60 dark:bg-stone-900" : "border-transparent"}` : "relative border-stone-200 dark:border-stone-950/60"}`}>
              {workspaceMode === "servers" && server ? <button type="button" className={`server-menu-trigger flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left transition-colors ${bannerUnderHeader ? "text-white [text-shadow:0_1px_2px_rgba(0,0,0,.55)] hover:bg-white/15" : "text-stone-900 hover:bg-stone-200/70 dark:text-stone-50 dark:hover:bg-white/5"}`} aria-expanded={serverMenuOpen} aria-controls="server-menu-panel" aria-haspopup="menu" onClick={() => { setNotificationsOpen(false); setServerMenuOpen((current) => !current); }}><b className="min-w-0 flex-1 truncate text-base font-semibold leading-5">{server.name}</b>{serverMenuOpen ? <RiCloseFill className="h-5 w-5 shrink-0" /> : <RiArrowDownSLine className="h-5 w-5 shrink-0" />}</button> : <div className="flex h-8 items-center px-2"><b className="truncate text-base font-semibold leading-5">{workspaceMode === "friends" ? "Conversas" : "Nenhum servidor"}</b></div>}
              {serverMenuOpen && server && workspaceMode === "servers" && <div className="server-menu-panel absolute inset-x-2 top-full z-[600] mt-1.5 grid gap-0.5 rounded-xl border border-stone-200 bg-white p-1.5 shadow-2xl dark:border-stone-700 dark:bg-stone-900" id="server-menu-panel" role="menu" aria-label={`Ações de ${server.name}`}>
                <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); void copyInviteLink(); }}><RiUserAddFill className="h-4 w-4 shrink-0" /><span className="flex-1">Convidar pessoas</span></button>
                {server.ownerId === user.id && <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); openServerSettings(); }}><RiSettings3Fill className="h-4 w-4 shrink-0" /><span className="flex-1">Configurações do servidor</span></button>}
                <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); setDialog("text"); }}><RiHashtag className="h-4 w-4 shrink-0" /><span className="flex-1">Criar sala de texto</span></button>
                <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); setDialog("voice"); }}><RiVolumeUpFill className="h-4 w-4 shrink-0" /><span className="flex-1">Criar sala de voz</span></button>
                {server.ownerId === user.id && <><span className="my-1 h-px bg-stone-200 dark:bg-stone-800" aria-hidden="true" /><button type="button" role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-600 hover:text-white dark:text-red-400 dark:hover:bg-red-600 dark:hover:text-white" onClick={() => { setServerMenuOpen(false); setError(""); setDeleteTarget({ kind: "server", id: server.id, name: server.name }); }}><RiDeleteBinFill className="h-4 w-4 shrink-0" /><span className="flex-1">Remover servidor</span></button></>}
              </div>}
            </header>
            <ul className="thin-scroll min-h-0 flex-1 overflow-y-auto pb-3" aria-label={workspaceMode === "friends" ? "Conversas" : server ? `Salas de ${server.name}` : "Salas"} onScroll={(event) => setChannelBannerScrolled(event.currentTarget.scrollTop > CHANNEL_BANNER_SCROLL_OFFSET)}>
              {workspaceMode === "servers" ? <>{servers.length === 0 ? <li className="grid justify-items-center gap-2.5 p-6 text-center"><p className="text-xs text-stone-500 dark:text-stone-400">Você ainda não tem um servidor.</p><Button variant="primary" onClick={() => setDialog("server")}>Criar o primeiro</Button></li> : <>
                {channelBanner && <li aria-hidden="true" className="channel-banner h-[136px] bg-stone-300 bg-cover bg-center dark:bg-stone-950" style={{ backgroundImage: `linear-gradient(180deg,rgba(24,25,22,.72),rgba(24,25,22,.3) 36%,rgba(24,25,22,0) 72%),url(${profileMediaUrl(channelBanner)})` }} />}
                <ChannelCategory label="Salas de texto" collapsed={collapsedCategories.includes("text")} onToggle={() => toggleCategory("text")} createLabel="Criar sala de texto" onCreate={() => setDialog("text")}>
                  {grouped.text.filter((item) => !collapsedCategories.includes("text") || item.id === channel?.id).map((item) => <li className="py-px" key={item.id}><div className={channelRowClass(item.id === channel?.id)}><button type="button" className={CHANNEL_LINK_CLASS} aria-current={item.id === channel?.id ? "page" : undefined} onClick={() => selectText(item)}><RiHashtag className="h-5 w-5 shrink-0 opacity-70" /><span className="truncate">{item.name}</span></button>{(canManageServer || item.createdBy === user.id) && <button type="button" className={CHANNEL_DELETE_ACTION_CLASS} onClick={() => requestChannelDeletion(item)} aria-label={`Remover sala de texto ${item.name}`} data-tooltip="Remover sala"><RiDeleteBinFill className="h-4 w-4" /></button>}</div></li>)}
                </ChannelCategory>
                <ChannelCategory label="Salas de voz" collapsed={collapsedCategories.includes("voice")} onToggle={() => toggleCategory("voice")} createLabel="Criar sala de voz" onCreate={() => setDialog("voice")}>
                  {grouped.voice.filter((item) => !collapsedCategories.includes("voice") || item.id === channel?.id || item.id === activeVoiceChannelId).map((item) => <li className="py-px" key={item.id}>
                    <div className={channelRowClass(item.id === channel?.id)}>
                      <button type="button" className={CHANNEL_LINK_CLASS} aria-current={item.id === channel?.id ? "page" : undefined} onClick={() => void enterVoice(item)}><RiVolumeUpFill className="h-5 w-5 shrink-0 opacity-70" /><span className="truncate">{item.name}</span></button>
                      <button type="button" className={CHANNEL_ACTION_CLASS} onClick={() => selectVoiceChat(item)} aria-label={`Abrir chat da sala ${item.name}`} data-tooltip="Abrir chat da sala"><RiChat3Fill className="h-4 w-4" /></button>
                      <button type="button" className={CHANNEL_ACTION_CLASS} onClick={() => void copyInviteLink(item.id)} aria-label={`Copiar convite da sala de voz ${item.name}`} data-tooltip="Convidar para esta sala de voz"><RiUserAddFill className="h-4 w-4" /></button>
                      {(canManageServer || item.createdBy === user.id) && <button type="button" className={CHANNEL_DELETE_ACTION_CLASS} onClick={() => requestChannelDeletion(item)} aria-label={`Remover sala de voz ${item.name}`} data-tooltip="Remover sala"><RiDeleteBinFill className="h-4 w-4" /></button>}
                    </div>
                  {/* conectados: linhas de 32 começando a 36 da borda da coluna (px-2 da lista + ml-7) */}
                  <div className="ml-7 grid py-px">{voiceMembers
                    .filter((member) => member.channelId === item.id && (member.userId !== user.id || item.id === activeVoiceChannelId))
                    .map((member) => {
                      const isLocal = member.userId === user.id;
                      const level = isLocal ? localVoiceRef.current.level : member.level;
                      const memberMuted = isLocal ? localVoiceRef.current.muted : member.muted;
                      const memberOutputMuted = isLocal ? localVoiceRef.current.outputMuted : member.outputMuted;
                      const memberScreenSharing = isLocal ? mediaState.screen : Boolean(member.screenSharing);
                      // O badge "Ao vivo" da sidebar é por PESSOA: syncSession sozinho só
                      // diz que este membro está CIENTE da sessão compartilhada (é o que
                      // alimenta o botão "Ao vivo" de descoberta) — só o condutor de fato
                      // apresenta algo, então o badge exige o bit de condutor também.
                      const memberSyncSession = isLocal ? mediaState.movie && mediaState.movieConductor : Boolean(member.syncSession) && Boolean(member.syncSessionConductor);
                      const avatar = isLocal ? profileUser.avatarUrl : member.avatarUrl;
                      const accent = isLocal ? profileUser.accentColor : member.accentColor;
                      const liveMember = { ...member, screenSharing: memberScreenSharing, syncSession: memberSyncSession };
                      const showLiveTrigger = memberScreenSharing || memberSyncSession;
                      return <div className="flex h-8 items-center gap-2 rounded-lg px-2 text-sm" key={member.userId} onContextMenu={(event) => {
                        if (isLocal) return;
                        event.preventDefault();
                        const width = 176;
                        const height = 64;
                        setMemberVolumeMenu({ userId: member.userId, displayName: member.displayName, left: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)), top: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)) });
                      }}>
                        <button className={`profile-open-button inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full p-0 leading-none transition-shadow ${level > 8 && !memberMuted ? "ring-2 ring-brand-400 ring-offset-2 ring-offset-stone-100 dark:ring-offset-stone-900" : ""}`} onClick={() => void openProfile(member.userId)} aria-label={`Ver perfil de ${member.displayName}`}><ProfileAvatar name={member.displayName} url={avatar} accent={accent} size="xs" /></button>
                        <span className="min-w-0 flex-1 truncate text-stone-600 dark:text-stone-300">{member.displayName}</span>
                        {showLiveTrigger && <button
                          type="button"
                          className="live-activity-trigger flex items-center gap-1 rounded-md bg-red-600 px-1.5 py-1 text-[10px] font-bold uppercase leading-none tracking-wide text-white shadow-sm hover:bg-red-700"
                          data-tooltip={memberScreenSharing && memberSyncSession ? "Tela e sessão ao vivo" : memberScreenSharing ? "Transmitindo tela" : "Em sessão sincronizada"}
                          aria-label={`Ver o que ${member.displayName} está transmitindo`}
                          aria-expanded={activityPopover?.userId === member.userId && activityPopover.channelId === item.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            const box = event.currentTarget.getBoundingClientRect();
                            openLiveActivity(liveMember, item, { left: box.left, right: box.right, top: box.top, bottom: box.bottom });
                          }}
                        ><i className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/90 ring-1 ring-white/35" />Ao vivo</button>}
                        {memberOutputMuted && <span className="text-red-500" data-tooltip="Áudio totalmente mutado" aria-label="Áudio totalmente mutado"><RiHeadphoneFill className="h-4 w-4" /></span>}
                        {memberMuted && <RiMicOffFill className="h-4 w-4 text-stone-400" />}
                      </div>;
                    })}</div>
                  </li>)}
                </ChannelCategory>
              </>}</> : <>
                <li className="grid gap-0.5 px-2 pt-3"><div className={channelRowClass(!directId)}><button type="button" className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm font-medium" aria-current={!directId ? "page" : undefined} onClick={() => { if (directId && directId !== activeVoiceChannelId) setDirectId(""); setChannelDrawerOpen(false); }}><RiGroupFill className="h-4 w-4 shrink-0 opacity-70" /> Amigos{social.incoming.length > 0 && <Badge tone="danger" className="ml-auto">{social.incoming.length}</Badge>}</button></div></li>
                <ChannelCategory label="Chats privados" collapsed={collapsedCategories.includes("direct")} onToggle={() => toggleCategory("direct")} createLabel="Adicionar amigo" onCreate={() => setPeopleOpen(true)}>
                  {social.incoming.length > 0 && <li><button type="button" className="mb-1 flex w-full items-center gap-2 rounded-md bg-brand-50 px-2.5 py-2 text-xs font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-200" onClick={() => setNotificationsOpen(true)}><RiNotificationFill className="h-3.5 w-3.5" /> {social.incoming.length} solicitação(ões) pendente(s)</button></li>}
                  {directConversations.length === 0 && <li><small className="block px-2 text-xs italic text-stone-400">Abra uma conversa pela tela Amigos para ela aparecer aqui.</small></li>}
                  {directConversations.filter((item) => !collapsedCategories.includes("direct") || item.id === directId).map((item) => { const isCurrentCall = privateCall?.conversationId === item.id; return <li className="py-px" key={item.id}><div className={channelRowClass(item.id === directId)}><button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left text-sm font-medium" aria-current={item.id === directId ? "page" : undefined} onClick={() => { setDirectId(item.id); setChannelId(""); setChannelDrawerOpen(false); }}><ProfileAvatar size="sm" name={item.otherDisplayName} url={item.otherAvatarUrl} accent={item.accentColor} /><span className="min-w-0 flex-1 truncate">{item.otherDisplayName}</span><small className={`text-[11px] font-normal ${isCurrentCall ? "text-brand-600 dark:text-brand-300" : "text-stone-400"}`}>{isCurrentCall ? (privateCall?.status === "ringing" ? "chamando" : "em ligação") : "chat"}</small></button></div></li>; })}
                </ChannelCategory>
              </>}
            </ul>
          {!sidebarCollapsed && <div className="absolute inset-y-0 right-0 hidden w-1.5 cursor-col-resize hover:bg-brand-200 md:block dark:hover:bg-brand-800" role="slider" data-channel-resizer aria-orientation="vertical" aria-label="Redimensionar lista de canais" aria-valuenow={channelListWidth} aria-valuemin={CHANNEL_LIST_MIN_WIDTH} aria-valuemax={CHANNEL_LIST_MAX_WIDTH} tabIndex={0} onPointerDown={startChannelListResize} onKeyDown={(event) => { if (event.key === "ArrowLeft") { const next = Math.max(CHANNEL_LIST_MIN_WIDTH, channelListWidthRef.current - 16); channelListWidthRef.current = next; setChannelListWidth(next); localStorage.setItem(CHANNEL_LIST_WIDTH_KEY, String(next)); } else if (event.key === "ArrowRight") { const next = Math.min(CHANNEL_LIST_MAX_WIDTH, channelListWidthRef.current + 16); channelListWidthRef.current = next; setChannelListWidth(next); localStorage.setItem(CHANNEL_LIST_WIDTH_KEY, String(next)); } }} />}
          </nav>
          {/* painel do usuário: camada flutuante sobre barra + coluna (largura 72 + canais - 16, a 8/8 do canto), não rodapé da coluna */}
          <section ref={userDockRef} className={`user-dock absolute bottom-2 left-2 z-20 max-w-[calc(100%-16px)] rounded-lg border border-stone-300/80 bg-white shadow-xl shadow-stone-900/15 dark:border-white/10 dark:bg-stone-800 dark:shadow-black/50 ${sidebarCollapsed ? "md:hidden" : ""}`} style={{ width: RAIL_WIDTH + channelListWidth - 16 }} aria-label="Painel do usuário">
            {ownProfileOpen && <aside className="own-profile-popover absolute bottom-full left-2 z-[600] mb-2 w-72 overflow-hidden rounded-xl max-w-[calc(100vw-5.5rem)] border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900">
              <div className="h-14 bg-cover bg-center" style={{ backgroundColor: profileUser.accentColor ?? "#68806e", backgroundImage: profileUser.bannerUrl ? `linear-gradient(90deg,rgba(22,23,20,.18),rgba(22,23,20,.05)),url(${profileMediaUrl(profileUser.bannerUrl)})` : undefined }} />
              <div className="-mt-6 grid gap-2.5 p-3.5">
                <div className="flex items-center gap-2.5"><PresenceRing status={profileUser.presenceStatus}><ProfileAvatar name={profileUser.displayName} url={profileUser.avatarUrl} accent={profileUser.accentColor} size="lg" className="ring-4 ring-white dark:ring-stone-900" /></PresenceRing><span className="min-w-0"><b className="block truncate text-sm">{profileUser.displayName}</b><small className="block text-xs text-stone-500 dark:text-stone-400">@{profileUser.username}</small></span></div>
                {profileUser.bio && <p className="text-xs text-stone-600 dark:text-stone-300">{profileUser.bio}</p>}
                {activeVoiceChannelId && <section className="grid gap-1.5 rounded-lg bg-stone-100 p-2.5 text-xs dark:bg-white/5"><header className="flex items-center justify-between font-semibold text-stone-500 dark:text-stone-400"><b>Em voz</b></header><div className="flex items-center gap-2"><RiVolumeUpFill className="h-3.5 w-3.5 text-brand-600" /><span><b className="block text-stone-800 dark:text-stone-100">{activeVoicePrivate ? "Chamada privada" : activeVoiceLabel}</b><small className="text-stone-500 dark:text-stone-400">{activeVoicePrivate ? `com ${activeVoiceLabel}` : `em ${server?.name ?? "servidor"}`}</small></span></div><Button size="sm" variant="secondary" onClick={focusActiveVoice}>Abrir chamada de voz</Button></section>}
                <section className="grid gap-0.5">
                  <button type="button" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5" onClick={() => { setOwnProfileOpen(false); setPresenceMenuOpen(false); void openSettings(); }}><RiPencilFill className="h-3.5 w-3.5" /><span>Editar perfil</span></button>
                  <button type="button" className="presence-menu-trigger flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5" aria-expanded={presenceMenuOpen} onClick={() => setPresenceMenuOpen((current) => !current)}><i className={`h-2.5 w-2.5 rounded-full ${PRESENCE_DOT_CLASS[profileUser.presenceStatus]}`} /><span className="flex-1">{PRESENCE_LABELS[profileUser.presenceStatus]}</span><RiArrowRightSFill className="h-3.5 w-3.5" /></button>
                </section>
                <section className="grid gap-0.5 border-t border-stone-200 pt-2 dark:border-stone-800"><button type="button" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-white/5" onClick={() => void copyOwnUserId()}><RiFileCopyFill className="h-3.5 w-3.5" /><span>{profileIdCopied ? "ID copiado" : "Copiar ID do usuário"}</span></button><button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30" onClick={onLogout}><RiLogoutBoxRFill className="h-3.5 w-3.5" /><span>Sair</span></button></section>
              </div>
              {presenceMenuOpen && <aside className="absolute bottom-2 left-full ml-2 grid w-60 gap-0.5 overflow-hidden rounded-xl border border-stone-200 bg-white p-1.5 shadow-2xl dark:border-stone-700 dark:bg-stone-900" aria-label="Escolher status">{([
                ["online", "Disponível", "Você aparece disponível"],
                ["away", "Ausente", "Você aparece ausente"],
                ["busy", "Ocupado", "Você está ocupado"],
                ["do_not_disturb", "Não incomodar", "Mostra que você não quer ser interrompido"],
                ["invisible", "Invisível", "Você aparece offline"],
              ] as [PresenceStatus, string, string][]).map(([status, label, description]) => <button type="button" className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs ${profileUser.presenceStatus === status ? "bg-brand-50 dark:bg-brand-900/30" : "hover:bg-stone-100 dark:hover:bg-white/5"}`} key={status} onClick={() => void updatePresenceStatus(status)}><i className={`h-2.5 w-2.5 rounded-full ${PRESENCE_DOT_CLASS[status]}`} /><span className="flex-1"><b className="block text-stone-800 dark:text-stone-100">{label}</b><small className="text-stone-500 dark:text-stone-400">{description}</small></span>{profileUser.presenceStatus === status && <RiCheckboxCircleFill className="h-3.5 w-3.5 text-brand-600" />}</button>)}</aside>}
            </aside>}
            {/* com voz: 1 + 101 (seção de voz, 100 + divisor de 1) + 56 + 1 = 159; sem voz: 1 + 56 + 1 = 58 */}
            {activeVoiceChannelId && <div className="voice-dock-status flex h-[101px] flex-col gap-3 border-b border-stone-200 p-3 dark:border-white/10">
              <div className="flex h-8 items-center">
              <IconButton size="sm" className={`!w-10 ${DOCK_ICON_CLASS} !text-brand-600 dark:!text-brand-300`} aria-expanded={connectionStatsOpen} aria-label="Ver estatísticas da conexão" title="Estatísticas da conexão" onClick={() => { setQuickAudioMenu(""); setConnectionStatsOpen((current) => { const next = !current; if (next) { setConnectionStats(null); setConnectionStatsLoading(true); } return next; }); }}><RiSignalTowerFill className="h-5 w-5" /></IconButton>
              <span className="min-w-0 flex-1 pr-1"><b className="block truncate text-base font-medium leading-5 text-brand-700 dark:text-brand-300">Voz conectada</b><small className="block truncate text-xs leading-4 text-stone-500 dark:text-stone-400">{activeVoicePrivate ? activeVoiceLabel : `${activeVoiceServerName} / ${activeVoiceLabel}`}</small></span>
              <span className="flex shrink-0 items-center gap-1">
                <IconButton size="sm" className={`${DOCK_ICON_CLASS} ${voiceSettings.noiseSuppression !== "light" ? "!text-brand-600 dark:!text-brand-300" : ""}`} aria-pressed={voiceSettings.noiseSuppression !== "light"} aria-label={voiceSettings.noiseSuppression !== "light" ? "Desligar supressão de ruído" : "Ligar supressão de ruído"} title={voiceSettings.noiseSuppression !== "light" ? "Desligar supressão de ruído" : "Ligar supressão de ruído"} onClick={() => void toggleQuickNoiseSuppression()}><RiVoiceprintFill className="h-5 w-5" /></IconButton>
                <IconButton size="sm" className={`${DOCK_ICON_CLASS} ${DOCK_DANGER_ICON_CLASS} hover:bg-red-100 dark:hover:bg-red-950/40`} aria-label={activeVoicePrivate ? "Encerrar ligação privada" : "Desconectar da sala de voz"} title={activeVoicePrivate ? "Encerrar ligação" : "Desconectar"} onClick={() => void (activeVoicePrivate ? endPrivateCall() : leaveVoice())}><RiPhoneFill className="h-5 w-5 rotate-[135deg]" /></IconButton>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2" aria-label="Ações da chamada">
              <IconButton className={mediaDockActionClass(mediaState.camera)} disabled={!mediaControlsAvailable} aria-pressed={mediaState.camera} aria-label={mediaState.camera ? "Desligar webcam" : "Ligar webcam"} title={mediaControlsAvailable ? (mediaState.camera ? "Desligar webcam" : "Ligar webcam") : "Entre em uma sala de voz para usar a webcam"} onClick={() => activeRoomRef.current?.toggleCamera()}>{mediaState.camera ? <RiVideoOnFill className="h-5 w-5" /> : <RiVideoOffFill className="h-5 w-5" />}</IconButton>
              <IconButton className={mediaDockActionClass(mediaState.screen)} disabled={!mediaControlsAvailable} aria-pressed={mediaState.screen} aria-label={mediaState.screen ? "Parar transmissão de tela" : "Transmitir tela"} title={mediaControlsAvailable ? (mediaState.screen ? "Parar transmissão de tela" : "Transmitir tela") : "Entre em uma sala de voz para transmitir"} onClick={() => activeRoomRef.current?.toggleScreenShare()}><RiCastFill className="h-5 w-5" /></IconButton>
              <IconButton className={mediaDockActionClass(mediaState.movie)} disabled={!syncControlsAvailable} aria-pressed={mediaState.movie} aria-label={mediaState.movie ? "Encerrar sessão de filme" : "Abrir sessão de filme"} title={syncControlsAvailable ? (mediaState.movie ? "Encerrar sessão sincronizada" : "Sessão sincronizada") : "Entre na sala exibida para abrir um filme"} onClick={() => activeRoomRef.current?.toggleSyncSession()}><RiMovieFill className="h-5 w-5" /></IconButton>
              <IconButton className={`soundboard-trigger ${mediaDockActionClass(soundboardOpen)}`} aria-expanded={soundboardOpen} aria-label="Sons do soundboard" title="Sons do soundboard" onClick={() => { setQuickAudioMenu(""); setConnectionStatsOpen(false); setSoundboardOpen((current) => !current); }}><RiSoundModuleFill className="h-5 w-5" /></IconButton>
            </div>
            </div>}
              {/* linha do usuário: 56, padding 12, avatar 32 a 12 e texto a 52 */}
              <div className="flex h-14 items-center gap-1 px-3">
                <button type="button" className="own-profile-trigger -ml-1 flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 pl-1 pr-2 text-left hover:bg-stone-100 dark:hover:bg-white/5" onClick={() => { if (ownProfileOpen) setPresenceMenuOpen(false); setOwnProfileOpen(!ownProfileOpen); }} aria-expanded={ownProfileOpen} aria-label={`Seu perfil: ${profileUser.displayName}, ${PRESENCE_LABELS[profileUser.presenceStatus]}`}><PresenceRing status={profileUser.presenceStatus} dotClassName="dark:!ring-stone-800"><ProfileAvatar name={profileUser.displayName} url={profileUser.avatarUrl} accent={profileUser.accentColor} size="sm" /></PresenceRing><span className="min-w-0 flex-1"><b className="block truncate text-base font-medium leading-[18px]">{profileUser.displayName}</b><small className="block truncate text-xs leading-[13px] text-stone-500 dark:text-stone-400">{activeVoiceChannelId ? `Em voz · ${Math.floor(voiceElapsedSeconds / 60)}:${String(voiceElapsedSeconds % 60).padStart(2, "0")}` : PRESENCE_LABELS[profileUser.presenceStatus]}</small></span></button>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="flex gap-px">
                  <IconButton size="sm" className={`${DOCK_SPLIT_MAIN_CLASS} ${micControlMuted ? DOCK_DANGER_ICON_CLASS : ""}`} disabled={outputControlMuted} aria-pressed={micControlMuted} aria-label={micControlMuted ? "Ativar microfone" : "Mutar microfone"} title={outputControlMuted ? "Ative o áudio antes de ativar o microfone" : (activeVoiceChannelId ? (micControlMuted ? "Ativar microfone" : "Mutar microfone") : (micControlMuted ? "Entrar com microfone mudo" : "Entrar com microfone ligado"))} onClick={toggleMicrophoneControl}>{micControlMuted ? <RiMicOffFill className="h-5 w-5" /> : <RiMicFill className="h-5 w-5" />}</IconButton>
                  <IconButton size="sm" className={DOCK_SPLIT_CARET_CLASS} aria-expanded={quickAudioMenu === "mic"} aria-label="Mais opções de microfone" title="Mais opções de microfone" onClick={() => setQuickAudioMenu((current) => current === "mic" ? "" : "mic")}><RiArrowDownSFill className="h-4 w-4" /></IconButton>
                  </span>
                  <span className="flex gap-px">
                  <IconButton size="sm" className={`${DOCK_SPLIT_MAIN_CLASS} ${outputControlMuted ? DOCK_DANGER_ICON_CLASS : ""}`} aria-pressed={outputControlMuted} aria-label={outputControlMuted ? "Ativar som" : "Mutar som"} title={activeVoiceChannelId ? (outputControlMuted ? "Ativar som" : "Mutar som e microfone") : (outputControlMuted ? "Entrar com som mudo" : "Entrar com som e microfone mudos")} onClick={toggleOutputControl}>{outputControlMuted ? <RiVolumeMuteFill className="h-5 w-5" /> : <RiHeadphoneFill className="h-5 w-5" />}</IconButton>
                  <IconButton size="sm" className={DOCK_SPLIT_CARET_CLASS} aria-expanded={quickAudioMenu === "output"} aria-label="Mais opções de áudio" title="Mais opções de áudio" onClick={() => setQuickAudioMenu((current) => current === "output" ? "" : "output")}><RiArrowDownSFill className="h-4 w-4" /></IconButton>
                  </span>
                  <IconButton size="sm" className={DOCK_ICON_CLASS} aria-label="Configurações de voz" title="Configurações de voz" onClick={() => void openSettings()}><RiSettings3Fill className="h-5 w-5" /></IconButton>
                </div>
              </div>
            {connectionStatsOpen && <div className="connection-stats-popover absolute bottom-full left-2 z-[600] mb-2 w-72 max-w-[calc(100vw-5.5rem)] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label="Estatísticas da conexão">
              <header className="flex items-center justify-between border-b border-stone-200 px-3.5 py-2.5 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiSignalTowerFill className="h-4 w-4" /><b>Conexão de voz</b></span><button type="button" onClick={() => setConnectionStatsOpen(false)} aria-label="Fechar estatísticas" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button></header>
              {connectionStatsLoading && !connectionStats ? <p className="p-3.5 text-xs text-stone-500">Medindo conexão…</p> : <div className="grid grid-cols-2 gap-2.5 p-3.5 text-xs">
                <span><small className="block text-stone-400">Estado</small><b className={connectionStats?.status === "connected" ? "text-brand-600" : connectionStats?.status === "failed" ? "text-red-600" : "text-amber-600"}>{connectionStats?.status === "connected" ? "Conectada" : connectionStats?.status === "degraded" ? "Instável" : connectionStats?.status === "recovering" ? "Reconectando" : connectionStats?.status === "failed" ? "Falhou" : connectionStats?.status === "connecting" ? "Conectando" : connectionStats?.status === "offline" ? "Offline" : "Aguardando"}</b></span>
                <span><small className="block text-stone-400">Participantes</small><b>{connectionStats?.peers ?? 0}</b></span>
                <span><small className="block text-stone-400">Latência</small><b>{connectionStats?.latencyMs == null ? "—" : `${connectionStats.latencyMs} ms`}</b></span>
                <span><small className="block text-stone-400">Perda</small><b>{connectionStats?.packetLossPercent == null ? "—" : `${connectionStats.packetLossPercent}%`}</b></span>
                <span><small className="block text-stone-400">Jitter</small><b>{connectionStats?.jitterMs == null ? "—" : `${connectionStats.jitterMs} ms`}</b></span>
                <span><small className="block text-stone-400">Rota</small><b>{connectionStats?.route === "relay" ? "TURN" : connectionStats?.route === "direct" ? "P2P direta" : connectionStats?.route === "mixed" ? "P2P + TURN" : "—"}{connectionStats?.protocol ? ` · ${connectionStats.protocol}` : ""}</b></span>
                <span className="col-span-2"><small className="block text-stone-400">Supressão de ruído</small><b>{connectionStats?.suppression ?? "—"}</b></span>
              </div>}
              {Boolean(connectionStats?.perPeer.some((peer) => peer.status !== "connected")) && <div className="border-t border-stone-200 px-3.5 py-2.5 text-xs dark:border-stone-800">
                <small className="mb-1.5 block text-stone-400">Participantes com problema</small>
                <ul className="space-y-1">
                  {connectionStats!.perPeer.filter((peer) => peer.status !== "connected").map((peer) => <li key={peer.userId} className="flex items-center justify-between gap-2"><span className="truncate">{peer.displayName}</span><b className={peer.status === "failed" ? "text-red-600" : "text-amber-600"}>{peer.status === "failed" ? "Falhou" : peer.status === "recovering" ? "Reconectando" : "Conectando"}</b></li>)}
                </ul>
              </div>}
              {connectionStats?.status === "failed" && <div className="border-t border-stone-200 p-3.5 dark:border-stone-800">
                <Button size="sm" className="w-full" onClick={() => activeRoomRef.current?.retryVoiceConnection()}>Tentar novamente</Button>
              </div>}
              <p className="border-t border-stone-200 px-3.5 py-2 text-[10px] text-stone-400 dark:border-stone-800">Atualiza automaticamente a cada 2 segundos.</p>
            </div>}
            {quickAudioMenu === "mic" && <div className="voice-quick-menu absolute bottom-full left-2 z-[600] mb-2 w-72 max-w-[calc(100vw-5.5rem)] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label="Opções de microfone">
              <header className="flex items-center justify-between border-b border-stone-200 px-3.5 py-2.5 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiMicFill className="h-4 w-4" /><b>Microfone</b></span><button type="button" onClick={() => setQuickAudioMenu("")} aria-label="Fechar opções de microfone" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button></header>
              <div className="grid gap-2.5 p-3.5">
                <label className="grid gap-1 text-xs"><span className="flex items-center justify-between text-stone-500"><small>Dispositivo de entrada</small></span><Select value={selectedMicrophone} onChange={(event) => { if (activeVoiceChannelId) void changeMicrophone(event.target.value); else setSelectedMicrophone(event.target.value); }} aria-label="Dispositivo de entrada">{microphones.length ? microphones.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>) : <option value="">Padrão do sistema</option>}</Select></label>
                <section className="grid gap-2.5 rounded-lg bg-stone-100 p-2.5 dark:bg-white/5">
                  <div className="grid gap-1.5">
                    <span className="text-xs"><b className="block">Supressão de ruído</b><small className="text-stone-500 dark:text-stone-400">{NOISE_SUPPRESSION_DESCRIPTIONS[voiceSettings.noiseSuppression]}</small></span>
                    <div className="flex gap-1" role="radiogroup" aria-label="Nível de supressão de ruído">
                      {NOISE_SUPPRESSION_ORDER.map((mode) => <button type="button" role="radio" aria-checked={voiceSettings.noiseSuppression === mode} disabled={!activeVoiceChannelId} key={mode} data-mode={mode} className={`flex-1 rounded-full px-2 py-1 text-[11px] font-medium disabled:opacity-50 ${voiceSettings.noiseSuppression === mode ? "bg-brand-500 text-white" : "bg-stone-200 text-stone-600 hover:bg-stone-300 dark:bg-white/10 dark:text-stone-300 dark:hover:bg-white/20"}`} onClick={(event) => void setNoiseSuppressionMode(event.currentTarget.dataset.mode as NoiseSuppressionProfile)}>{NOISE_SUPPRESSION_LABELS[mode]}</button>)}
                    </div>
                  </div>
                  <div className="grid gap-1.5 border-t border-stone-200 pt-2.5 dark:border-stone-800">
                    <b className="text-xs">Teste do microfone</b>
                    <div className="flex items-center gap-2"><Button size="sm" disabled={!activeVoiceChannelId} onClick={() => setMicTestActive((current) => !current)}>{micTestActive ? "Parar" : "Testar"}</Button><span className="flex flex-1 items-center gap-0.5" aria-label={micTestActive ? `Nível do microfone ${localVoiceLevel}%` : "Teste inativo"}>{Array.from({ length: 18 }, (_, index) => <i className={`h-3 w-1 rounded-full ${micTestActive && localVoiceLevel >= (index + 1) * 5 ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-700"}`} key={index} />)}</span></div>
                    {micTestActive && <label className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400"><input type="checkbox" className="accent-brand-500" checked={micListenEnabled} onChange={(event) => setMicListenEnabled(event.target.checked)} aria-label="Ouvir minha voz processada" /> Ouvir minha voz processada</label>}
                    {micTestActive && micListenEnabled && <p className="text-[10px] font-medium text-amber-600 dark:text-amber-400">Use fones de ouvido: ouvir pela caixa de som pode causar eco.</p>}
                    <audio ref={micMonitorAudioRef} className="visually-hidden" muted={!micListenEnabled} aria-hidden="true"><track kind="captions" label="Sem legendas disponíveis" /></audio>
                  </div>
                  <footer className="flex items-center justify-between border-t border-stone-200 pt-2.5 text-[10px] text-stone-400 dark:border-stone-800"><span>Processado localmente pelo Concord</span><button type="button" className="font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}>Ajustes avançados</button></footer>
                </section>
                <div className="grid gap-1"><span className="flex items-center justify-between text-xs text-stone-500"><small>Ganho de entrada</small><b>{Math.round(micGain * 100)}%</b></span><input className="range-slider w-full text-brand-500" type="range" min={0} max={200} value={Math.round(micGain * 100)} onChange={(event) => changeMicGain(Number(event.target.value) / 100)} aria-label="Volume de entrada" /></div>
                <button type="button" className="flex items-center gap-2 border-t border-stone-200 pt-2.5 text-left text-xs font-medium text-stone-600 dark:border-stone-800 dark:text-stone-300" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}><RiSettings3Fill className="h-3.5 w-3.5" /><span>Configurações de voz</span></button>
              </div>
            </div>}
            {quickAudioMenu === "output" && <div className="voice-quick-menu absolute bottom-full left-2 z-[600] mb-2 w-72 max-w-[calc(100vw-5.5rem)] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label="Opções de áudio">
              <header className="flex items-center justify-between border-b border-stone-200 px-3.5 py-2.5 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiHeadphoneFill className="h-4 w-4" /><b>Áudio da chamada</b></span><button type="button" onClick={() => setQuickAudioMenu("")} aria-label="Fechar opções de áudio" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button></header>
              <div className="grid gap-3 p-3.5">
                <div className="grid gap-1"><span className="flex items-center justify-between text-xs text-stone-500"><small>Volume das vozes</small><b>{Math.round(masterVolume * 100)}%</b></span><input className="range-slider w-full text-brand-500" type="range" min={0} max={100} value={Math.round(masterVolume * 100)} onChange={(event) => changeMasterVolume(Number(event.target.value) / 100)} aria-label="Volume geral da chamada" /><p className="text-[10px] text-stone-400">Não altera filmes nem transmissões.</p></div>
                <button type="button" className="flex items-center gap-2 border-t border-stone-200 pt-2.5 text-left text-xs font-medium text-stone-600 dark:border-stone-800 dark:text-stone-300" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}><RiSettings3Fill className="h-3.5 w-3.5" /><span>Configurações de voz</span></button>
              </div>
            </div>}
            {soundboardOpen && <div className="soundboard-popover absolute bottom-full left-2 z-[600] mb-2 flex h-96 w-80 max-w-[calc(100vw-5.5rem)] flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label="Sons do soundboard">
              <header className="flex items-center justify-between border-b border-stone-200 px-3.5 py-2.5 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiSoundModuleFill className="h-4 w-4" /><b>Sons</b></span><button type="button" onClick={() => setSoundboardOpen(false)} aria-label="Fechar sons" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button></header>
              <label className="relative m-2.5 shrink-0 block"><RiSearchFill className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><span className="visually-hidden">Buscar som</span><TextInput className="pl-8" value={soundboardQuery} onChange={(event) => setSoundboardQuery(event.target.value)} placeholder="Buscar som…" /></label>
              {soundboardQuery.trim().length < 2 && <nav className="flex shrink-0 gap-1.5 px-2.5 pb-1.5" aria-label="Modo de exibição de sons">
                <button type="button" className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${soundboardTab === "trending" ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 dark:bg-white/5 dark:text-stone-300"}`} onClick={() => setSoundboardTab("trending")}>Em alta</button>
                <button type="button" className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${soundboardTab === "search" ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 dark:bg-white/5 dark:text-stone-300"}`} onClick={() => setSoundboardTab("search")}>Buscar</button>
              </nav>}
              <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2.5">
                {soundboardQuery.trim().length < 2 && soundboardTab === "trending" && <div className="grid grid-cols-2 gap-1.5">{soundboardTrending.map((sound) => <button type="button" key={sound.id} disabled={!activeVoiceChannelId} data-tooltip={sound.title} className={`truncate rounded-lg bg-stone-100 px-2.5 py-2 text-left text-xs font-medium transition-opacity hover:bg-stone-200 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/5 dark:hover:bg-white/10 ${soundboardJustPlayed === sound.id ? "opacity-40" : ""}`} onClick={() => triggerSoundboardSound(sound)}>{sound.title}</button>)}</div>}
                {soundboardQuery.trim().length < 2 && soundboardTab === "trending" && soundboardTrending.length === 0 && <p className="p-4 text-center text-xs text-stone-400">{soundboardLoading ? "Carregando sons em alta…" : "Nenhum som em alta encontrado."}</p>}
                {soundboardQuery.trim().length < 2 && soundboardTab === "search" && <p className="p-4 text-center text-xs text-stone-400">Digite ao menos 2 letras para buscar.</p>}
                {soundboardQuery.trim().length >= 2 && soundboardLoading && soundboardResults.length === 0 && <p className="p-4 text-center text-xs text-stone-400">Buscando…</p>}
                {soundboardError && <div className="m-1 rounded-lg bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{soundboardError}</div>}
                {soundboardQuery.trim().length >= 2 && soundboardResults.length > 0 && <div className="grid grid-cols-2 gap-1.5">{soundboardResults.map((sound) => <button type="button" key={sound.id} disabled={!activeVoiceChannelId} data-tooltip={sound.title} className={`truncate rounded-lg bg-stone-100 px-2.5 py-2 text-left text-xs font-medium transition-opacity hover:bg-stone-200 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/5 dark:hover:bg-white/10 ${soundboardJustPlayed === sound.id ? "opacity-40" : ""}`} onClick={() => triggerSoundboardSound(sound)}>{sound.title}</button>)}</div>}
                {soundboardQuery.trim().length >= 2 && !soundboardLoading && soundboardResults.length === 0 && !soundboardError && <p className="p-4 text-center text-xs text-stone-400">Nenhum som encontrado.</p>}
              </div>
              <footer className="shrink-0 border-t border-stone-200 px-3.5 py-1.5 text-[10px] text-stone-400 dark:border-stone-800"><small>Sons via MyInstants (não oficial)</small></footer>
            </div>}
          </section>
        </div>
        <button
          type="button"
          className="sidebar-edge-toggle absolute top-1/2 z-50 hidden h-11 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-stone-200 bg-stone-50 text-stone-500 opacity-0 shadow-sm transition-[left,background-color,color,box-shadow,opacity] hover:opacity-100 focus-visible:opacity-100 aria-pressed:opacity-100 peer-has-[[data-channel-resizer]:hover]:opacity-100 peer-has-[[data-channel-resizer]:focus-visible]:opacity-100 hover:bg-white hover:text-brand-700 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 md:grid dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-brand-300"
          style={{ left: RAIL_WIDTH + (sidebarCollapsed ? 0 : channelListWidth) }}
          onClick={toggleSidebarCollapsed}
          aria-controls="channel-list-drawer"
          aria-pressed={sidebarCollapsed}
          aria-label={sidebarCollapsed ? "Mostrar lista de salas" : "Ocultar lista de salas"}
          data-tooltip={sidebarCollapsed ? "Mostrar lista de salas" : "Ocultar lista de salas"}
        >
          {sidebarCollapsed ? <RiSidebarUnfoldFill className="h-3.5 w-3.5" /> : <RiSidebarFoldFill className="h-3.5 w-3.5" />}
        </button>
        <section className="community-content relative flex min-w-0 flex-1 flex-col overflow-hidden bg-white dark:bg-stone-800">
          {directChannel && <div style={{ display: workspaceMode === "friends" ? undefined : "none" }} className="flex h-full min-h-0 flex-col overflow-hidden">
            {privateCall?.conversationId === directChannel.id && <section className="grid shrink-0 gap-3 border-b border-stone-200 bg-stone-900 p-4 text-white dark:border-stone-800" aria-live="polite">
              <div className="flex items-center justify-between gap-3"><span className="grid gap-0.5"><small className="text-[10px] uppercase tracking-wide text-stone-300">Ligação privada</small><b className="text-sm">{privateCall.status === "ringing" ? (privateCall.callerId === user.id ? `Ligando para ${privateCallOtherName}…` : `${privateCallOtherName} está ligando…`) : `Em ligação com ${privateCallOtherName}`}</b></span><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold tracking-wide ${privateCall.status === "ringing" ? "bg-amber-500/20 text-amber-300" : "bg-brand-500/20 text-brand-300"}`}>{privateCall.status === "ringing" ? "CHAMANDO" : "CONECTADA"}</span></div>
              <div className="flex items-center justify-center gap-6">
                <span className="grid justify-items-center gap-1.5"><ProfileAvatar name={profileUser.displayName} url={profileUser.avatarUrl} accent={profileUser.accentColor} size="xl" className="ring-2 ring-brand-400" /><b className="text-xs">{profileUser.displayName}</b><small className="text-[10px] text-stone-400">você</small></span>
                <span className={`grid justify-items-center gap-1.5 ${privatePeerConnected ? "" : "opacity-55"}`}><ProfileAvatar name={privateCallOtherName} url={direct.otherAvatarUrl} accent={direct.accentColor} className={`h-14 w-14 text-base ${privatePeerConnected ? "ring-2 ring-brand-400" : ""}`} /><b className="text-xs">{privateCallOtherName}</b><small className="text-[10px] text-stone-400">{privatePeerConnected ? "na ligação" : privateCall.status === "ringing" ? "aguardando atender" : "conectando…"}</small></span>
              </div>
              <Button variant="danger" className="mx-auto" onClick={() => void endPrivateCall()}><RiPhoneFill className="h-4 w-4 rotate-[135deg]" /> Encerrar</Button>
            </section>}
            <div className="min-h-0 flex-1"><RoomClient ref={directRoomRef} user={profileUser} channel={directChannel} messageScope="direct" navigationSlot={navigationButton} headerActions={headerActions}authorDirectory={authorDirectory} directPeerName={direct.otherDisplayName} directPeerId={direct.otherUserId} masterVolume={masterVolume} memberVolumes={memberVolumes} micGain={micGain} onOpenProfile={(userId, anchor) => void openProfile(userId, anchor)} onStartPrivateCall={privateCall ? undefined : () => void startPrivateCall(direct)} callRoomId={directChannel.id} activeVoiceChannelId={activeVoicePrivate ? activeVoiceChannelId : ""} voiceSettings={voiceSettings} onMediaStateChange={setMediaState} onVoicePresenceUpsert={upsertRealtimePresence} onVoicePresenceRemove={removeRealtimePresence} onVoiceChannelUnavailable={() => { void endPrivateCall(); void load(); }} onLocalVoiceActivity={handleLocalVoiceActivity} mobileVoiceLabel={activeVoiceLabel} mobileVoiceHangupTitle="Encerrar ligação" onMobileVoiceHangup={() => void endPrivateCall()} onToggleMic={toggleVoiceMute} onToggleOutput={toggleOutputMute} /></div>
          </div>}
          {workspaceMode === "friends" && !directChannel && <div className="flex h-full min-h-0 flex-col">
            <header className="flex h-[49px] shrink-0 items-center gap-2 border-b border-stone-200 py-2 pl-4 pr-2 leading-5 shadow-sm dark:border-stone-900">{navigationButton}<RiGroupFill className="h-5 w-5 text-stone-400 dark:text-stone-500" /><h1 className="text-base font-medium leading-5">Amigos</h1>{headerActions}</header>
            <div className="flex min-h-0 flex-1 gap-4 overflow-hidden p-4">
            <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtrar amigos">
                <button type="button" role="tab" aria-selected={friendsTab === "online"} className={`rounded-full px-3 py-1.5 text-xs font-medium ${friendsTab === "online" ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-300"}`} onClick={() => setFriendsTab("online")}>Disponível</button>
                <button type="button" role="tab" aria-selected={friendsTab === "all"} className={`rounded-full px-3 py-1.5 text-xs font-medium ${friendsTab === "all" ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-300"}`} onClick={() => setFriendsTab("all")}>Todos</button>
                <button type="button" role="tab" aria-selected={friendsTab === "pending"} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${friendsTab === "pending" ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-300"}`} onClick={() => setFriendsTab("pending")}>Pendente{social.incoming.length > 0 && <Badge tone={friendsTab === "pending" ? "neutral" : "danger"}>{social.incoming.length}</Badge>}</button>
                <Button variant="primary" size="sm" className="ml-auto" onClick={() => setPeopleOpen(true)}><RiUserAddFill className="h-3.5 w-3.5" /> Adicionar amigo</Button>
              </div>
              <form className="relative" onSubmit={(event) => event.preventDefault()}>
                <label htmlFor="friends-filter"><RiSearchFill className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><span className="visually-hidden">Buscar amigos</span></label>
                <TextInput id="friends-filter" className="pl-9" value={friendsFilter} onChange={(event) => setFriendsFilter(event.target.value)} placeholder="Buscar" autoComplete="off" />
              </form>
              <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
              {friendsTab === "pending" ? <div className="grid gap-4">
                {friendsHubIncoming.length === 0 && friendsHubOutgoing.length === 0 && <p className="text-xs text-stone-500 dark:text-stone-400">Nenhuma solicitação pendente.</p>}
                {friendsHubIncoming.length > 0 && <section><h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Solicitações recebidas — {friendsHubIncoming.length}</h2>{friendsHubIncoming.map((request) => <article className="flex items-center gap-2.5 rounded-lg px-1 py-1.5" key={request.id}><button onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span className="min-w-0 flex-1"><b className="block truncate text-sm">{request.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{request.username}</small></span><IconButton size="sm" className="text-brand-600" onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`}><RiCheckboxCircleFill className="h-3.5 w-3.5" /></IconButton><IconButton size="sm" className="text-red-600" onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`}><RiCloseFill className="h-3.5 w-3.5" /></IconButton></article>)}</section>}
                {friendsHubOutgoing.length > 0 && <section><h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Aguardando resposta — {friendsHubOutgoing.length}</h2>{friendsHubOutgoing.map((request) => <article className="flex items-center gap-2.5 rounded-lg px-1 py-1.5" key={request.id}><button onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span><b className="block text-sm">{request.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{request.username}</small></span></article>)}</section>}
              </div> : <>
                <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">{friendsTab === "online" ? "Disponível" : "Todos"} — {friendsHubList.length}</h2>
                {friendsHubList.length === 0 ? <p className="text-xs text-stone-500 dark:text-stone-400">{social.friends.length === 0 ? "Você ainda não tem amigos. Que tal adicionar um?" : friendsTab === "online" ? "Ninguém disponível agora." : "Nenhum amigo encontrado para essa busca."}</p> : <ul className="grid gap-0.5">
                  {friendsHubList.map((friend) => <li key={friend.id} className="group flex items-center gap-2.5 rounded-lg px-1 py-1.5 hover:bg-stone-100 dark:hover:bg-white/5">
                    <button onClick={() => void openProfile(friend.id)} aria-label={`Ver perfil de ${friend.displayName}`}><PresenceRing status={friend.presenceStatus}><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} /></PresenceRing></button>
                    <span className="min-w-0 flex-1"><b className="block truncate text-sm">{friend.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">{PRESENCE_LABELS[friend.presenceStatus]}</small></span>
                    <IconButton size="sm" onClick={() => void startDirect(friend)} aria-label={`Enviar mensagem para ${friend.displayName}`} title="Enviar mensagem"><RiChat3Fill className="h-4 w-4" /></IconButton>
                    <span className="relative">
                      <IconButton size="sm" aria-expanded={friendMenuFor === friend.id} aria-label={`Mais ações para ${friend.displayName}`} title="Mais ações" onClick={() => setFriendMenuFor((current) => current === friend.id ? "" : friend.id)}><RiMore2Fill className="h-4 w-4" /></IconButton>
                      {friendMenuFor === friend.id && <div className="absolute right-0 top-full z-[600] mt-1 w-44 overflow-hidden rounded-lg border border-stone-200 bg-white py-1 shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="menu"><button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30" onClick={() => requestFriendRemoval(friend)}><RiCloseFill className="h-3.5 w-3.5" /> Remover amizade</button></div>}
                    </span>
                  </li>)}
                </ul>}
              </>}
              </div>
            </section>
            <aside className="hidden w-64 shrink-0 flex-col gap-2 border-l border-stone-200 pl-4 lg:flex dark:border-stone-800">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">Ativo agora</h2>
              {activeFriends.length === 0 ? <p className="text-xs text-stone-500 dark:text-stone-400">Nenhum amigo em sala de voz ou ligação agora.</p> : <ul className="grid gap-2">{activeFriends.map(({ friend, detail }) => <li key={friend.id} className="flex items-center gap-2.5"><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} /><span className="min-w-0"><b className="block truncate text-xs">{friend.displayName}</b><small className="block truncate text-[11px] text-stone-500 dark:text-stone-400">{detail}</small></span></li>)}</ul>}
            </aside>
            </div>
          </div>}
          <div style={{ display: workspaceMode === "servers" ? undefined : "none" }} className="h-full min-h-0 overflow-hidden">
          {channel && server ? <RoomClient ref={roomRef} user={profileUser} channel={channel} callRoomId={channel.id} navigationSlot={navigationButton} headerActions={headerActions}channelTopic={channelTopic} authorDirectory={authorDirectory} activeVoiceChannelId={activeVoicePrivate ? "" : activeVoiceChannelId} masterVolume={masterVolume} memberVolumes={memberVolumes} micGain={micGain} voiceSettings={voiceSettings} onOpenProfile={(userId, anchor) => void openProfile(userId, anchor)} onOpenMembers={() => void openMembers()} membersPanelOpen={membersOpen} onMediaStateChange={setMediaState} onVoicePresenceUpsert={upsertRealtimePresence} onVoicePresenceRemove={removeRealtimePresence} onVoiceChannelUnavailable={() => { void leaveVoice(); void load(); }} onLocalVoiceActivity={handleLocalVoiceActivity} mobileVoiceLabel={`${activeVoiceServerName} / ${activeVoiceLabel}`} mobileVoiceHangupTitle="Desconectar" onMobileVoiceHangup={() => void leaveVoice()} onToggleMic={toggleVoiceMute} onToggleOutput={toggleOutputMute} /> : <div className="flex h-full min-h-0 flex-col"><header className="flex h-[49px] shrink-0 items-center gap-2 border-b border-stone-200 py-2 pl-4 pr-2 shadow-sm dark:border-stone-900">{navigationButton}<b className="text-base font-semibold md:hidden">Concord</b>{headerActions}</header><div className="grid flex-1 place-content-center p-6 text-center"><h1 className="font-display text-xl text-stone-500 dark:text-stone-400">Crie ou entre em um servidor</h1><p className="mt-1 text-sm text-stone-400">Servidores são privados e aparecem somente para membros. Use o botão + na barra à esquerda ou abra um convite.</p></div></div>}
          </div>
        </section>
        {membersOpen && workspaceMode === "servers" && <button type="button" className="fixed inset-0 z-40 bg-stone-950/30 lg:hidden" aria-label="Fechar membros" onClick={closeMembersModal} />}
        <aside className={`fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col border-l border-stone-200 bg-stone-100 shadow-2xl transition-transform lg:static lg:z-auto lg:w-60 lg:max-w-none lg:shadow-none dark:border-stone-950/60 dark:bg-stone-900 ${membersOpen && workspaceMode === "servers" ? "translate-x-0" : "translate-x-full lg:hidden"}`} id="server-members-panel" aria-label="Membros" aria-hidden={!(membersOpen && workspaceMode === "servers")}>
          <header className="flex h-[49px] shrink-0 items-center justify-between gap-2 border-b border-stone-200 py-2 pl-4 pr-2 dark:border-stone-950/60"><span className="flex min-w-0 items-center gap-2 text-sm font-semibold"><RiGroupFill className="h-4 w-4 shrink-0 text-stone-400 dark:text-stone-500" /><span className="truncate">Membros</span>{members.length > 0 && <span className="font-normal text-stone-400">{members.length}</span>}</span><IconButton size="sm" className="lg:hidden" onClick={closeMembersModal} aria-label="Fechar membros" title="Fechar"><RiCloseFill className="h-4 w-4" /></IconButton></header>
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {membersLoading || members.length === 0 ? <p className="px-2 pt-4 text-xs text-stone-400">Carregando…</p> : memberGroups.map((group) => <section className="pt-4" key={group.label}>
              <h2 className="flex h-6 items-center px-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">{group.label} — {group.members.length}</h2>
              {group.members.map((member) => <button type="button" key={member.id} className={`my-px flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-2 text-left hover:bg-stone-200/70 dark:hover:bg-white/5 ${member.presenceStatus === "invisible" ? "opacity-50 hover:opacity-100" : ""}`} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); void openProfile(member.id, { left: box.left - 340, right: box.left, top: box.top, bottom: box.bottom }); }} aria-label={`Ver perfil de ${member.displayName}`}><PresenceRing status={member.presenceStatus}><ProfileAvatar name={member.displayName} url={member.avatarUrl} accent={member.accentColor} size="sm" /></PresenceRing><span className="min-w-0 flex-1"><b className="flex items-center gap-1 text-sm font-medium text-stone-700 dark:text-stone-200"><span className="truncate">{member.displayName}</span>{member.isOwner && <RiVipCrownFill className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />}</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">{voiceUserIds.has(member.id) ? "Em uma sala de voz" : PRESENCE_LABELS[member.presenceStatus]}</small></span>{voiceUserIds.has(member.id) && <RiVolumeUpFill className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />}</button>)}
            </section>)}
            <div className="pt-4">{!membersLoading && social.friends.filter((friend) => !members.some((member) => member.id === friend.id)).length > 0 && <section><h2 className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">Convidar amigos</h2>{social.friends.filter((friend) => !members.some((member) => member.id === friend.id)).map((friend) => <article key={friend.id} className="flex items-center gap-2.5 px-2 py-1.5"><button onClick={() => void openProfile(friend.id)} aria-label={`Ver perfil de ${friend.displayName}`}><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} /></button><span className="min-w-0 flex-1"><b className="block truncate text-sm">{friend.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{friend.username}</small></span><IconButton size="sm" disabled={invitingFriendId === friend.id} onClick={() => void inviteFriendToServer(friend)} aria-label={`Convidar ${friend.displayName} para o servidor`} title={invitingFriendId === friend.id ? "Enviando…" : "Convidar"}><RiSendPlaneFill className="h-3.5 w-3.5" /></IconButton></article>)}</section>}</div>
            <FormError>{error}</FormError>
          </div>
        </aside>
      </div>
      {privateCall?.status === "ringing" && privateCall.calleeId === user.id && <Dialog open onClose={() => void rejectPrivateCall()} title="Ligação recebida" description="Chamada privada" footer={<><Button className="flex-1" variant="danger" onClick={() => void rejectPrivateCall()}><RiPhoneFill className="h-4 w-4 rotate-[135deg]" /> Recusar</Button><Button className="flex-1" variant="primary" onClick={() => void acceptPrivateCall()}><RiPhoneFill className="h-4 w-4" /> Atender</Button></>}>
        <div className="grid justify-items-center gap-2 text-center">
          <i className="grid h-16 w-16 place-items-center rounded-full bg-brand-500 text-lg font-bold text-white">{privateCall.callerDisplayName.slice(0, 2).toUpperCase()}</i>
          <b className="text-base/5 font-semibold text-stone-900 dark:text-stone-100">{privateCall.callerDisplayName}</b>
          <p className="text-sm text-stone-500 dark:text-stone-400">está ligando para você…</p>
        </div>
      </Dialog>}
      <Dialog open={Boolean(dialog)} onClose={() => { setDialog(null); setError(""); }} title={dialog === "server" ? "Criar servidor" : `Criar sala de ${dialog === "text" ? "texto" : "voz"}`} description={dialog === "server" ? "Dê um nome ao servidor. Dá para mudar depois nas configurações." : `A sala aparece na lista de ${dialog === "text" ? "texto" : "voz"} do servidor.`} footer={<Button className="w-full" variant="primary" type="submit" form="create-dialog-form">Criar</Button>}>
        <form id="create-dialog-form" className="grid gap-3.5" onSubmit={dialog === "server" ? createServer : createChannel}>
          <label className="grid gap-2 text-sm/[18px] font-medium text-stone-600 dark:text-stone-300">{dialog === "server" ? "Nome do servidor" : "Nome da sala"}<TextInput name="name" minLength={2} maxLength={60} required /></label>
          <FormError>{error}</FormError>
        </form>
      </Dialog>
      <Dialog open={settingsOpen && Boolean(settingsDraft)} onClose={closeSettingsModal} closeDisabled={settingsSaving} title="Configurações pessoais" size="lg" body="flush">
        {settingsDraft && <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav className="flex shrink-0 gap-1 border-b border-stone-200 p-2 sm:w-40 sm:flex-col sm:border-b-0 sm:border-r dark:border-stone-800">
            <button type="button" className={`rounded-lg px-3 py-2 text-left text-sm font-medium ${settingsTab === "profile" ? "bg-brand-100 text-brand-800 dark:bg-brand-800/40 dark:text-brand-100" : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5"}`} onClick={() => setSettingsTab("profile")}>Perfil</button>
            <button type="button" className={`rounded-lg px-3 py-2 text-left text-sm font-medium ${settingsTab === "voice" ? "bg-brand-100 text-brand-800 dark:bg-brand-800/40 dark:text-brand-100" : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5"}`} onClick={() => setSettingsTab("voice")}>Voz e vídeo</button>
          </nav>
          <div className="grid flex-1 gap-4 px-6 py-4">
            {settingsTab === "profile" && <fieldset className="grid gap-4"><div><h2 className="text-base font-semibold">Perfil</h2><p className="text-xs text-stone-500 dark:text-stone-400">Escolha como seu nome, apresentação e identidade visual aparecem no Concord.</p></div>
              <div className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
                <div className="h-16 bg-cover bg-center" style={{ backgroundColor: profileDraft.accentColor, backgroundImage: profileDraft.bannerUrl ? `linear-gradient(90deg,rgba(24,25,22,.25),rgba(24,25,22,.1)),url(${profileMediaUrl(profileDraft.bannerUrl)})` : undefined }} />
                <div className="flex items-center gap-3 p-3">
                  <label className="relative cursor-pointer" data-tooltip={profileUploading === "avatar" ? "Enviando foto de perfil…" : "Alterar foto de perfil"}><ProfileAvatar name={profileDraft.displayName || "Você"} url={profileDraft.avatarUrl} accent={profileDraft.accentColor} size="lg" /><span className="absolute inset-0 grid place-items-center rounded-full bg-black/0 text-white opacity-0 transition-opacity hover:bg-black/40 hover:opacity-100" aria-hidden="true"><RiCameraFill className="h-4 w-4" /></span><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={Boolean(profileUploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) prepareProfileAsset(file, "avatar"); event.currentTarget.value = ""; }} /></label>
                  <span className="min-w-0 flex-1 text-xs"><b className="block truncate text-sm">{profileDraft.displayName || "Seu nome"}</b><small className="block truncate text-stone-500 dark:text-stone-400">@{profileUser.username} · {profileDraft.bio || "Escreva uma apresentação curta."}</small></span>
                  <label className="cursor-pointer text-stone-400 hover:text-stone-700 dark:hover:text-stone-200" data-tooltip={profileUploading === "banner" ? "Enviando banner…" : "Alterar banner"}><RiCameraFill className="h-4 w-4" /><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={Boolean(profileUploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) prepareProfileAsset(file, "banner"); event.currentTarget.value = ""; }} /></label>
                </div>
              </div>
              <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Nome de exibição<TextInput value={profileDraft.displayName} minLength={2} maxLength={80} onChange={(event) => { settingsDirtyRef.current = true; setProfileDraft((current) => ({ ...current, displayName: event.target.value })); }} required /></label>
              <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Sobre você<TextArea value={profileDraft.bio} maxLength={280} rows={3} onChange={(event) => { settingsDirtyRef.current = true; setProfileDraft((current) => ({ ...current, bio: event.target.value })); }} placeholder="Jogos, filmes e o que seus amigos devem saber…" /></label>
              <label className="flex items-center justify-between text-xs font-semibold text-stone-600 dark:text-stone-300">Cor do perfil<input type="color" className="h-8 w-14 rounded border border-stone-300 dark:border-stone-700" value={profileDraft.accentColor} onChange={(event) => { settingsDirtyRef.current = true; setProfileDraft((current) => ({ ...current, accentColor: event.target.value })); }} /></label>
              <div className="grid gap-1.5 border-t border-stone-200 pt-4 dark:border-stone-800">
                <span className="text-xs font-semibold text-stone-600 dark:text-stone-300">Segurança</span>
                <p className="text-[11px] font-normal text-stone-500 dark:text-stone-400">Encerra a sessão em todos os aparelhos onde você está logado, inclusive este.</p>
                <Button type="button" variant={logoutAllConfirming ? "danger" : "secondary"} className="w-fit" onClick={() => void logoutAllDevices()}>{logoutAllConfirming ? "Clique de novo para confirmar" : "Sair de todos os dispositivos"}</Button>
              </div>
            </fieldset>}
            {settingsTab === "voice" && <><fieldset className="grid gap-3"><legend className="mb-1 text-sm font-semibold">Voz e microfone</legend>
              <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Microfone<Select value={selectedMicrophone} onChange={(event) => { settingsDirtyRef.current = true; if (activeVoiceChannelId) void changeMicrophone(event.target.value); else setSelectedMicrophone(event.target.value); }}>{microphones.length ? microphones.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>) : <option value="">padrão do sistema</option>}</Select></label>
              {activeVoiceChannelId && <label className="grid gap-1 text-xs font-semibold text-stone-600 dark:text-stone-300"><span className="flex items-center gap-2">{masterVolume === 0 ? <RiVolumeMuteFill className="h-4 w-4" /> : <RiVolumeUpFill className="h-4 w-4" />}Volume da chamada</span><input className="range-slider text-brand-500" type="range" min={0} max={100} value={Math.round(masterVolume * 100)} onChange={(event) => changeMasterVolume(Number(event.target.value) / 100)} aria-label="Volume da chamada" /><small className="font-normal text-stone-400">{Math.round(masterVolume * 100)}%</small></label>}
              <div className="grid gap-1.5">
                <span className="text-xs font-semibold text-stone-600 dark:text-stone-300">Supressão de ruído</span>
                <div className="flex gap-1" role="radiogroup" aria-label="Nível de supressão de ruído">
                  {NOISE_SUPPRESSION_ORDER.map((mode) => <button type="button" role="radio" aria-checked={settingsDraft.noiseSuppression === mode} key={mode} className={`flex-1 rounded-full px-2.5 py-1.5 text-xs font-medium ${settingsDraft.noiseSuppression === mode ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-300 dark:hover:bg-white/10"}`} onClick={() => { settingsDirtyRef.current = true; setSettingsDraft((current) => current ? { ...current, noiseSuppression: mode, noiseGate: mode === "strong" ? "aggressive" : current.noiseGate } : current); }}>{NOISE_SUPPRESSION_LABELS[mode]}</button>)}
                </div>
                <p className="text-[11px] font-normal text-stone-500 dark:text-stone-400">{NOISE_SUPPRESSION_DESCRIPTIONS[settingsDraft.noiseSuppression]}</p>
              </div>
              <div className="grid gap-1.5"><InlineLabel><input type="checkbox" className="accent-brand-500" checked={settingsDraft.echoCancellation} onChange={(event) => { settingsDirtyRef.current = true; setSettingsDraft((current) => current ? { ...current, echoCancellation: event.target.checked } : current); }} /> Cancelamento de eco</InlineLabel><InlineLabel><input type="checkbox" className="accent-brand-500" checked={settingsDraft.autoGainControl} onChange={(event) => { settingsDirtyRef.current = true; setSettingsDraft((current) => current ? { ...current, autoGainControl: event.target.checked } : current); }} /> Ganho automático do microfone</InlineLabel></div>
            </fieldset>
            <fieldset className="grid gap-1.5 border-t border-stone-200 pt-4 dark:border-stone-800"><legend className="mb-1 text-sm font-semibold">Ao entrar em uma chamada</legend>
              <InlineLabel><input type="checkbox" className="accent-brand-500" checked={joinMicMuted} disabled={joinOutputMuted} onChange={(event) => updateJoinMicMuted(event.target.checked)} /> Entrar com microfone mudo</InlineLabel>
              <InlineLabel><input type="checkbox" className="accent-brand-500" checked={joinOutputMuted} onChange={(event) => { if (event.target.checked) updateJoinMicMuted(true); updateJoinOutputMuted(event.target.checked); }} /> Entrar sem ouvir áudio</InlineLabel>
            </fieldset></>}
            <FormError>{error}</FormError>
          </div>
        </div>}
      </Dialog>
      <Dialog open={serverSettingsOpen && Boolean(serverDraft) && Boolean(server)} onClose={closeServerSettingsModal} closeDisabled={settingsSaving} title="Configurações do servidor" size="lg" body="flush" footer={<><Button type="button" onClick={closeServerSettingsModal}>Cancelar</Button><Button type="submit" form="server-profile-form" variant="primary" disabled={settingsSaving}>{settingsSaving ? "Salvando…" : "Salvar perfil"}</Button></>}>
        {serverDraft && server && <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav className="shrink-0 border-b border-stone-200 p-3 text-xs text-stone-400 sm:w-40 sm:border-b-0 sm:border-r dark:border-stone-800" aria-label="Configurações do servidor"><small>Servidor de {server.name}</small><div className="mt-2 rounded-lg bg-brand-100 px-3 py-2 text-sm font-medium text-brand-800 dark:bg-brand-800/40 dark:text-brand-100">Perfil do servidor</div></nav>
          <form id="server-profile-form" className="grid flex-1 gap-4 px-6 py-4" onSubmit={saveServerProfile}>
            <fieldset className="grid gap-4"><div><h2 className="text-base font-semibold">Identidade de {server.name}</h2><p className="text-xs text-stone-500 dark:text-stone-400">Defina como o servidor aparece para membros e em links de convite.</p></div>
              <div className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
                <div className="h-16 bg-cover bg-center" style={{ backgroundColor: serverDraft.accentColor, backgroundImage: serverDraft.bannerUrl ? `linear-gradient(90deg,rgba(24,25,22,.28),rgba(24,25,22,.12)),url(${profileMediaUrl(serverDraft.bannerUrl)})` : undefined }} />
                <div className="flex items-center gap-3 p-3">
                  <label className="relative cursor-pointer" data-tooltip={profileUploading === "server-icon" ? "Enviando ícone…" : "Alterar ícone do servidor"}><ProfileAvatar name={serverDraft.name || "Servidor"} url={serverDraft.iconUrl} accent={serverDraft.accentColor} size="lg" /><span className="absolute inset-0 grid place-items-center rounded-full bg-black/0 text-white opacity-0 transition-opacity hover:bg-black/40 hover:opacity-100" aria-hidden="true"><RiCameraFill className="h-4 w-4" /></span><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={Boolean(profileUploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) prepareProfileAsset(file, "server-icon"); event.currentTarget.value = ""; }} /></label>
                  <span className="min-w-0 flex-1 text-xs"><b className="block truncate text-sm">{serverDraft.name || "Servidor"}</b><small className="block truncate text-stone-500 dark:text-stone-400">{serverDraft.description || "Servidor privado do Concord"}</small></span>
                  <label className="cursor-pointer text-stone-400 hover:text-stone-700 dark:hover:text-stone-200" data-tooltip={profileUploading === "server-banner" ? "Enviando banner…" : "Alterar banner"}><RiCameraFill className="h-4 w-4" /><input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={Boolean(profileUploading)} onChange={(event) => { const file = event.target.files?.[0]; if (file) prepareProfileAsset(file, "server-banner"); event.currentTarget.value = ""; }} /></label>
                </div>
              </div>
              <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Nome<TextInput value={serverDraft.name} minLength={2} maxLength={60} onChange={(event) => setServerDraft((current) => current ? { ...current, name: event.target.value } : current)} required /></label>
              <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Descrição<TextArea value={serverDraft.description} maxLength={280} rows={3} onChange={(event) => setServerDraft((current) => current ? { ...current, description: event.target.value } : current)} /></label>
              <label className="flex items-center justify-between text-xs font-semibold text-stone-600 dark:text-stone-300">Cor do servidor<input type="color" className="h-8 w-14 rounded border border-stone-300 dark:border-stone-700" value={serverDraft.accentColor} onChange={(event) => setServerDraft((current) => current ? { ...current, accentColor: event.target.value } : current)} /></label>
            </fieldset>
            <FormError>{error}</FormError>
          </form>
        </div>}
      </Dialog>
      {imageCrop && imageCropKind && <ImageCropDialog file={imageCrop.file} kind={imageCropKind} onCancel={() => setImageCrop(null)} onConfirm={confirmProfileAsset} />}
      <Dialog open={peopleOpen} onClose={closePeopleModal} title="Adicionar amigo" description="Use o @nome permanente escolhido por ela no cadastro.">
        <div className="grid gap-5">
          <section className="grid gap-2.5" aria-label="Encontrar uma pessoa">
            <form className="flex gap-2" onSubmit={searchFriend}>
              <div className="relative flex-1"><RiSearchFill className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" /><TextInput className="pl-9" value={friendSearch} onChange={(event) => { setFriendSearch(event.target.value); setFriendSearchStatus("idle"); setFriendSearchResult(null); setFriendSearchError(""); }} minLength={3} maxLength={33} placeholder="@nome" autoComplete="off" /></div>
              <Button variant="primary" type="submit" disabled={friendSearchStatus === "loading"}>{friendSearchStatus === "loading" ? "Buscando…" : "Buscar"}</Button>
            </form>
            {friendSearchStatus === "idle" && <p className="text-xs text-stone-400">Nenhuma conta é exibida até você fazer uma busca.</p>}
            {friendSearchStatus === "missing" && <div className="flex items-center gap-2.5 rounded-lg bg-stone-100 p-3 text-xs dark:bg-white/5"><RiSearchFill className="h-4 w-4 text-stone-400" /><span><b className="block">Não encontramos esse usuário.</b><small className="text-stone-500 dark:text-stone-400">{friendSearchError || "Confira se o @nome foi digitado corretamente."}</small></span></div>}
            {friendSearchStatus === "found" && friendSearchResult && <article className="flex items-center gap-2.5 rounded-lg bg-stone-100 p-3 dark:bg-white/5"><button onClick={() => void openProfile(friendSearchResult.id)} aria-label={`Ver perfil de ${friendSearchResult.displayName}`}><ProfileAvatar name={friendSearchResult.displayName} url={friendSearchResult.avatarUrl} accent={friendSearchResult.accentColor} /></button><span className="min-w-0 flex-1"><b className="block text-sm">{friendSearchResult.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{friendSearchResult.username}</small></span>{friendSearchResult.relationship === "none" ? <Button size="sm" variant="primary" onClick={() => void sendFriendRequest(friendSearchResult)} aria-label={`Adicionar ${friendSearchResult.displayName}`}><RiUserAddFill className="h-3.5 w-3.5" /> Adicionar</Button> : friendSearchResult.relationship === "friend" ? <><Button size="sm" onClick={() => void startDirect(friendSearchResult)} aria-label={`Conversar com ${friendSearchResult.displayName}`}><RiChat3Fill className="h-3.5 w-3.5" /> Conversar</Button></> : <small className="text-stone-400">{friendSearchResult.relationship === "outgoing" ? "Solicitação enviada" : "Pedido recebido — veja o sino"}</small>}</article>}
          </section>
          <FormError>{error}</FormError>
          {social.incoming.length > 0 && <section><h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Solicitações recebidas</h2>{social.incoming.map((request) => <article key={request.id} className="flex items-center gap-2.5 py-1.5"><button onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span className="min-w-0 flex-1"><b className="block text-sm">{request.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{request.username}</small></span><IconButton size="sm" className="text-brand-600" onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`}><RiCheckboxCircleFill className="h-3.5 w-3.5" /></IconButton><IconButton size="sm" className="text-red-600" onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`}><RiCloseFill className="h-3.5 w-3.5" /></IconButton></article>)}</section>}
          {social.outgoing.length > 0 && <section><h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Aguardando resposta</h2>{social.outgoing.map((request) => <article key={request.id} className="flex items-center gap-2.5 py-1.5"><button onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span><b className="block text-sm">{request.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{request.username}</small></span></article>)}</section>}
        </div>
      </Dialog>
      <Dialog open={Boolean(pendingInvite)} onClose={cancelPendingInvite} title="Convite para servidor" description="Você recebeu um convite para entrar neste servidor." footer={pendingInvite?.server.channel ? <Button className="w-full" variant="primary" onClick={() => void confirmPendingInvite()}><RiVolumeUpFill className="h-4 w-4" /> Entrar na chamada de voz</Button> : <><Button onClick={cancelPendingInvite}>Cancelar</Button><Button variant="primary" onClick={() => void confirmPendingInvite()}>Entrar</Button></>}>
        {pendingInvite && <div className="grid justify-items-center gap-2 text-center">
          <ProfileAvatar name={pendingInvite.server.name} url={pendingInvite.server.iconUrl} size="xl" />
          <b className="text-base/5 font-semibold text-stone-900 dark:text-stone-100">{pendingInvite.server.name}</b>
          {pendingInvite.server.description && <p className="text-sm text-stone-500 dark:text-stone-400">{pendingInvite.server.description}</p>}
          <p className="text-xs text-stone-400">{pendingInvite.server.memberCount} membro{pendingInvite.server.memberCount === 1 ? "" : "s"}</p>
          <FormError>{error}</FormError>
          {pendingInvite.server.channel && <div className="mt-2 grid w-full gap-2 rounded-lg border border-stone-200 bg-stone-50 p-4 text-left dark:border-stone-800 dark:bg-white/5">
            <div className="flex items-center gap-2 text-base/5"><RiVolumeUpFill className="h-5 w-5 shrink-0 text-stone-500 dark:text-stone-400" /><b className="font-medium">{pendingInvite.server.channel.name}</b></div>
            <p className="text-sm text-stone-500 dark:text-stone-400">{pendingInvite.server.channel.voiceMembers.length === 0 ? "Ninguém está em voz" : pendingInvite.server.channel.voiceMembers.join(", ")}</p>
            <small className="text-xs text-stone-400">Apenas membros do servidor podem ver quem está em um canal de voz.</small>
          </div>}
        </div>}
      </Dialog>
      {profileView && <aside className="profile-card-popover fixed z-[600] w-[min(330px,calc(100vw-20px))] overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label={`Perfil de ${profileView.displayName}`} style={profileAnchor ? { left: profileAnchor.left, top: profileAnchor.top } : undefined}>
        <button className="absolute right-2 top-2 z-10 rounded-full bg-black/30 p-1.5 text-white hover:bg-black/50" onClick={() => { setProfileView(null); setProfileAnchor(null); }} aria-label="Fechar perfil"><RiCloseFill className="h-3.5 w-3.5" /></button>
        <article>
          <div className="h-16 bg-cover bg-center" style={{ backgroundColor: profileView.accentColor ?? "#68806e", backgroundImage: profileView.bannerUrl ? `linear-gradient(90deg,rgba(22,23,20,.22),rgba(22,23,20,.08)),url(${profileMediaUrl(profileView.bannerUrl)})` : undefined }} />
          <div className="-mt-8 pl-4"><PresenceRing status={profileView.presenceStatus}><ProfileAvatar name={profileView.displayName} url={profileView.avatarUrl} accent={profileView.accentColor} size="2xl" className="ring-4 ring-white dark:ring-stone-900" /></PresenceRing></div>
          <div className="grid gap-1 bg-white p-4 dark:bg-stone-900">
            <h2 className="text-base font-semibold">{profileView.displayName}</h2>
            <small className="text-xs text-stone-500 dark:text-stone-400">@{profileView.username} · {PRESENCE_LABELS[profileView.presenceStatus]}</small>
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">{profileView.bio || "Este usuário ainda não escreveu uma apresentação."}</p>
          </div>
        </article>
      </aside>}
      <Dialog open={Boolean(deleteTarget)} onClose={closeDeleteModal} closeDisabled={deleting} title={deleteTarget ? (deleteTarget.kind === "server" ? "Remover servidor?" : deleteTarget.kind === "channel" ? "Remover sala?" : "Desfazer amizade?") : "Confirmar remoção"} description={deleteTarget && <><b className="font-semibold text-stone-800 dark:text-stone-100">{deleteTarget.name}</b>{deleteTarget.kind === "friend" ? " deixará de ser seu amigo." : " será removido permanentemente."}</>} footer={deleteTarget && <><Button disabled={deleting} onClick={closeDeleteModal}>Cancelar</Button><Button variant="danger" disabled={deleting} onClick={() => void confirmDeletion()}>{deleting ? "Removendo…" : deleteTarget.kind === "friend" ? "Desfazer amizade" : "Remover definitivamente"}</Button></>}>
        {deleteTarget && <div className="grid gap-3 text-center">
          <p className="text-sm text-stone-500 dark:text-stone-400">{deleteTarget.kind === "server" ? "Todas as salas, mensagens e chamadas deste servidor também serão apagadas." : deleteTarget.kind === "channel" ? `As mensagens${deleteTarget.channelKind === "voice" ? " e a chamada ativa" : ""} desta sala também serão apagadas.` : "Vocês podem voltar a ser amigos depois, mas o pedido precisa ser enviado de novo. As conversas privadas continuam disponíveis."}</p>
          <FormError>{error}</FormError>
        </div>}
      </Dialog>

      {activityPopover && <aside
        className="live-activity-popover thin-scroll fixed z-[600] max-h-[calc(100vh-20px)] w-[min(360px,calc(100vw-20px))] overflow-x-hidden overflow-y-auto rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900"
        role="dialog"
        aria-label={`Atividade ao vivo de ${activityPopover.displayName}`}
        style={{ left: activityPopover.left, top: activityPopover.top }}
      >
        <div className="relative overflow-hidden">
          <LiveActivityPreview activity={activityPopover} />
          <button className="absolute right-2 top-2 z-10 rounded-full bg-black/45 p-1.5 text-white hover:bg-black/65" onClick={() => setActivityPopover(null)} aria-label="Fechar atividade ao vivo"><RiCloseFill className="h-3.5 w-3.5" /></button>
          <div className="absolute inset-x-4 bottom-3 flex items-end gap-3 text-white">
            <ProfileAvatar name={activityPopover.displayName} url={activityPopover.avatarUrl} accent={activityPopover.accentColor} size="lg" className="ring-2 ring-white/70" />
            <span className="min-w-0 flex-1"><small className="block text-[10px] font-bold uppercase tracking-[0.16em] text-white/70">Ao vivo agora</small><b className="block truncate text-base">{activityPopover.displayName}</b><small className="block truncate text-xs text-white/75">{activityPopover.channelName}</small></span>
            <span className="mb-0.5 flex shrink-0 items-center gap-1 rounded-md bg-red-600 px-2 py-1 text-[10px] font-bold uppercase tracking-wide"><i className="h-1.5 w-1.5 rounded-full bg-white/90 ring-1 ring-white/35" />Ao vivo</span>
          </div>
        </div>
        <div className="grid gap-2.5 p-3.5">
          <p className="text-xs text-stone-500 dark:text-stone-400">Escolha o que quer abrir. Entrar na voz sozinho não inicia nenhum player.</p>
          {activityPopover.screenSharing && <section className="grid min-w-0 gap-2.5 rounded-xl border border-stone-200 p-3 dark:border-stone-700 dark:bg-white/[0.03]">
            <div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300"><RiCastFill className="h-4 w-4" /></span><span className="min-w-0 flex-1"><b className="block text-sm">Transmissão de tela</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">Imagem e áudio compartilhados</small></span></div>
            <Button className="w-full" size="sm" variant="primary" onClick={() => void watchLive(activityPopover, "screen")}><RiPlayFill className="h-3.5 w-3.5" /> Assistir</Button>
          </section>}
          {activityPopover.syncSession && <section className="grid min-w-0 gap-2.5 rounded-xl border border-stone-200 p-3 dark:border-stone-700 dark:bg-white/[0.03]">
            <div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300"><RiMovieFill className="h-4 w-4" /></span><span className="min-w-0 flex-1"><b className="block text-sm">Sessão sincronizada</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">Filme ou vídeo com o grupo</small></span></div>
            <Button className="w-full" size="sm" variant="primary" onClick={() => void watchLive(activityPopover, "sync")}><RiPlayFill className="h-3.5 w-3.5" /> Assistir</Button>
          </section>}
        </div>
      </aside>}
      {memberVolumeMenu && <div className="member-context-menu fixed z-[600] w-44 overflow-hidden rounded-xl border border-stone-200 bg-white p-3 shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="menu" style={{ left: memberVolumeMenu.left, top: memberVolumeMenu.top }}>
        <div className="mb-2 truncate text-xs font-semibold">{memberVolumeMenu.displayName}</div>
        <div className="flex items-center gap-2">
          {(memberVolumes[memberVolumeMenu.userId] ?? 1) === 0 ? <RiVolumeMuteFill className="h-4 w-4 shrink-0 text-stone-400" /> : <RiVolumeUpFill className="h-4 w-4 shrink-0 text-stone-400" />}
          <input className="range-slider flex-1 text-brand-500" type="range" min={0} max={100} value={Math.round((memberVolumes[memberVolumeMenu.userId] ?? 1) * 100)} onChange={(event) => changeMemberVolume(memberVolumeMenu.userId, Number(event.target.value) / 100)} aria-label={`Volume de ${memberVolumeMenu.displayName}`} />
          <small className="w-8 shrink-0 text-right text-[10px] text-stone-400">{Math.round((memberVolumes[memberVolumeMenu.userId] ?? 1) * 100)}%</small>
        </div>
      </div>}
      <Toast>{notice}</Toast>
      <BugReportWidget ref={bugReportRef} onCelebratingChange={setBugCelebrating} />
    </div>
  );
}

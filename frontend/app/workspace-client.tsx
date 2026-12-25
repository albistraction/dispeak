"use client";

import { FormEvent, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { RiArrowDownSFill, RiBugFill, RiNotificationFill, RiChat3Fill, RiCheckboxCircleFill, RiCastFill, RiMoreFill, RiHeadphoneFill, RiMicFill, RiMicOffFill, RiArrowRightSFill, RiPhoneFill, RiPlayFill, RiSendPlaneFill, RiVolumeUpFill, RiVolumeMuteFill, RiDeleteBinFill } from "@remixicon/react";
import { RiFileCopyFill, RiPencilFill, RiGroupFill, RiMoonFill, RiLogoutBoxRFill, RiMenuFill, RiMore2Fill, RiMovieFill, RiAddFill, RiSearchFill, RiSettings3Fill, RiVoiceprintFill, RiSunFill, RiSoundModuleFill, RiUserAddFill, RiVideoOnFill, RiVideoOffFill, RiCloseFill, RiSidebarFoldFill, RiSidebarUnfoldFill, RiHashtag, RiArrowDownSLine, RiCheckFill } from "@remixicon/react";
import { api, apiUrl, prefetch } from "./api-client";
import { BugReportWidget, type BugReportHandle } from "./bug-report";
import { ensureConcordDesktopBridge, isConcordDesktop, type TrayAudioAction } from "./concord-desktop";
import { DesktopUpdateBanner } from "./workspace-client/desktop-update-banner";
import { detectDesktopPlatform, desktopDownloadOptions, type DesktopDownloadChoice } from "./workspace-client/desktop-version";
import { DesktopDownloadDialog } from "./workspace-client/desktop-download-dialog";
import { useEscapeClose } from "./overlay-utils";
import { extractYouTubeVideoId } from "./playback-sync";
import { computeBackoffDelayMs } from "./room-client/connection-recovery";
import { QUALITY_REPORT_STORAGE_KEY, qualityReportsEnabled } from "./room-client/quality-report";
import type { StageMenuItem } from "./room-client/stage-menu";
import RoomClient, { type RoomClientHandle, type VoiceConnectionStats } from "./room-client";
import { CALL_CONNECTION_IDLE, dockVoiceLabel, dockVoiceQuality, screenBadge, type CallConnectionState } from "./room-client/call-connection-state";
import { callConnectionSound, configureUiSoundsGain, configureUiSoundsOutput, playUiSound, primeUiSounds } from "./ui-sounds";
import { OUTPUT_DEVICE_STORAGE_KEY, applyOutputToElement, outputDeviceOptions, resolveOutputDevice, routedOutput, setOutputDeviceId, supportsOutputSelection, type OutputDeviceOption } from "./audio-output";
import { Badge, Button, ChannelListSkeleton, DeferredSkeleton, Dialog, FormError, IconButton, ImageCropDialog, InlineLabel, ListRowSkeleton, MemberListSkeleton, MessageSkeleton, ProfileCardSkeleton, Select, Skeleton, TextInput, Toast, useNotice, type CropKind } from "./ui";
import { initials } from "./ui/initials";
import { wipeTheme } from "./ui/theme-wipe";
import { DEFAULT_VOICE_SETTINGS, normalizeVoiceSettings, NOISE_SUPPRESSOR_DESCRIPTIONS, NOISE_SUPPRESSOR_LABELS, NOISE_SUPPRESSOR_ORDER, NOISE_SUPPRESSOR_SHORT_LABELS, VOICE_PROCESSING_MODE_DESCRIPTIONS, VOICE_PROCESSING_MODE_LABELS, VOICE_PROCESSING_MODE_ORDER, detectSuppressorSupport, supportedSuppressors, type NoiseSuppressor, type VoiceSettings } from "./voice-settings";
import { gateThresholdToSensitivity, sensitivityToGateThreshold } from "./voice-activity";
import { bumpDirectConversation, parseDirectMessageEvent, sortDirectConversations } from "./workspace-client/direct-order";
import type { Channel, DeleteTarget, DirectConversation, FriendOverview, FriendSummary, InvitePreviewServer, MentionNotification, MicrophoneOption, PendingInvite, PresenceStatus, PrivateCall, Server, ServerMember, ServerRole, User, UserSearchResult, VoiceMember } from "./workspace-client/types";
import { MemberList } from "./workspace-client/member-list";
import { MemberRolesSection } from "./workspace-client/member-roles";
import { memberRoleColor } from "./workspace-client/server-roles";
import { PRESENCE_DOT_CLASS, ProfileAvatar, PresenceRing } from "./workspace-client/profile-avatar";
import { profileMediaUrl } from "./workspace-client/media-cdn";
import { ServerRail, type ServerRailCounts, type ServerRailPerson } from "./workspace-client/server-rail";
import { PRESENCE_LABELS, ProfileCard, formatMemberSince } from "./workspace-client/profile-card";
import { applyProfileToCall, applyProfileToDirect, applyProfileToMembers, applyProfileToMentions, applyProfileToSocial, applyProfileToUser, applyProfileToVoiceRoster, applyServerChange, applyServerSnapshot, parseProfileChange, parseServerChange, type ProfileChange } from "./workspace-client/profile-sync";
import { ProfileEditor, profileDraftDirty, profileDraftFrom } from "./workspace-client/profile-editor";
import { ChangePasswordForm } from "./workspace-client/change-password-form";
import { SETTINGS_FIELD_LABEL, SETTINGS_HINT, SettingsLayer, SettingsBlock, type SettingsSection } from "./workspace-client/settings-layer";
import { AccessibilitySettings, AdvancedSettings, AppearanceSettings, ChatSettings, KeybindSettings, NotificationSettings, PrivacySettings } from "./workspace-client/app-settings-sections";
import { formatNotificationTime, matchShortcut, readAppPreferences, uiSoundGain, type ThemeChoice } from "./workspace-client/app-preferences";
import { useAppPreferences } from "./workspace-client/use-app-preferences";
import { friendRequestNotificationContent, incomingCallNotificationContent, mentionNotificationContent, readNotificationPermission, shouldShowSystemNotification, showSystemNotification } from "./workspace-client/system-notifications";
import { applyServerChannels, canLeaveServer, serverHasChannel, serversAfterRemoval } from "./workspace-client/server-membership";
import { ServerSettingsLayer, serverDraftDirty, serverDraftFrom, type ServerDraft } from "./workspace-client/server-settings-layer";
import { emptyServerDraft } from "./workspace-client/server-profile-form";
import { CreateServerDialog } from "./workspace-client/create-server-dialog";
import { CallTimer } from "./workspace-client/call-timer";
import type { CallGridParticipant } from "./room-client/call-grid-layout";
import { CONNECTION_QUALITY_TEXT, ConnectionStatsPopover, PING_HISTORY_MS, connectionQuality, type PingSample } from "./workspace-client/connection-stats-popover";
import { SoundboardPopover, type SoundboardSound } from "./workspace-client/soundboard-popover";
import { readSoundboardPrefs, writeSoundboardPrefs, type SoundboardPrefs } from "./room-client/soundboard";
import { JOIN_MIC_MUTED_KEY, readChannelListWidth, readJoinMuted, readMasterVolume, readMemberVolumes, readMicGain, readMicrophoneDevice, readSidebarCollapsed, prefersDarkScheme, readThemeChoice, subscribeTheme } from "./workspace-client/local-preferences";
import type { PopoverOrigin } from "./room-client/types";
import { callStartedAtByChannel, createRevisionTracker, createVoiceRosterStore, deriveVisibleMembers, hasAnyActiveSession, isStaleRevision, recordAppliedRevision, reconcileVoiceRosterSnapshot, removeVoiceSession, resetRevisions, sessionKeyFor, upsertVoiceSession, voicePresenceLeavePath } from "./workspace-client/voice-roster";

// Os sons da interface tocam na saída de áudio escolhida (app/audio-output.ts).
configureUiSoundsOutput(routedOutput);
// Configurações → Notificações: grupos de som desligados e volume geral dos sons (app-preferences.ts).
configureUiSoundsGain((sound) => uiSoundGain(sound, readAppPreferences()));
/** Notificação do sistema se a preferência, a permissão e o estado da janela deixarem (system-notifications.ts). */
const systemNotificationAllowed = () => shouldShowSystemNotification({ enabled: readAppPreferences().desktopNotifications, permission: readNotificationPermission(), visible: document.visibilityState === "visible", focused: document.hasFocus() });

export type { InvitePreviewChannel, InvitePreviewServer, User, VoiceMember } from "./workspace-client/types";

const REALTIME_PRESENCE_GRACE_MS = 12_000;
const USER_PRESENCE_HEARTBEAT_MS = 20_000;
const USER_PRESENCE_IDLE_MS = 5 * 60_000;
const WORKSPACE_TICKET_TIMEOUT_MS = 8_000;
const WORKSPACE_SOCKET_OPEN_TIMEOUT_MS = 10_000;
const WORKSPACE_HEARTBEAT_MS = 15_000;
const WORKSPACE_STALE_AFTER_MS = 45_000;
const EMPTY_FRIENDS: FriendOverview = { friends: [], incoming: [], outgoing: [] };
const CHANNEL_LIST_MIN_WIDTH = 220;
const CHANNEL_LIST_MAX_WIDTH = 400;
const CHANNEL_LIST_DEFAULT_WIDTH = 317;
const RAIL_WIDTH = 72;
/* faixa que a barra de servidores e a coluna de canais reservam embaixo para o painel do usuário flutuante
   (58 de altura a 8 da borda; ele cobre 16px do fim da lista). Cresce com a dock de voz — ver userDockRef. */
const USER_DOCK_MIN_INSET = 50;
const USER_DOCK_OVERLAP = 8;
/* banner do servidor: primeiro item da lista de canais, 130 de altura a partir de y=0 e o próximo item 15 abaixo (y=145);
   o cabeçalho de 49 flutua sobre o topo dele e ganha fundo quando ele sai de baixo (130 − 49) */
const CHANNEL_BANNER_SCROLL_OFFSET = 81;
const CHANNEL_LIST_WIDTH_KEY = "dispeak-channel-list-width";
const CALL_PRIORITIZE_SPEAKERS_KEY = "dispeak-call-prioritize-speakers";
const CALL_SHOW_NON_VIDEO_KEY = "dispeak-call-show-non-video";
const MEMBERS_OPEN_KEY = "dispeak-members-open";
const COLLAPSED_CATEGORIES_KEY = "dispeak-collapsed-categories";
const WIDE_LAYOUT_QUERY = "(min-width: 1024px)";
const SERVER_MENU_ITEM = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-stone-700 hover:bg-brand-500 hover:text-white dark:text-stone-200 dark:hover:bg-brand-500 dark:hover:text-white";
/* tela de Amigos: abas de 32 com raio 4; linhas de 62 com divisor em cima (some no hover dela e da de baixo); ações redondas de 36 */
const FRIENDS_TAB_CLASS = (active: boolean) => `flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-base font-medium transition-colors ${active ? "bg-stone-200 text-stone-900 dark:bg-white/10 dark:text-white" : "text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-white/5 dark:hover:text-stone-100"}`;
const FRIEND_ROW_CLASS = "group mx-2.5 flex h-[62px] items-center gap-3 rounded-lg border-t border-stone-200 px-2.5 transition-colors hover:border-transparent hover:bg-stone-100 dark:border-white/10 dark:hover:bg-white/[0.06] [&:hover+li]:border-transparent";
const FRIEND_ACTION_CLASS = "grid h-9 w-9 place-items-center rounded-full bg-stone-100 text-stone-500 transition-colors hover:text-stone-900 group-hover:bg-white focus-visible:outline-2 focus-visible:outline-brand-500 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white dark:group-hover:bg-stone-950";
const channelRowClass = (active: boolean) => `group flex min-h-8 items-center gap-0.5 rounded-lg pr-2 transition-colors ${active ? "bg-stone-300/60 font-medium text-stone-900 dark:bg-white/10 dark:text-white" : "font-normal text-stone-500 hover:bg-stone-200/70 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-white/5 dark:hover:text-stone-100"}`;
/* link do canal: 32 de altura, padding 4 8, ícone 20 a 8 da esquerda, texto 16 */
const CHANNEL_LINK_CLASS = "flex h-8 min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-left text-base leading-6"; // leading-6: com 20px o `truncate` cortava a perna do "g" de "geral"
const CHANNEL_ACTION_BASE = "hidden h-6 w-6 shrink-0 place-items-center rounded-md text-stone-500 transition-colors group-hover:grid group-focus-within:grid dark:text-stone-400";
const CHANNEL_ACTION_CLASS = `${CHANNEL_ACTION_BASE} hover:text-stone-800 dark:hover:text-stone-100`;
const CHANNEL_DELETE_ACTION_CLASS = `${CHANNEL_ACTION_BASE} hover:text-danger-600 dark:hover:text-danger-400`;
/* Painel do usuário (cartão de voz, 2026-12-20): um cartão só. Em chamada, a linha de cima traz conexão, sala e Sair; a de baixo,
   sempre, a pessoa e quatro botões de 28 sem fundo (mic, fone, configurações e o "Mais" com o resto da barra da chamada).
   Só o mudo e o hover do Sair ficam vermelhos; o destaque é branco/neutro. */
/* passar o mouse: o ícone cresce (150ms, ease-out), como na barra da chamada; sem animação com movimento reduzido */
const DOCK_ICON_POP_CLASS = "[&>svg]:transition-[scale] [&>svg]:duration-150 [&>svg]:ease-out hover:enabled:[&>svg]:scale-110 motion-reduce:[&>svg]:!scale-100";
const DOCK_ICON_BUTTON_CLASS = `!h-7 !w-7 !rounded-lg !transition-[background-color,color] !duration-150 !ease-out ${DOCK_ICON_POP_CLASS}`;
/* cor do ícone: cinza que clareia no hover, ou vermelho (mudo) que não muda no hover; nunca os dois juntos (empatavam na cascata) */
const DOCK_HOVER_BG_CLASS = "hover:!bg-stone-200/70 dark:hover:!bg-white/[0.06]";
const DOCK_IDLE_ICON_CLASS = `${DOCK_HOVER_BG_CLASS} !text-stone-500 hover:!text-stone-900 dark:!text-stone-400 dark:hover:!text-white`;
const DOCK_DANGER_ICON_CLASS = `${DOCK_HOVER_BG_CLASS} !text-danger-600 dark:!text-danger-400`;
/* seta de opções colada ao mic e ao fone (abre os menus rápidos); a classe voice-dock-shortcut-caret evita o fecha-ao-clicar-fora */
const DOCK_CARET_CLASS = `voice-dock-shortcut-caret !h-7 !w-4 !rounded-md ${DOCK_HOVER_BG_CLASS} !text-stone-500 hover:!text-stone-900 dark:!text-stone-400 dark:hover:!text-white !transition-[background-color,color] !duration-150`;
/* fileira de mídia do cartão (em chamada): webcam, tela e soundboard, abaixo da sala, fora da linha do mic/fone */
const dockMediaButtonClass = (active: boolean) => `!h-8 !w-full !rounded-lg !transition-[background-color,color,translate] !duration-150 !ease-out hover:enabled:-translate-y-0.5 motion-reduce:!translate-y-0 ${DOCK_ICON_POP_CLASS} ${active ? "!bg-brand-500 !text-white hover:!bg-brand-600" : "!bg-stone-100 !text-stone-600 hover:!bg-stone-200 hover:!text-stone-900 dark:!bg-white/[0.06] dark:!text-stone-300 dark:hover:!bg-white/10 dark:hover:!text-white"}`;
const DOCK_MENU_ITEM_CLASS = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-stone-700 transition-[background-color,color] duration-150 ease-out hover:enabled:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500 dark:text-stone-200 dark:hover:enabled:bg-white/[0.06]";
/* indicador de rede do cartão de voz: 4 barras de sinal (4/7/10/13px) num ladrilho de 32px. Acesas conforme a
   conexão (boa 4, regular 3, ruim 1), verde ou vermelho; as apagadas ficam neutras. Parado: sem animação em loop. */
const DOCK_SIGNAL_BARS = ["h-1", "h-[7px]", "h-2.5", "h-[13px]"] as const;
const DOCK_SIGNAL_LIT: Record<"good" | "fair" | "poor", number> = { good: 4, fair: 3, poor: 1 };
const DOCK_SIGNAL_TILE: Record<"good" | "fair" | "poor", string> = {
  good: "bg-brand-500/10 hover:bg-brand-500/20 dark:bg-brand-400/10 dark:hover:bg-brand-400/20",
  fair: "bg-brand-500/10 hover:bg-brand-500/20 dark:bg-brand-400/10 dark:hover:bg-brand-400/20",
  poor: "bg-danger-500/10 hover:bg-danger-500/20 dark:bg-danger-400/10 dark:hover:bg-danger-400/20",
};
const dockSignalBarClass = (quality: "good" | "fair" | "poor", index: number) => index >= DOCK_SIGNAL_LIT[quality]
  ? "bg-stone-300 dark:bg-white/15"
  : quality === "poor" ? "bg-danger-500 dark:bg-danger-400" : "bg-brand-500 dark:bg-brand-400";
const isWideLayout = () => typeof window !== "undefined" && window.matchMedia(WIDE_LAYOUT_QUERY).matches;

type LiveWatchKind = "screen" | "camera" | "sync";
type ProfileAssetTarget = "avatar" | "banner" | "server-icon" | "server-banner" | "new-server-icon" | "new-server-banner";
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
        <span className="absolute left-3 right-3 top-3 truncate text-center text-xs font-medium text-white/80">{activity.syncPreview!.mediaTitle}</span>
      </div>
      : activity.syncPreview
      // URL direta: o próprio navegador de quem visualiza carrega o mesmo
      // arquivo que o condutor já carrega (nunca passa pelo Concord) — dá
      // pra tocar de verdade aqui, não só uma miniatura.
      ? <video className="h-full w-full bg-black object-contain" src={activity.syncPreview.mediaUrl} autoPlay loop muted playsInline aria-label={`Prévia de ${activity.syncPreview.mediaTitle}`} />
      : <div className="absolute inset-0 grid place-items-center" style={{ backgroundColor: activity.accentColor ?? "#68806e" }}>
        <div className="absolute inset-0 bg-gradient-to-br from-black/5 via-black/25 to-black/70" />
        <ProfileAvatar name={activity.displayName} url={activity.avatarUrl} accent={activity.accentColor} size="2xl" className="relative ring-2 ring-white/60" />
        <span className="absolute left-3 right-3 top-3 truncate text-center text-xs font-medium text-white/70">Prévia disponível ao conectar à sala</span>
      </div>}
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />
  </div>;
}

function FriendsEmptyState({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return <div className="grid min-h-0 flex-1 content-center justify-items-center gap-2 px-8 py-12 text-center"><span className="grid h-20 w-20 place-items-center rounded-full bg-stone-100 text-stone-400 dark:bg-white/5 dark:text-stone-500" aria-hidden="true">{icon}</span><b className="mt-2 text-base font-semibold leading-5 text-stone-700 dark:text-stone-200">{title}</b><p className="max-w-sm text-sm text-stone-500 dark:text-stone-400">{text}</p>{action}</div>;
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
  /* só apresentação: false até a primeira carga de servidores/amigos/conversas terminar (esqueletos no lugar de "vazio") */
  const [booted, setBooted] = useState(false);
  // Cartão de hover da barra de servidores: membros/online buscados no hover e guardados por 30 s (sem polling).
  const [serverCounts, setServerCounts] = useState<Record<string, ServerRailCounts>>({});
  const serverCountsFetchedAtRef = useRef(new Map<string, number>());
  const [serverId, setServerId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [social, setSocial] = useState<FriendOverview>(EMPTY_FRIENDS);
  const [directConversations, setDirectConversations] = useState<DirectConversation[]>([]);
  // Botão "Baixar o app" da barra de servidores: abre o modal com Windows e Linux, o sistema de quem abriu o site
  // primeiro (Mac e celular ficam sem botão), com os links do mesmo manifesto (DESKTOP_FEED_URL no backend) que a
  // faixa de atualização usa. Dentro do próprio app desktop (WebView2) o botão não existe.
  const [desktopDownload, setDesktopDownload] = useState<DesktopDownloadChoice | null>(null);
  const [desktopDownloadOpen, setDesktopDownloadOpen] = useState(false);
  useEffect(() => {
    if (isConcordDesktop()) return;
    const navigatorWithHints = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = detectDesktopPlatform(navigatorWithHints.userAgentData?.platform || navigator.platform || "", navigator.userAgent);
    if (!platform) return;
    let active = true;
    api<{ downloadUrl?: string; linuxDownloadUrl?: string | null }>("/api/desktop/manifest").then((manifest) => { if (active) setDesktopDownload(desktopDownloadOptions(manifest, platform)); }).catch(() => undefined /* sem versão publicada (404) ou backend fora: sem botão */);
    return () => { active = false; };
  }, []);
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
  const [profileOpening, setProfileOpening] = useState(false); // só apresentação: esqueleto do cartão enquanto o perfil chega
  const [profileAnchor, setProfileAnchor] = useState<{ left: number; top: number } | null>(null);
  const [ownProfileOpen, setOwnProfileOpen] = useState(false);
  const [presenceMenuOpen, setPresenceMenuOpen] = useState(false);
  const [profileIdCopied, setProfileIdCopied] = useState(false);
  const [friendSearch, setFriendSearch] = useState("");
  const [friendSearchResult, setFriendSearchResult] = useState<UserSearchResult | null>(null);
  const [friendSearchStatus, setFriendSearchStatus] = useState<"idle" | "loading" | "found" | "missing">("idle");
  const [friendSearchError, setFriendSearchError] = useState("");
  const [friendsTab, setFriendsTab] = useState<"online" | "all" | "pending" | "add">("online");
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
  // Cargos do servidor aberto: chegam junto com a lista de membros (GET .../members) e se refazem com "roles_changed".
  const [serverRoles, setServerRoles] = useState<ServerRole[]>([]);
  const [roleAssignBusy, setRoleAssignBusy] = useState(false);
  const [membersLoading, setMembersLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [renameTarget, setRenameTarget] = useState<Channel | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice, dismissNotice] = useNotice();
  const [invitingFriendId, setInvitingFriendId] = useState("");
  const [pendingInvite, setPendingInvite] = useState<PendingInvite | null>(null);
  const [pendingVoiceJoin, setPendingVoiceJoin] = useState<{ serverId: string; channelId: string; watch?: { userId: string; kind: LiveWatchKind } } | null>(null);
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState("");
  const [activeVoicePrivate, setActiveVoicePrivate] = useState(false);
  const [voiceMembers, setVoiceMembers] = useState<VoiceMember[]>([]);
  const [masterVolume, setMasterVolume] = useState(readMasterVolume);
  const [memberVolumes, setMemberVolumes] = useState<Record<string, number>>(readMemberVolumes);
  const [micGain, setMicGain] = useState(readMicGain);
  const [quickAudioMenu, setQuickAudioMenu] = useState<"mic" | "output" | "">("");
  // Menu "Mais" do painel de voz: sessão de filme, soundboard, supressão, opções de áudio e detalhes da conexão.
  const [dockMoreOpen, setDockMoreOpen] = useState(false);
  const [fullscreenPopoverHost, setFullscreenPopoverHost] = useState<HTMLElement | null>(null);
  // Barra de controles embaixo da grade/do player: os menus abertos POR ELA abrem centralizados acima dela.
  const [callBarPopoverHost, setCallBarPopoverHost] = useState<HTMLElement | null>(null);
  const [popoverOrigin, setPopoverOrigin] = useState<PopoverOrigin>("dock");
  const [connectionStatsOpen, setConnectionStatsOpen] = useState(false);
  const [connectionStats, setConnectionStats] = useState<VoiceConnectionStats | null>(null);
  const [connectionStatsLoading, setConnectionStatsLoading] = useState(false);
  // Por chamada: trocar de canal começa um histórico novo sem precisar de um efeito só para zerar.
  const [pingHistory, setPingHistory] = useState<{ channelId: string; samples: PingSample[] }>({ channelId: "", samples: [] });
  const pingSamples = pingHistory.channelId === activeVoiceChannelId ? pingHistory.samples : [];
  const voiceQuality = connectionQuality(pingSamples.at(-1));
  // Estado em camadas de cada RoomClient (servidor e ligação privada ficam montados ao mesmo tempo):
  // o dock só diz "Voz conectada" com a voz conectada E a presença confirmada pelo servidor.
  const [serverCallConnection, setServerCallConnection] = useState<CallConnectionState>(CALL_CONNECTION_IDLE);
  const [directCallConnection, setDirectCallConnection] = useState<CallConnectionState>(CALL_CONNECTION_IDLE);
  const callConnection = activeVoicePrivate ? directCallConnection : serverCallConnection;
  // Som de chamada conectada/caiu (ui-sounds.ts, callConnectionSound): só com uma chamada ativa — sair de propósito já toca "voice-leave".
  const voicePhaseRef = useRef(callConnection.voice.phase);
  useEffect(() => {
    const previous = voicePhaseRef.current;
    voicePhaseRef.current = callConnection.voice.phase;
    const sound = activeVoiceChannelId ? callConnectionSound(previous, callConnection.voice.phase, activeVoicePrivate) : null;
    if (sound) playUiSound(sound);
  }, [callConnection.voice.phase, activeVoiceChannelId, activeVoicePrivate]);
  const dockVoice = dockVoiceLabel(callConnection);
  const dockStreamBadge = screenBadge(callConnection);
  // Fora de "conectada", o tom do estado manda na cor; conectada, vale o ping de uma amostra medida já conectada.
  const lastPingSample = pingSamples.at(-1);
  const dockQuality = dockVoiceQuality(dockVoice.tone, lastPingSample && { status: lastPingSample.status, quality: voiceQuality });
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [soundboardTab, setSoundboardTab] = useState<"search" | "trending">("trending");
  const [soundboardQuery, setSoundboardQuery] = useState("");
  const [soundboardResults, setSoundboardResults] = useState<SoundboardSound[]>([]);
  const [soundboardTrending, setSoundboardTrending] = useState<SoundboardSound[] | null>(null); // null = ainda não carregou
  const [soundboardSearchLoading, setSoundboardSearchLoading] = useState(false);
  const [soundboardSearchError, setSoundboardSearchError] = useState("");
  const [soundboardTrendingError, setSoundboardTrendingError] = useState("");
  // Busca (≥ 2 caracteres) e "em alta" têm carregamento e erro próprios; o popover mostra os da aba em uso, derivados
  // aqui em vez de zerados por um efeito a cada troca de consulta.
  const soundboardSearching = soundboardQuery.trim().length >= 2;
  const soundboardWantsTrending = soundboardOpen && soundboardTab === "trending" && !soundboardSearching;
  const soundboardLoading = soundboardSearching ? soundboardSearchLoading : soundboardWantsTrending && soundboardTrending === null && !soundboardTrendingError;
  const soundboardError = soundboardSearching ? soundboardSearchError : soundboardTrendingError;
  const [soundboardJustPlayed, setSoundboardJustPlayed] = useState("");
  const [soundboardPrefs, setSoundboardPrefs] = useState<SoundboardPrefs>(readSoundboardPrefs);
  // Quem está tocando um som agora (anel azul na grade e na sidebar); cada id some sozinho no fim do som.
  const [soundboardPlayingIds, setSoundboardPlayingIds] = useState<string[]>([]);
  const soundboardPlayingTimersRef = useRef<Map<string, number>>(new Map());
  const [micTestActive, setMicTestActive] = useState(false);
  // O medidor do RoomClient guarda o onLocalVoiceActivity de quando o microfone abriu;
  // ler o estado do teste por ref evita que ele fique preso em "teste desligado".
  const micTestActiveRef = useRef(false);
  const [micListenEnabled, setMicListenEnabled] = useState(false);
  const micMonitorAudioRef = useRef<HTMLAudioElement | null>(null);
  const [localVoiceLevel, setLocalVoiceLevel] = useState(0);
  // Quem está falando DENTRO da minha chamada (eu inclusive), pelo áudio — vem do RoomClient (onSpeakingChange), só nas transições.
  const [speakingUserIds, setSpeakingUserIds] = useState<string[]>([]);
  const [microphones, setMicrophones] = useState<MicrophoneOption[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false); // só apresentação: lista de dispositivos de Configurações de voz
  const [selectedMicrophone, setSelectedMicrophone] = useState(readMicrophoneDevice);
  // Saída de áudio (alto-falante/fone), como o microfone: lista do enumerateDevices, escolha salva em localStorage e
  // aplicada com setSinkId em tudo que toca som (app/audio-output.ts). Sem setSinkId (Firefox/Safari) o seletor some.
  const [outputDevices, setOutputDevices] = useState<OutputDeviceOption[]>([]);
  const [selectedOutput, setSelectedOutput] = useState(() => { try { return localStorage.getItem(OUTPUT_DEVICE_STORAGE_KEY) ?? ""; } catch { return ""; } });
  // Grade da chamada (Configurações → Voz e vídeo): prioridade de fala desligada e participantes sem vídeo visíveis por padrão.
  const [callPrioritizeSpeakers, setCallPrioritizeSpeakers] = useState(() => { try { return localStorage.getItem(CALL_PRIORITIZE_SPEAKERS_KEY) === "1"; } catch { return false; } });
  const [callShowNonVideo, setCallShowNonVideo] = useState(() => { try { return localStorage.getItem(CALL_SHOW_NON_VIDEO_KEY) !== "0"; } catch { return true; } });
  // Relatório automático de transmissão ruim (ADR 0006): ligado por padrão, desligável em Voz e vídeo.
  const [qualityReports, setQualityReports] = useState(() => { try { return qualityReportsEnabled(localStorage.getItem(QUALITY_REPORT_STORAGE_KEY)); } catch { return true; } });
  const [outputSelectable] = useState(() => typeof window === "undefined" || supportsOutputSelection());
  // Supressores que este navegador roda (worklet exige AudioWorklet; GTCRN exige WASM SIMD) — os outros nem aparecem.
  const [suppressorOptions] = useState<NoiseSuppressor[]>(() => typeof window === "undefined" ? NOISE_SUPPRESSOR_ORDER : supportedSuppressors(detectSuppressorSupport()));
  // Medidor da sensibilidade manual (relatórios do gate, ~15/s) — só enquanto as configurações de voz estão abertas.
  const [gateMeter, setGateMeter] = useState<{ level: number } | null>(null);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [outputMuted, setOutputMuted] = useState(false);
  const [joinMicMuted, setJoinMicMuted] = useState(() => readJoinMuted().micMuted);
  const [joinOutputMuted, setJoinOutputMuted] = useState(() => readJoinMuted().outputMuted);
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => { try { return normalizeVoiceSettings(JSON.parse(localStorage.getItem("dispeak-voice-settings") ?? "null")); } catch { return { ...DEFAULT_VOICE_SETTINGS }; } });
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
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("voice");
  const [settingsMobileMenu, setSettingsMobileMenu] = useState(false);
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const settingsDirtyRef = useRef(false);
  const settingsApplyTimeoutRef = useRef<number | null>(null);
  const [profileDraft, setProfileDraft] = useState(() => profileDraftFrom(user));
  const profileDirty = profileDraftDirty(profileDraft, profileUser);
  const [serverDraft, setServerDraft] = useState<ServerDraft | null>(null);
  const [newServerDraft, setNewServerDraft] = useState<ServerDraft>(emptyServerDraft);
  const [creatingServer, setCreatingServer] = useState(false);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);
  const [profileUploading, setProfileUploading] = useState<ProfileAssetTarget | null>(null);
  const [imageCrop, setImageCrop] = useState<{ file: File; target: ProfileAssetTarget } | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(readThemeChoice);
  const systemPrefersDark = useSyncExternalStore(subscribeTheme, prefersDarkScheme, () => false);
  const theme: "light" | "dark" = themeChoice === "system" ? (systemPrefersDark ? "dark" : "light") : themeChoice;
  const appPreferences = useAppPreferences();
  const [channelListWidth, setChannelListWidth] = useState(() => readChannelListWidth(CHANNEL_LIST_WIDTH_KEY, CHANNEL_LIST_MIN_WIDTH, CHANNEL_LIST_MAX_WIDTH, CHANNEL_LIST_DEFAULT_WIDTH));
  const channelListWidthRef = useRef(channelListWidth);
  const userDockRef = useRef<HTMLElement>(null);
  const [userDockInset, setUserDockInset] = useState(USER_DOCK_MIN_INSET);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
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
    const fresh = previous ? overview.incoming.filter((request) => !previous.has(request.id)) : [];
    if (fresh.length) playUiSound("message");
    if (fresh.length && systemNotificationAllowed()) for (const request of fresh.slice(0, 3)) showSystemNotification(friendRequestNotificationContent(request), openFriendsHome);
    incomingRequestIdsRef.current = new Set(overview.incoming.map((request) => request.id));
    setSocial(overview);
  }

  function applyMentionNotifications(notifications: MentionNotification[]) {
    const unread = notifications.filter((item) => !item.readAt);
    const previous = unreadMentionIdsRef.current;
    const fresh = previous ? unread.filter((item) => !previous.has(item.id)) : [];
    if (fresh.length) playUiSound("mention");
    if (fresh.length && systemNotificationAllowed()) for (const item of fresh.slice(0, 3)) showSystemNotification(mentionNotificationContent(item, readAppPreferences().notificationPreview), () => void openMentionNotification(item));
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
    finally { setBooted(true); }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    /* espelha no <html> para que conteúdo portalizado (createPortal para document.body,
       ex.: o modal de sessão sincronizada em room-client.tsx) também fique dentro do
       escopo [data-theme] usado pelas variantes dark: do Tailwind */
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);
  useEffect(() => {
    /* Configurações → Acessibilidade → "Reduzir movimento": no <html> pelo mesmo motivo do tema (portais) */
    if (appPreferences.reduceMotion) document.documentElement.setAttribute("data-reduce-motion", "on");
    else document.documentElement.removeAttribute("data-reduce-motion");
    return () => document.documentElement.removeAttribute("data-reduce-motion");
  }, [appPreferences.reduceMotion]);
  /* Atalhos globais (Configurações → Atalhos de teclado; tabela em app-preferences.ts). Fase de captura: valem com o foco
     em campo de texto e antes dos handlers dos componentes. */
  const onGlobalShortcut = useEffectEvent((event: KeyboardEvent) => {
    const shortcut = matchShortcut(event);
    if (!shortcut) return;
    event.preventDefault();
    if (shortcut === "toggle-mic") toggleMicrophoneControl();
    else if (shortcut === "toggle-output") toggleOutputControl();
    else if (!settingsOpen) void openSettings(settingsSection, true);
  });
  useEffect(() => {
    if (!appPreferences.keyboardShortcuts) return;
    const onKeyDown = (event: KeyboardEvent) => onGlobalShortcut(event);
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [appPreferences.keyboardShortcuts]);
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
      localStorage.setItem("dispeak-sidebar-collapsed", next ? "1" : "0");
      return next;
    });
  }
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
      setDockMoreOpen(false);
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
      if (dockMoreOpen && !target.closest(".voice-more-menu, .voice-more-trigger")) setDockMoreOpen(false);
      if (connectionStatsOpen && !target.closest(".connection-stats-popover, .voice-network-trigger")) setConnectionStatsOpen(false);
      if (soundboardOpen && !target.closest(".soundboard-popover, .soundboard-trigger")) setSoundboardOpen(false);
      if (channelDrawerOpen && !target.closest(".channel-list, .channel-drawer-toggle")) setChannelDrawerOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") closeAllFloatingPanels(); };
    document.addEventListener("pointerdown", dismissFloatingPanels, true);
    document.addEventListener("keydown", dismissOnEscape);
    return () => { document.removeEventListener("pointerdown", dismissFloatingPanels, true); document.removeEventListener("keydown", dismissOnEscape); };
  }, [serverMenuOpen, notificationsOpen, ownProfileOpen, profileView, activityPopover, friendMenuFor, memberVolumeMenu, quickAudioMenu, dockMoreOpen, connectionStatsOpen, soundboardOpen, channelDrawerOpen]);
  useEffect(() => {
    const timers = soundboardPlayingTimersRef.current;
    return () => { timers.forEach((timer) => window.clearTimeout(timer)); timers.clear(); };
  }, []);
  /* Esc fecha modais não-destrutivos; confirmação de exclusão e ligação recebida ficam de fora de propósito. */
  useEscapeClose(dialog !== null && !imageCrop, () => { setDialog(null); setError(""); });
  useEscapeClose(Boolean(imageCrop), () => setImageCrop(null));
  useEscapeClose(peopleOpen, closePeopleModal);
  useEscapeClose(renameTarget !== null && !renaming, () => { setRenameTarget(null); setError(""); });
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
      navigator.sendBeacon(`${apiUrl()}/api/presence/leave?sessionId=${encodeURIComponent(sessionId)}`);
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
      void fetch(`${apiUrl()}/api/presence/leave?sessionId=${encodeURIComponent(sessionId)}`, { method: "POST", credentials: "include", keepalive: true, cache: "no-store" }).catch(() => undefined);
    };
  }, []);
  // function (não const) de propósito: fica hoisted no escopo do componente,
  // então o hub de tempo real abaixo (workspaceEventHandlersRef) e o efeito de
  // resync de reconexão podem referenciá-la mesmo definida mais adiante no arquivo.
  // Cadeia de promise em vez de await no corpo: o estado só muda no callback da
  // resposta, então o efeito de montagem não faz setState síncrono.
  function refreshCall(): Promise<void> {
    return api<{ call: PrivateCall | null }>("/api/private-calls/active", { cache: "no-store" }).then(async (result) => {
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
    }).catch(() => { /* mantém a chamada atual durante uma falha transitória */ });
  }
  useEffect(() => { void refreshCall(); }, []);
  /* `force`: mudança de cargo vale mesmo com a coluna fechada (a cor do nome também aparece no chat) */
  async function refreshMembers(force = false) {
    if ((!membersOpen && !force) || !server) return;
    try {
      const result = await api<{ members: ServerMember[]; roles?: ServerRole[] }>(`/api/servers/${server.id}/members`, { cache: "no-store" });
      setMembers(result.members);
      setServerRoles(result.roles ?? []);
    } catch { /* mantém o último estado durante falhas transitórias */ }
  }
  // Cadeia de promise (e não await + setState no corpo): o estado só muda no callback da resposta, então o efeito de
  // montagem que dispara esta função não faz setState síncrono (react-hooks/set-state-in-effect).
  function refreshMentions() {
    return api<{ notifications: MentionNotification[] }>("/api/notifications", { cache: "no-store" })
      .then((result) => applyMentionNotifications(result.notifications))
      .catch(() => { /* mantém as notificações atuais durante falhas transitórias */ });
  }
  useEffect(() => { void refreshMentions(); }, []);
  // Substitui o polling REST periódico (chamada privada a cada 1s, amizades/DMs
  // a cada 4s, membros do servidor a cada 4s quando o painel está aberto,
  // menções a cada 3s e presença de voz global a cada 3s — ver histórico de
  // commits) por UMA conexão WebSocket de sessão de usuário (não por sala; a
  // sala de voz continua com sua própria sinalização em RoomClient/VoiceSignaling.cs).
  // Ticket de curta duração via REST, igual ao padrão já usado pela sinalização
  // de voz — ver backend/Realtime/WorkspaceRealtime.cs. Sem retomada/linger de propósito:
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
    else if (type === "roles_changed") { if ((payload as { serverId?: string } | null)?.serverId === server?.id) void refreshMembers(true); }
    else if (type === "mention_changed") void refreshMentions();
    else if (type === "voice_roster_changed") applyVoiceRosterChange(payload);
    else if (type === "direct_message") applyDirectMessageEvent(payload);
    else if (type === "profile_changed") { const change = parseProfileChange(payload); if (change) applyProfileChange(change); }
    else if (type === "server_changed") applyServerChangeEvent(payload);
    else if (type === "channels_changed") void refreshChannels((payload as { serverId?: string } | null)?.serverId);
    else if (type === "server_removed") void dropServer((payload as { serverId?: string } | null)?.serverId);
  };
  // Alguém (ou eu, em outra aba) trocou nome, foto, banner, bio ou cor: corrige cada lugar em que a pessoa aparece (profile-sync.ts).
  function applyProfileChange(change: ProfileChange) {
    setSocial((current) => applyProfileToSocial(current, change));
    setDirectConversations((current) => applyProfileToDirect(current, change));
    setMembers((current) => applyProfileToMembers(current, change));
    setMentionNotifications((current) => applyProfileToMentions(current, change));
    setProfileView((current) => current && applyProfileToUser(current, change));
    setFriendSearchResult((current) => current?.id === change.userId ? { ...current, displayName: change.displayName, avatarUrl: change.avatarUrl, bio: change.bio, accentColor: change.accentColor } : current);
    setActivityPopover((current) => current?.userId === change.userId ? { ...current, displayName: change.displayName, avatarUrl: change.avatarUrl, accentColor: change.accentColor } : current);
    privateCallRef.current = applyProfileToCall(privateCallRef.current, change);
    setPrivateCall((current) => applyProfileToCall(current, change));
    if (applyProfileToVoiceRoster(voiceRosterStoreRef.current, change)) setVoiceMembers(deriveVisibleMembers(voiceRosterStoreRef.current));
    if (change.userId !== user.id) return;
    // Editor aberto sem alteração pendente acompanha; com rascunho em andamento, o que a pessoa digitou fica.
    if (!profileDirty) setProfileDraft(profileDraftFrom(applyProfileToUser(profileUser, change)));
    setProfileUser((current) => applyProfileToUser(current, change));
  }
  function applyServerChangeEvent(payload: unknown) {
    const change = parseServerChange(payload);
    if (!change) return;
    if (server?.id === change.serverId && serverDraft && !serverDraftDirty(serverDraft, server)) setServerDraft(serverDraftFrom(applyServerChange([server], change)[0]));
    setServers((current) => applyServerChange(current, change));
  }
  // Sala criada, renomeada ou removida por outra pessoa (ou por mim em outra aba).
  async function refreshChannels(changedServerId?: string) {
    if (!changedServerId) return;
    try {
      const list = await api<{ servers: Server[] }>("/api/servers", { cache: "no-store" });
      setServers((current) => applyServerChannels(current, list.servers, changedServerId));
    } catch { /* mantém a lista atual; o próximo aviso ou a reconexão corrige */ }
  }
  // Fui removido do servidor: sai da voz dele, tira da barra e avisa.
  async function dropServer(removedId?: string) {
    const removed = servers.find((item) => item.id === removedId);
    if (!removed) return;
    if (serverHasChannel(removed, activeVoiceChannelId)) await leaveVoice();
    setServers((current) => current.filter((item) => item.id !== removed.id));
    if (serverId === removed.id) {
      const next = serversAfterRemoval(servers, removed.id);
      setServerId(next.nextServerId);
      setChannelId(next.nextChannelId);
    }
    setNotice(`Você foi removido do servidor ${removed.name}.`);
  }
  // Avisos de perfil perdidos durante uma queda do hub (só no resync: ao vivo o dado chega pelo evento).
  async function refreshProfiles() {
    try {
      const [own, list] = await Promise.all([api<{ user: User }>("/api/profile", { cache: "no-store" }), api<{ servers: Server[] }>("/api/servers", { cache: "no-store" })]);
      const change = parseProfileChange({ ...own.user, userId: own.user.id });
      if (change) applyProfileChange(change);
      setServers((current) => applyServerChannels(applyServerSnapshot(current, list.servers), list.servers));
    } catch { /* mantém o último estado; o próximo aviso ou reconexão corrige */ }
  }
  // Mensagem direta nova (recebida ou enviada por mim, de qualquer aba): sobe a conversa na lista (direct-order.ts). Conversa
  // ainda desconhecida = lista desatualizada, recarrega. O som da conversa aberta fica com o RoomClient dela (polling).
  function applyDirectMessageEvent(payload: unknown) {
    const event = parseDirectMessageEvent(payload);
    if (!event) return;
    if (!directConversations.some((item) => item.id === event.conversationId)) { refreshSocialSilently(); }
    else setDirectConversations((current) => bumpDirectConversation(current, event.conversationId, event.createdAt));
    if (event.userId !== user.id && event.conversationId !== directId) playUiSound("message-direct");
  }
  workspaceEventHandlersRef.current.resyncAll = async () => {
    // O snapshot REST abaixo é a nova base: revisões de antes da queda (talvez de
    // outro processo do backend) não podem descartar os próximos eventos push.
    resetRevisions(voiceRosterRevisionRef.current);
    await Promise.all([refreshCall(), refreshSocial().catch(() => undefined), refreshMembers(true), refreshMentions(), refreshVoiceRoster(), refreshProfiles()]);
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
        const webSocketBase = apiUrl().replace(/^http:/, "ws:").replace(/^https:/, "wss:");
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
          // A primeira conexão da montagem não precisa do resync completo: load() e os
          // efeitos de fetch inicial de cada fatia já cobrem isso. Só a presença é
          // relida: quem entrou entre aquele GET e este socket ficaria "Offline".
          if (everConnected) void workspaceEventHandlersRef.current.resyncAll();
          else for (const slice of ["social_changed", "members_changed"]) workspaceEventHandlersRef.current.handle(slice, null);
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
    if (sound === "call-ring" && systemNotificationAllowed()) showSystemNotification(incomingCallNotificationContent(privateCall));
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
      const endpoint = `${apiUrl()}/api/private-calls/${privateCall.id}/end`;
      if (!navigator.sendBeacon(endpoint, new Blob([], { type: "text/plain" })))
        void fetch(endpoint, { method: "POST", credentials: "include", keepalive: true, cache: "no-store" });
    };
    window.addEventListener("pagehide", endOnPageHide);
    return () => window.removeEventListener("pagehide", endOnPageHide);
  }, [privateCall?.id]);
  // As preferências de voz já entram no useState (local-preferences.ts); aqui só fica a correção persistida da regra
  // "som mudo implica microfone mudo" para quem salvou os dois flags antes dela existir.
  useEffect(() => {
    if (readJoinMuted().outputMuted) localStorage.setItem(JOIN_MIC_MUTED_KEY, "1");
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
    const data = payload as { kind?: string; member?: VoiceMember; revision?: number; rosterEpoch?: string } | null;
    if (!data?.member) return;
    const channelId = data.member.channelId;
    // Segunda linha de defesa contra evento fora de ordem — a entrega em si
    // já é ordenada por um único consumidor no backend (VoiceRosterBridge).
    // A revisão só se compara dentro da mesma época (processo do backend): depois de um deploy a numeração recomeça.
    const epoch = typeof data.rosterEpoch === "string" && data.rosterEpoch ? data.rosterEpoch : undefined;
    if (isStaleRevision(voiceRosterRevisionRef.current, channelId, data.revision, epoch)) return;
    recordAppliedRevision(voiceRosterRevisionRef.current, channelId, data.revision, epoch);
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
      // RT-01: só a sessão de voz DESTA aba sai — outra aba/dispositivo na mesma conta continua.
      const sessionId = roomRef.current?.getVoiceSessionId() ?? directRoomRef.current?.getVoiceSessionId();
      const endpoint = `${apiUrl()}${voicePresenceLeavePath(sessionId, "/api/voice/presence/leave")}`;
      if (!navigator.sendBeacon(endpoint, new Blob([], { type: "text/plain" })))
        void fetch(endpoint, { method: "POST", credentials: "include", keepalive: true, cache: "no-store" });
    };
    window.addEventListener("pagehide", leaveOnPageHide);
    return () => window.removeEventListener("pagehide", leaveOnPageHide);
  }, [activeVoiceChannelId]);
  const server = servers.find((item) => item.id === serverId) ?? null;
  const channel = server?.channels.find((item) => item.id === channelId) ?? server?.channels[0] ?? null;
  const direct = directConversations.find((item) => item.id === directId) ?? null;
  // conversa com mensagem mais recente primeiro (direct-order.ts), reordenada ao vivo pelo evento direct_message
  // A conversa não traz presença: ela vem da lista de amigos, atualizada pelo mesmo social_changed.
  const friendPresence = (userId: string): PresenceStatus => social.friends.find((friend) => friend.id === userId)?.presenceStatus ?? "invisible";
  const orderedDirectConversations = sortDirectConversations(directConversations);
  const directChannel: Channel | null = direct ? { id: direct.id, serverId: "direct", name: direct.otherDisplayName, kind: "text", createdBy: user.id, createdAt: direct.createdAt } : null;
  // O RoomClient do servidor continua montado (escondido) fora da sala de voz para a chamada não
  // cair. Sair da sala de voz assistindo algo leva a fonte para o miniplayer flutuante (visível, com
  // mudo e fechar); sem nada assistido o palco fecha, e o áudio da transmissão nunca toca escondido.
  const viewingServerVoiceChannel = workspaceMode === "servers" && channel?.kind === "voice";
  useEffect(() => {
    if (viewingServerVoiceChannel) roomRef.current?.restoreCallView();
    else roomRef.current?.minimizeCallView();
  }, [viewingServerVoiceChannel]);
  // Chamada de servidor e ligação privada nunca coexistem (mesmo mecanismo
  // de activeVoiceChannelId pros dois), mas cada uma vive num RoomClient
  // fisicamente diferente — servidor e "amigos" ficam montados ao mesmo
  // tempo (ver community-content mais abaixo) só pra chamada não cair
  // quando o usuário troca de aba. Os controles do rodapé (mutar, sair da
  // chamada etc.) sempre agem em quem estiver com a chamada de verdade.
  const activeRoomRef = activeVoicePrivate ? directRoomRef : roomRef;
  // Histórico do ping da chamada (gráfico do popover): amostra a cada 5 s
  // enquanto houver voz conectada, para o gráfico já abrir com os últimos
  // minutos; com o popover aberto, a cada 2 s. Zera ao trocar de chamada.
  useEffect(() => {
    if (!activeVoiceChannelId) return;
    let active = true;
    const refresh = async () => {
      if (connectionStatsOpen) setConnectionStatsLoading((current) => current || !connectionStats);
      const stats = await activeRoomRef.current?.getConnectionStats().catch(() => null);
      if (!active) return;
      const at = Date.now();
      const sample = { at, latencyMs: stats?.latencyMs ?? null, packetLossPercent: stats?.packetLossPercent ?? null, status: stats?.status ?? null };
      setPingHistory((current) => ({ channelId: activeVoiceChannelId, samples: [...(current.channelId === activeVoiceChannelId ? current.samples.filter((item) => item.at > at - PING_HISTORY_MS) : []), sample] }));
      if (!connectionStatsOpen) return;
      setConnectionStats(stats ?? null);
      setConnectionStatsLoading(false);
    };
    void refresh();
    const interval = window.setInterval(refresh, connectionStatsOpen ? 2000 : 5000);
    return () => { active = false; window.clearInterval(interval); };
    // a fase da voz entra nas dependências para medir de novo assim que conecta (ou cai), sem esperar o próximo ciclo
  }, [connectionStatsOpen, activeVoiceChannelId, activeVoicePrivate, callConnection.voice.phase]);
  const toggleConnectionStats = () => { setQuickAudioMenu(""); setConnectionStatsOpen((current) => { const next = !current; if (next) { setConnectionStats(null); setConnectionStatsLoading(true); } return next; }); };
  useEffect(() => { micTestActiveRef.current = micTestActive; }, [micTestActive]);
  // Sair do menu do microfone encerra o teste. Ajuste de estado durante o render quando o menu muda (padrão "ajustar
  // estado quando um valor muda" da documentação do React): sem efeito, sem o render extra de um setState pós-commit.
  const [micTestMenu, setMicTestMenu] = useState(quickAudioMenu);
  if (micTestMenu !== quickAudioMenu) {
    setMicTestMenu(quickAudioMenu);
    if (quickAudioMenu !== "mic") { setMicTestActive(false); setMicListenEnabled(false); setLocalVoiceLevel(0); }
  }
  // Mesmo padrão de debounce + AbortController do GIF search (app/room-client.tsx) — troca de endpoint pro soundboard MyInstants.
  useEffect(() => {
    const query = soundboardQuery.trim();
    if (!soundboardOpen || query.length < 2) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setSoundboardSearchLoading(true);
      setSoundboardSearchError("");
      try {
        const result = await api<{ results: SoundboardSound[] }>(`/api/myinstants/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        setSoundboardResults(result.results);
      } catch (caught) {
        if (!(caught instanceof DOMException && caught.name === "AbortError")) setSoundboardSearchError(caught instanceof Error ? caught.message : "Não foi possível buscar sons.");
      } finally {
        if (!controller.signal.aborted) setSoundboardSearchLoading(false);
      }
    }, 350);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [soundboardOpen, soundboardQuery]);
  useEffect(() => {
    if (!soundboardWantsTrending || soundboardTrending !== null) return;
    const controller = new AbortController();
    api<{ results: SoundboardSound[] }>("/api/myinstants/trending", { signal: controller.signal })
      .then((result) => { setSoundboardTrending(result.results); setSoundboardTrendingError(""); })
      .catch((caught) => { if (!(caught instanceof DOMException && caught.name === "AbortError")) setSoundboardTrendingError(caught instanceof Error ? caught.message : "Não foi possível carregar os sons em alta."); });
    return () => controller.abort();
  }, [soundboardWantsTrending, soundboardTrending]);
  // Consulta curta volta para "em alta": os resultados da busca anterior saem na hora (antes era um efeito).
  function changeSoundboardQuery(next: string) {
    setSoundboardQuery(next);
    if (next.trim().length < 2) setSoundboardResults([]);
  }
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
    void applyOutputToElement(audio);
    audio.srcObject = stream;
    if (stream) void audio.play().catch(() => undefined);
    return () => { audio.pause(); audio.srcObject = null; };
  }, [micTestActive, micListenEnabled, activeVoiceChannelId, voiceSettings.processingMode, voiceSettings.suppressor, activeRoomRef]);
  // A escolha de saída vale para todo o app: vozes, transmissão, sessão, soundboard e sons da interface
  // (cada dono reaplica em onOutputDeviceChange) e o retorno do teste do microfone daqui.
  useEffect(() => {
    setOutputDeviceId(selectedOutput);
    void applyOutputToElement(micMonitorAudioRef.current, selectedOutput);
  }, [selectedOutput, quickAudioMenu]);
  // Plugar/desplugar fone: a lista de saídas acompanha, e uma saída escolhida que sumiu volta para a padrão com aviso.
  const handleOutputDevicesChanged = useEffectEvent(() => { void refreshOutputDevices().catch(() => undefined); });
  useEffect(() => {
    const devices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
    if (!devices?.addEventListener) return;
    let active = true;
    const onChange = () => { if (active) handleOutputDevicesChanged(); };
    devices.addEventListener("devicechange", onChange);
    return () => { active = false; devices.removeEventListener("devicechange", onChange); };
  }, []);
  useEffect(() => { if (quickAudioMenu === "output") handleOutputDevicesChanged(); }, [quickAudioMenu]);
  // Cada pedido é um objeto novo (setPendingVoiceJoin({...})); a ref marca qual já foi atendido, então o mesmo pedido
  // nunca entra duas vezes e o efeito não precisa zerar o estado (antes: setPendingVoiceJoin(null) aqui, um render a mais).
  const consumedVoiceJoinRef = useRef<typeof pendingVoiceJoin>(null);
  useEffect(() => {
    if (!pendingVoiceJoin || consumedVoiceJoinRef.current === pendingVoiceJoin || !channel || channel.id !== pendingVoiceJoin.channelId || channel.kind !== "voice") return;
    const pending = pendingVoiceJoin;
    consumedVoiceJoinRef.current = pending;
    // O player abre já em "Conectando…" ANTES de entrar na voz (antes o pedido
    // só saía depois do microfone, do registro e da sinalização — e se o
    // desmonte da malha antiga rodasse depois dele, sumia sem abrir nada).
    if (pending.watch) roomRef.current?.watchLive(pending.watch.userId, pending.watch.kind);
    void enterVoice(channel).then((joined) => { if (!joined && pending.watch) roomRef.current?.cancelLiveWatch(); });
  }, [pendingVoiceJoin, channel]);
  useEffect(() => {
    const bridge = ensureConcordDesktopBridge();
    if (!bridge) return;
    if (server) bridge.reportServerContext(server.name, server.iconUrl ? profileMediaUrl(server.iconUrl) : null);
    else if (direct) bridge.reportServerContext(direct.otherDisplayName, direct.otherAvatarUrl ? profileMediaUrl(direct.otherAvatarUrl) : null);
    else bridge.reportServerContext("Dispeak", null);
  }, [server, direct]);
  // O app desktop só reinicia para instalar atualização quando sabe que não há chamada.
  useEffect(() => { ensureConcordDesktopBridge()?.reportCallState?.(Boolean(activeVoiceChannelId)); }, [activeVoiceChannelId]);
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
    const voiceHere = voiceMembers.filter((member) => channelIds.has(member.channelId));
    const membersInVoice = voiceHere.length;
    const people = (list: typeof voiceHere) => [...new Map(list.map((member) => [member.userId, { userId: member.userId, displayName: member.displayName, avatarUrl: member.avatarUrl, accentColor: member.accentColor } satisfies ServerRailPerson])).values()];
    return { server: item, inVoice: people(voiceHere), sharingScreen: people(voiceHere.filter((member) => member.screenSharing)), pending: unread.length, preview: unread[0] ? `#${unread[0].sourceName}: ${unread[0].body}` : membersInVoice ? `${membersInVoice} pessoa${membersInVoice === 1 ? "" : "s"} em voz` : "Tudo lido" };
  }), [servers, mentionNotifications, voiceMembers]);
  function previewServerCounts(id: string) {
    const fetchedAt = serverCountsFetchedAtRef.current.get(id);
    if (fetchedAt !== undefined && Date.now() - fetchedAt < 30_000) return;
    serverCountsFetchedAtRef.current.set(id, Date.now());
    api<{ counts: ServerRailCounts }>(`/api/servers/${id}/counts`, { cache: "no-store" })
      .then((result) => setServerCounts((current) => ({ ...current, [id]: result.counts })))
      .catch(() => { serverCountsFetchedAtRef.current.delete(id); /* só o cartão de hover: falhou, mostra o esqueleto e tenta no próximo hover */ });
  }
  const canManageServer = Boolean(server && (server.ownerId === user.id || user.role === "admin"));
  const serverKey = server?.id ?? "";
  // A lista de membros também alimenta os avatares do chat, então carrega a cada troca de servidor (uma chamada, não polling).
  useEffect(() => {
    if (!serverKey) return;
    let active = true;
    api<{ members: ServerMember[]; roles?: ServerRole[] }>(`/api/servers/${serverKey}/members`, { cache: "no-store" })
      .then((result) => { if (active) { setMembers(result.members); setServerRoles(result.roles ?? []); } })
      .catch(() => undefined)
      .finally(() => { if (active) setMembersLoading(false); });
    return () => { active = false; };
  }, [serverKey]);
  // Linha de atividade da lista de membros (o Concord não tem status personalizado): sala de voz deste servidor, transmitindo ou não.
  const memberVoiceActivity = useMemo(() => {
    const channels = new Map(server?.channels.filter((item) => item.kind === "voice").map((item) => [item.id, item.name] as const) ?? []);
    const activity = new Map<string, string>();
    for (const member of voiceMembers) { const name = channels.get(member.channelId); if (name !== undefined) activity.set(member.userId, member.screenSharing ? `Transmitindo em ${name}` : `Em ${name}`); }
    return activity;
  }, [voiceMembers, server]);
  const authorDirectory = useMemo(() => {
    const directory = new Map<string, { avatarUrl?: string | null; accentColor?: string; roleColor?: string | null }>();
    for (const friend of social.friends) directory.set(friend.id, { avatarUrl: friend.avatarUrl, accentColor: friend.accentColor });
    for (const member of members) directory.set(member.id, { avatarUrl: member.avatarUrl, accentColor: member.accentColor, roleColor: memberRoleColor(member, serverRoles) });
    for (const item of directConversations) if (!directory.has(item.otherUserId)) directory.set(item.otherUserId, { avatarUrl: item.otherAvatarUrl, accentColor: item.accentColor });
    directory.set(profileUser.id, { avatarUrl: profileUser.avatarUrl, accentColor: profileUser.accentColor, roleColor: directory.get(profileUser.id)?.roleColor });
    return directory;
  }, [members, serverRoles, social.friends, directConversations, profileUser]);
  // A conversa privada não tem cargo: o mesmo diretório sem a cor do servidor aberto.
  const directAuthorDirectory = useMemo(() => new Map([...authorDirectory].map(([id, entry]) => [id, { avatarUrl: entry.avatarUrl, accentColor: entry.accentColor }] as const)), [authorDirectory]);
  const friendsFilterNormalized = friendsFilter.trim().toLocaleLowerCase("pt-BR");
  const matchesFriendsFilter = (person: { displayName: string; username: string }) => !friendsFilterNormalized || person.displayName.toLocaleLowerCase("pt-BR").includes(friendsFilterNormalized) || person.username.toLocaleLowerCase("pt-BR").includes(friendsFilterNormalized);
  // "Disponível" reaproveita o rótulo já usado por PRESENCE_LABELS.online — o Concord não
  // tem conceito de "offline": todo amigo listado tem uma conta com sessão possível, e
  // quem não quer aparecer usa o status "invisible" (Aparecer offline), não desconecta de fato.
  const friendsHubList = (friendsTab === "online" ? social.friends.filter((friend) => friend.presenceStatus === "online") : social.friends).filter(matchesFriendsFilter);
  const friendsHubIncoming = social.incoming.filter(matchesFriendsFilter);
  const friendsHubOutgoing = social.outgoing.filter(matchesFriendsFilter);
  const voiceChannelLookup = useMemo(() => new Map(servers.flatMap((item) => item.channels.filter((entry) => entry.kind === "voice").map((entry) => [entry.id, { channel: entry, server: item }] as const))), [servers]);
  // Tempo DA CHAMADA por sala ocupada (ver callStartedAtByChannel) — o tique de 1s é único e compartilhado (CallTimer).
  const callStartsByChannel = useMemo(() => callStartedAtByChannel(voiceMembers), [voiceMembers]);
  const activeFriends = useMemo(() => social.friends.map((friend) => {
    const voice = voiceMembers.find((member) => member.userId === friend.id);
    const voiceRoom = voice ? voiceChannelLookup.get(voice.channelId) : undefined;
    if (voiceRoom) return { friend, detail: `em uma sala de voz · ${voiceRoom.channel.name} (${voiceRoom.server.name})`, room: voiceRoom, streaming: Boolean(voice?.screenSharing) };
    if (privateCall && privateCall.status === "accepted" && (privateCall.callerId === friend.id || privateCall.calleeId === friend.id)) return { friend, detail: "em ligação com você", room: null, streaming: false };
    return null;
  }).filter((item) => item !== null) as { friend: FriendSummary; detail: string; room: { channel: Channel; server: Server } | null; streaming: boolean }[], [social.friends, voiceMembers, voiceChannelLookup, privateCall]);
  const friendActivity = useMemo(() => new Map(activeFriends.map((item) => [item.friend.id, item.room ? `${item.streaming ? "Transmitindo em" : "Em"} ${item.room.channel.name}` : "Em ligação com você"] as const)), [activeFriends]);

  function openCreateServer() { setServerMenuOpen(false); setError(""); setNewServerDraft(emptyServerDraft()); setDialog("server"); }

  // O perfil inteiro vai junto na criação (o backend grava na mesma transação).
  async function createServer() {
    if (creatingServer) return;
    setError(""); setCreatingServer(true);
    try {
      const result = await api<{ server: Server }>("/api/servers", { method: "POST", body: JSON.stringify(newServerDraft) });
      setServers((current) => [...current, result.server]); setServerId(result.server.id); setChannelId(result.server.channels[0]?.id ?? ""); setDialog(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Falha ao criar servidor."); }
    finally { setCreatingServer(false); }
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

  async function renameChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renameTarget || renaming) return;
    setRenaming(true); setError("");
    try {
      const result = await api<{ channel: Channel }>(`/api/channels/${renameTarget.id}`, { method: "PATCH", body: JSON.stringify({ name: String(new FormData(event.currentTarget).get("name") ?? "") }) });
      setServers((current) => current.map((item) => item.id === result.channel.serverId ? { ...item, channels: item.channels.map((other) => other.id === result.channel.id ? result.channel : other) } : item));
      setRenameTarget(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível renomear a sala."); }
    finally { setRenaming(false); }
  }

  async function markAllMentionsRead() {
    try {
      await api<void>("/api/notifications/read-all", { method: "POST" });
      const readAt = new Date().toISOString();
      unreadMentionIdsRef.current?.clear();
      setMentionNotifications((current) => current.map((item) => item.readAt ? item : { ...item, readAt }));
    } catch (caught) { setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível marcar as menções como lidas." }); }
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
      if (deleteTarget.kind === "server" || deleteTarget.kind === "leave-server") {
        if (serverHasChannel(servers.find((item) => item.id === deleteTarget.id), activeVoiceChannelId)) await leaveVoice();
        if (deleteTarget.kind === "server") await api<void>(`/api/servers/${deleteTarget.id}`, { method: "DELETE" });
        else await api<void>(`/api/servers/${deleteTarget.id}/leave`, { method: "POST" });
        const next = serversAfterRemoval(servers, deleteTarget.id);
        setServers(next.remaining);
        setServerId(next.nextServerId);
        setChannelId(next.nextChannelId);
        if (deleteTarget.kind === "leave-server") setNotice(`Você saiu de ${deleteTarget.name}.`);
      } else if (deleteTarget.kind === "channel") {
        if (activeVoiceChannelId === deleteTarget.id) await leaveVoice();
        await api<void>(`/api/channels/${deleteTarget.id}`, { method: "DELETE" });
        const currentServer = servers.find((item) => item.id === deleteTarget.serverId);
        const remainingChannels = currentServer?.channels.filter((item) => item.id !== deleteTarget.id) ?? [];
        setServers((current) => current.map((item) => item.id === deleteTarget.serverId ? { ...item, channels: remainingChannels } : item));
        if (channelId === deleteTarget.id) setChannelId(remainingChannels[0]?.id ?? "");
      } else if (deleteTarget.kind === "member") {
        await api<void>(`/api/servers/${deleteTarget.serverId}/members/${deleteTarget.id}`, { method: "DELETE" });
        setMembers((current) => current.filter((item) => item.id !== deleteTarget.id));
        setProfileView(null);
        setProfileAnchor(null);
        setNotice(`${deleteTarget.name} não faz mais parte do servidor.`);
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
        await api(voicePresenceLeavePath(roomRef.current?.getVoiceSessionId() ?? null), { method: "DELETE" }).catch(() => undefined);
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

  async function refreshOutputDevices() {
    if (!outputSelectable || !navigator.mediaDevices?.enumerateDevices) return;
    const options = outputDeviceOptions(await navigator.mediaDevices.enumerateDevices());
    setOutputDevices(options);
    const { missing } = resolveOutputDevice(selectedOutput, options);
    if (!missing) return;
    changeOutputDevice("");
    setNotice({ kind: "warning", title: "O dispositivo de saída escolhido não está mais disponível.", description: "Usando a saída padrão do sistema." });
  }

  function changeOutputDevice(deviceId: string) {
    setSelectedOutput(deviceId);
    try { localStorage.setItem(OUTPUT_DEVICE_STORAGE_KEY, deviceId); } catch { /* armazenamento bloqueado: vale só nesta aba */ }
  }

  async function refreshMicrophones() {
    const devices = (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === "audioinput")
      .map((device, index) => ({ deviceId: device.deviceId, label: device.label || `Microfone ${index + 1}` }));
    setMicrophones(devices);
    void refreshOutputDevices().catch(() => undefined);
    const preferred = devices.some((device) => device.deviceId === selectedMicrophone) ? selectedMicrophone : devices[0]?.deviceId ?? "";
    setSelectedMicrophone(preferred);
    if (preferred) localStorage.setItem("dispeak-microphone-device", preferred);
    return preferred;
  }

  /* `menu`: no celular a camada abre na lista de seções (engrenagem do painel); com seção pedida, direto nela */
  async function openSettings(section: SettingsSection = "voice", menu = false) {
    setError("");
    setSettingsSection(section);
    setSettingsMobileMenu(menu);
    settingsDirtyRef.current = false;
    setSettingsDraft({ ...voiceSettings });
    setSettingsOpen(true);
    setDevicesLoading(true);
    await refreshMicrophones().catch(() => undefined);
    setDevicesLoading(false);
  }

  function patchVoiceDraft(patch: Partial<VoiceSettings>) { settingsDirtyRef.current = true; setSettingsDraft((current) => current ? { ...current, ...patch } : current); }

  /* o editor de perfil é uma camada própria: abre sozinho (popover do perfil) ou por cima das configurações; só fecha sem rascunho pendente */
  function openProfileEditor() { setError(""); setProfileDraft(profileDraftFrom(profileUser)); setProfileEditorOpen(true); }
  function closeProfileEditor() { setProfileEditorOpen(false); setError(""); }
  function resetProfileDraft() { setProfileDraft(profileDraftFrom(profileUser)); setError(""); }

  async function saveProfile() {
    if (profileDraft.displayName.trim().length < 2) { setError("O nome de exibição precisa ter pelo menos 2 caracteres."); return; }
    setProfileSaving(true); setError("");
    try { const result = await api<{ user: User }>("/api/profile", { method: "PATCH", body: JSON.stringify(profileDraft) }); setProfileUser(result.user); setProfileDraft(profileDraftFrom(result.user)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível salvar o perfil."); }
    finally { setProfileSaving(false); }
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
      else if (target === "server-banner") setServerDraft((current) => current ? { ...current, bannerUrl: result.media.url } : current);
      else if (target === "new-server-icon") setNewServerDraft((current) => ({ ...current, iconUrl: result.media.url }));
      else setNewServerDraft((current) => ({ ...current, bannerUrl: result.media.url }));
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
      setVoiceSettings(settingsDraft);
      localStorage.setItem("dispeak-voice-settings", JSON.stringify(settingsDraft));
      if (selectedMicrophone) localStorage.setItem("dispeak-microphone-device", selectedMicrophone);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Falha ao salvar configurações.");
    } finally { setSettingsSaving(false); }
  }
  useEffect(() => {
    if (!settingsOpen || !settingsDirtyRef.current) return;
    if (settingsApplyTimeoutRef.current) window.clearTimeout(settingsApplyTimeoutRef.current);
    settingsApplyTimeoutRef.current = window.setTimeout(() => { void applySettings(); }, 600);
    return () => { if (settingsApplyTimeoutRef.current) window.clearTimeout(settingsApplyTimeoutRef.current); };
  }, [settingsOpen, settingsDraft, selectedMicrophone]);
  // Medidor da sensibilidade manual: o último relatório do gate (~15/s), no mesmo eixo do controle.
  // Só com as configurações de voz abertas, sensibilidade manual e microfone aberto numa chamada.
  const gateMeterActive = settingsOpen && settingsSection === "voice" && Boolean(activeVoiceChannelId) && settingsDraft?.autoSensitivity === false && settingsDraft.processingMode !== "studio";
  useEffect(() => {
    if (!gateMeterActive) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (!active) return;
      const level = activeRoomRef.current?.getVoiceGateLevel() ?? null;
      setGateMeter(level ? { level: gateThresholdToSensitivity(level.rms) } : null);
    }, 66);
    return () => { active = false; window.clearInterval(timer); setGateMeter(null); };
  }, [gateMeterActive, activeRoomRef]);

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

  function openServerSettings() {
    if (!server) return;
    setError("");
    setServerDraft(serverDraftFrom(server));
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
      const result = await api<{ members: ServerMember[]; roles?: ServerRole[] }>(`/api/servers/${server.id}/members`);
      setMembers(result.members);
      setServerRoles(result.roles ?? []);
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

  /* salvar mantém a camada aberta (como na referência): o rascunho renasce do que o backend devolveu e a barra some */
  async function saveServerProfile() {
    if (!server || !serverDraft || settingsSaving) return;
    if (serverDraft.name.trim().length < 2) { setError("O nome do servidor precisa ter pelo menos 2 caracteres."); return; }
    setSettingsSaving(true); setError("");
    try {
      const result = await api<{ server: Server }>(`/api/servers/${server.id}`, { method: "PATCH", body: JSON.stringify(serverDraft) });
      setServers((current) => current.map((item) => item.id === server.id ? { ...item, ...result.server, channels: item.channels } : item));
      setServerDraft(serverDraftFrom({ ...server, ...result.server }));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível salvar o perfil do servidor."); }
    finally { setSettingsSaving(false); }
  }

  /* atribuir/tirar cargo pelo cartão de perfil: otimista na lista local; o "roles_changed" do hub reconcilia com o backend */
  async function changeMemberRole(memberId: string, roleId: string, assign: boolean) {
    if (!server || roleAssignBusy) return;
    const previous = members;
    setRoleAssignBusy(true); setError("");
    setMembers((current) => current.map((member) => member.id !== memberId ? member : { ...member, roleIds: assign ? [...new Set([...(member.roleIds ?? []), roleId])] : (member.roleIds ?? []).filter((id) => id !== roleId) }));
    try { await api<void>(`/api/servers/${server.id}/members/${memberId}/roles/${roleId}`, { method: assign ? "PUT" : "DELETE" }); }
    catch (caught) { setMembers(previous); setNotice({ kind: "error", title: caught instanceof Error ? caught.message : "Não foi possível alterar o cargo." }); }
    finally { setRoleAssignBusy(false); }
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

  /* aba "Adicionar amigo": um passo só — busca o @nome e, se ainda não há relação, já manda o pedido */
  async function submitAddFriend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = friendSearch.trim();
    setFriendSearchError(""); setFriendSearchResult(null);
    if (name.replace(/^@/, "").length < 3) { setFriendSearchStatus("missing"); setFriendSearchError("Digite o @nome exato do usuário."); return; }
    setFriendSearchStatus("loading");
    try {
      const result = await api<{ user: UserSearchResult }>(`/api/users/search?q=${encodeURIComponent(name)}`, { cache: "no-store" });
      if (result.user.relationship === "none") { await api("/api/friends/requests", { method: "POST", body: JSON.stringify({ userId: result.user.id }) }); refreshSocialSilently(); }
      setFriendSearchResult(result.user.relationship === "none" ? { ...result.user, relationship: "outgoing" } : result.user);
      setFriendSearchStatus("found");
    } catch (caught) { setFriendSearchStatus("missing"); setFriendSearchError(caught instanceof Error ? caught.message : "Usuário não encontrado."); }
  }

  /* "Iniciar chamada de voz" do menu de um amigo: abre (ou reaproveita) a conversa privada e liga */
  async function callFriend(friend: FriendSummary) {
    setFriendMenuFor("");
    if (privateCall) { setNotice("Você já está em uma ligação privada."); return; }
    try {
      const result = await api<{ conversation: DirectConversation }>("/api/direct", { method: "POST", body: JSON.stringify({ userId: friend.id }) });
      setDirectConversations((current) => [...current.filter((item) => item.id !== result.conversation.id), result.conversation]);
      await startPrivateCall(result.conversation);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível iniciar a ligação."); }
  }

  /* "Entrar" de um cartão do "Ativo agora": vai para o servidor e entra na sala de voz do amigo (mesmo caminho do convite com sala) */
  async function joinFriendRoom(room: { channel: Channel; server: Server }) {
    if (activeVoiceChannelId === room.channel.id && !activeVoicePrivate) { focusActiveVoice(); return; }
    if (activeVoiceChannelId) await leaveVoice();
    setWorkspaceMode("servers"); setServerId(room.server.id); setChannelId(room.channel.id); setDirectId("");
    setPendingVoiceJoin({ serverId: room.server.id, channelId: room.channel.id });
  }

  /* "⋯" de um quadradinho da grade da chamada: o mesmo menu de volume por pessoa do clique direito na sidebar */
  function openParticipantMenu(userId: string, displayName: string, anchor: { left: number; right: number; top: number; bottom: number }) {
    if (userId === user.id) return;
    const width = 176, height = 64;
    setMemberVolumeMenu({ userId, displayName, left: Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8)), top: Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - height - 8)) });
  }

  async function openProfile(userId: string, anchor?: { left: number; right: number; top: number; bottom: number }) {
    setError("");
    const activeTrigger = document.activeElement instanceof HTMLElement
      ? document.activeElement.getBoundingClientRect()
      : null;
    const resolvedAnchor = anchor ?? activeTrigger;
    if (resolvedAnchor) {
      const width = Math.min(305, window.innerWidth - 20);
      const height = 435;
      setProfileAnchor({
        left: Math.max(10, Math.min(resolvedAnchor.left, window.innerWidth - width - 10)),
        top: Math.max(10, resolvedAnchor.bottom + height > window.innerHeight ? resolvedAnchor.top - height - 8 : resolvedAnchor.bottom + 8),
      });
    } else {
      setProfileAnchor(null);
    }
    setProfileOpening(true);
    try {
      const result = await api<{ user: User }>(`/api/profiles/${userId}`, { cache: "no-store" });
      setProfileView(result.user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível abrir este perfil.");
    } finally { setProfileOpening(false); }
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
    // Sem aviso aqui: o próprio player abre em "Conectando…" (room-client/live-watch.ts).
    setPendingVoiceJoin({ serverId: targetServer.id, channelId: target.id, watch: { userId: activity.userId, kind } });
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

  async function enterVoice(target: Channel): Promise<boolean> {
    if (!activeVoicePrivate && activeVoiceChannelId === target.id) {
      selectVoiceChat(target);
      roomRef.current?.showCallGrid();
      return true;
    }
    primeUiSounds();
    const preferredMicrophone = await refreshMicrophones().catch(() => selectedMicrophone);
    if (!await roomRef.current?.prepareMicrophone(preferredMicrophone || undefined)) return false;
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
      roomRef.current?.showCallGrid();
      playUiSound("voice-enter");
      return true;
    }
    roomRef.current?.leaveVoice();
    return false;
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
    // Lido antes de sair: a saída da presença remove só a sessão desta aba (RT-01).
    const voiceSessionId = activeRoomRef.current?.getVoiceSessionId() ?? null;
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
    await api(voicePresenceLeavePath(voiceSessionId), { method: "DELETE" }).catch(() => undefined);
  }

  function selectText(target: Channel) {
    // A sala de texto aparece no lugar da grade/do player da chamada (o que estava assistindo vai para o miniplayer).
    roomRef.current?.minimizeCallView();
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
    if (target.id !== serverId) { setMembers([]); setServerRoles([]); setMembersLoading(true); }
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
    const member: VoiceMember = { ...rawMember, screenSharing: rawMember.screenSharing ?? previousForSession?.screenSharing, syncSession: rawMember.syncSession ?? previousForSession?.syncSession, syncSessionConductor: rawMember.syncSessionConductor ?? previousForSession?.syncSessionConductor, callStartedAt: rawMember.callStartedAt ?? (previousForSession?.channelId === rawMember.channelId ? previousForSession.callStartedAt : undefined) };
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
      if (previousShown && nextShown && previousShown.channelId === nextShown.channelId && previousShown.displayName === nextShown.displayName && previousShown.avatarUrl === nextShown.avatarUrl && previousShown.accentColor === nextShown.accentColor && previousShown.muted === nextShown.muted && previousShown.outputMuted === nextShown.outputMuted && previousShown.screenSharing === nextShown.screenSharing && previousShown.syncSession === nextShown.syncSession && previousShown.syncSessionConductor === nextShown.syncSessionConductor && previousShown.callStartedAt === nextShown.callStartedAt && previousTalking === nextTalking) return current;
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
    else localStorage.setItem("dispeak-microphone-device", deviceId);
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
    localStorage.setItem("dispeak-master-volume", String(next));
  }

  function changeMemberVolume(userId: string, value: number) {
    const next = Math.min(1, Math.max(0, value));
    setMemberVolumes((current) => {
      const updated = { ...current, [userId]: next };
      localStorage.setItem("dispeak-member-volumes", JSON.stringify(updated));
      return updated;
    });
  }

  function changeMicGain(value: number) {
    const next = Math.min(2, Math.max(0, value));
    setMicGain(next);
    localStorage.setItem("dispeak-mic-gain", String(next));
  }

  function handleLocalVoiceActivity(level: number, muted: boolean, rawLevel = level) {
    // chamado a cada 80 ms pelo medidor: só toca no estado quando o mudo muda de fato (ref e estado andam juntos)
    if (localVoiceRef.current.muted !== muted) setVoiceMuted(muted);
    localVoiceRef.current = { ...localVoiceRef.current, level, muted };
    // o teste mostra o microfone mesmo mutado
    if (micTestActiveRef.current) setLocalVoiceLevel(rawLevel);
  }

  // Anel de fala dentro da chamada: o RoomClient detecta pelo áudio (o meu que sai e o de cada pessoa que chega).
  function handleSpeakingChange(userId: string, speaking: boolean) {
    setSpeakingUserIds((current) => speaking ? (current.includes(userId) ? current : [...current, userId]) : current.includes(userId) ? current.filter((id) => id !== userId) : current);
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
  // Clicar no mesmo controle fecha; clicar no par do OUTRO lugar (sidebar x barra da chamada) só muda o menu de lugar.
  function toggleQuickAudioMenu(kind: "mic" | "output", origin: PopoverOrigin = "dock") { setSoundboardOpen(false); setQuickAudioMenu(quickAudioMenu === kind && popoverOrigin === origin ? "" : kind); setPopoverOrigin(origin); }
  function toggleSoundboardPanel(origin: PopoverOrigin = "dock") { setQuickAudioMenu(""); setConnectionStatsOpen(false); setSoundboardTrendingError(""); setSoundboardOpen(!(soundboardOpen && popoverOrigin === origin)); setPopoverOrigin(origin); }
  /* Com a barra de chamada em tela cheia montada (room-client.tsx), os popovers do painel
     entram no host dela: fora do elemento em tela cheia eles não aparecem. Fora da tela cheia,
     o que foi aberto pela barra embaixo da grade entra no host dela (centralizado acima da
     barra); o que foi aberto pelo painel do usuário continua ancorado na sidebar. */
  const popoverHost = fullscreenPopoverHost ?? (popoverOrigin === "call" ? callBarPopoverHost : null);
  const dockPopover = (node: React.ReactNode) => popoverHost ? createPortal(node, popoverHost) : node;
  /* no painel, o menu abre logo acima da fileira de botões (12 de respiro + 48 da fileira + 8), por cima do painel */
  const dockPopoverPlacement = popoverHost ? "left-1/2 -translate-x-1/2" : "left-2 !bottom-16 !mb-0";
  function changeSoundboardPrefs(next: SoundboardPrefs) { setSoundboardPrefs(next); writeSoundboardPrefs(next); }
  function markSoundboardActivity(userId: string, durationMs: number) {
    const timers = soundboardPlayingTimersRef.current;
    const previous = timers.get(userId);
    if (previous !== undefined) window.clearTimeout(previous);
    setSoundboardPlayingIds((current) => current.includes(userId) ? current : [...current, userId]);
    timers.set(userId, window.setTimeout(() => { timers.delete(userId); setSoundboardPlayingIds((current) => current.filter((id) => id !== userId)); }, durationMs));
  }
  async function triggerSoundboardSound(sound: SoundboardSound) {
    setSoundboardJustPlayed(sound.id);
    const durationMs = (await activeRoomRef.current?.playSoundboardSound(sound.mp3Url)) || 0;
    window.setTimeout(() => setSoundboardJustPlayed((current) => current === sound.id ? "" : current), Math.max(400, Math.min(15_000, durationMs)));
  }

  async function toggleQuickNoiseSuppression() {
    if (!activeVoiceChannelId) return;
    const next: VoiceSettings = { ...voiceSettings, suppressor: voiceSettings.suppressor !== "off" ? "off" : DEFAULT_VOICE_SETTINGS.suppressor };
    if (!await activeRoomRef.current?.applyVoiceSettings(next, selectedMicrophone || undefined)) {
      setError("Não foi possível alterar a supressão de ruído.");
      return;
    }
    setVoiceSettings(next);
    localStorage.setItem("dispeak-voice-settings", JSON.stringify(next));
  }

  // Escolha do supressor no menu rápido do microfone (o botão do dock acima é
  // só o atalho ligar/desligar). Troca ao vivo, com crossfade de 20 ms, sem
  // reabrir o microfone nem renegociar (applyVoiceSettings em room-client.tsx).
  async function setNoiseSuppressor(kind: NoiseSuppressor) {
    if (!activeVoiceChannelId) return;
    const next: VoiceSettings = { ...voiceSettings, suppressor: kind };
    if (!await activeRoomRef.current?.applyVoiceSettings(next, selectedMicrophone || undefined)) {
      setError("Não foi possível alterar a supressão de ruído.");
      return;
    }
    setVoiceSettings(next);
    localStorage.setItem("dispeak-voice-settings", JSON.stringify(next));
  }

  function updateJoinMicMuted(checked: boolean) {
    setJoinMicMuted(checked);
    localStorage.setItem("dispeak-join-mic-muted", checked ? "1" : "0");
  }

  function updateCallPrioritizeSpeakers(checked: boolean) {
    setCallPrioritizeSpeakers(checked);
    try { localStorage.setItem(CALL_PRIORITIZE_SPEAKERS_KEY, checked ? "1" : "0"); } catch { /* armazenamento bloqueado: vale só nesta aba */ }
  }

  function updateQualityReports(checked: boolean) {
    setQualityReports(checked);
    try { localStorage.setItem(QUALITY_REPORT_STORAGE_KEY, checked ? "1" : "0"); } catch { /* armazenamento bloqueado: vale só nesta aba */ }
  }

  function updateCallShowNonVideo(checked: boolean) {
    setCallShowNonVideo(checked);
    try { localStorage.setItem(CALL_SHOW_NON_VIDEO_KEY, checked ? "1" : "0"); } catch { /* armazenamento bloqueado: vale só nesta aba */ }
  }

  function updateJoinOutputMuted(checked: boolean) {
    setJoinOutputMuted(checked);
    localStorage.setItem("dispeak-join-output-muted", checked ? "1" : "0");
  }

  const micControlMuted = activeVoiceChannelId ? voiceMuted : joinMicMuted;
  const outputControlMuted = activeVoiceChannelId ? outputMuted : joinOutputMuted;
  // Menu da bandeja do app desktop: mostra os mesmos controles da barra (dentro ou
  // fora de chamada) e os alterna pelos mesmos caminhos, com som e regra iguais.
  const handleTrayAudioCommand = useEffectEvent((action: TrayAudioAction) => {
    if (action === "toggleMic") toggleMicrophoneControl();
    else toggleOutputControl();
  });
  useEffect(() => ensureConcordDesktopBridge()?.onAudioCommand?.(handleTrayAudioCommand), []);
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
  // Quadradinhos da grade da chamada (RoomClient só desenha): fala pela detecção local do áudio (speakingUserIds), mudo pelo estado local/da malha.
  const activeCallMembers = activeVoiceChannelId ? voiceMembers.filter((member) => member.channelId === activeVoiceChannelId) : [];
  const localSpeaking = speakingUserIds.includes(profileUser.id);
  // Ícone da bandeja acende enquanto eu falo na chamada (o mesmo anel de fala da grade).
  const traySpeaking = Boolean(activeVoiceChannelId) && localSpeaking && !voiceMuted;
  useEffect(() => { ensureConcordDesktopBridge()?.reportAudioState?.(micControlMuted, outputControlMuted, traySpeaking); }, [micControlMuted, outputControlMuted, traySpeaking]);
  const localCallParticipant: CallGridParticipant = { userId: profileUser.id, displayName: profileUser.displayName, avatarUrl: profileUser.avatarUrl, accentColor: profileUser.accentColor, speaking: localSpeaking && !voiceMuted, muted: voiceMuted, deafened: outputMuted, playingSound: soundboardPlayingIds.includes(profileUser.id) };
  const callParticipants: CallGridParticipant[] = !activeVoiceChannelId ? [] : [
    ...activeCallMembers.map((member) => member.userId === profileUser.id ? localCallParticipant : { userId: member.userId, displayName: member.displayName, avatarUrl: member.avatarUrl, accentColor: member.accentColor, speaking: speakingUserIds.includes(member.userId) && !member.muted && !member.outputMuted, muted: member.muted, deafened: member.outputMuted, playingSound: soundboardPlayingIds.includes(member.userId) }),
    ...(activeCallMembers.some((member) => member.userId === profileUser.id) ? [] : [localCallParticipant]),
  ];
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

  /* "system" apaga a escolha salva: a chave ausente já segue o sistema (readTheme, script da landing) */
  /* A troca espalha o tema novo como tinta a partir de quem foi clicado (ui/theme-wipe.ts). Sem gatilho explícito (opção
     das configurações), parte do elemento focado. */
  function changeTheme(next: ThemeChoice, origin: Element | null = document.activeElement) {
    const resolved = next === "system" ? (systemPrefersDark ? "dark" : "light") : next;
    wipeTheme(origin, resolved, () => {
      setThemeChoice(next);
      try { if (next === "system") localStorage.removeItem("dispeak-theme"); else localStorage.setItem("dispeak-theme", next); } catch { /* armazenamento bloqueado: vale só nesta sessão */ }
    });
  }
  function toggleTheme(event?: { currentTarget: Element }) { changeTheme(theme === "dark" ? "light" : "dark", event?.currentTarget ?? null); }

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
  function resetServerDraft() { if (server) setServerDraft(serverDraftFrom(server)); setError(""); }
  function requestServerDeletionFromSettings() { if (!server) return; closeServerSettingsModal(); setDeleteTarget({ kind: "server", id: server.id, name: server.name }); }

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
    <IconButton size="sm" className="notification-bell relative" active={notificationsOpen} onClick={(event) => { const header = event.currentTarget.closest("section, header"); setNotificationsTop(header ? Math.round(header.getBoundingClientRect().bottom) + 8 : 57); setServerMenuOpen(false); setNotificationsOpen((current) => !current); }} aria-expanded={notificationsOpen} aria-controls="notification-panel" aria-label={notificationCount ? `${notificationCount} ${notificationCount === 1 ? "notificação" : "notificações"}` : "Nenhuma notificação"} title="Notificações"><RiNotificationFill className="h-5 w-5" />{notificationCount > 0 && <span className="absolute -right-0.5 -top-0.5"><Badge tone="danger">{notificationCount > 99 ? "99+" : notificationCount}</Badge></span>}</IconButton>
    <IconButton size="sm" onClick={toggleTheme} aria-label={isDark ? "Usar tema claro" : "Usar tema escuro"} title={isDark ? "Tema claro" : "Tema escuro"}>{isDark ? <RiSunFill className="h-5 w-5" /> : <RiMoonFill className="h-5 w-5" />}</IconButton>
    {/* sair fica colado à direita do tema, mesmo tamanho; direto como o "Sair" do popover do perfil (sem confirmação) */}
    <IconButton size="sm" className="logout-trigger hover:!text-danger-600 dark:hover:!text-danger-400" onClick={onLogout} aria-label="Sair" title="Sair"><RiLogoutBoxRFill className="h-5 w-5" /></IconButton>
  </span>;
  /* o palco da chamada não mostra os quatro ícones de headerActions: as mesmas ações entram no menu "Mais opções" dele, com rótulo */
  const stageMenuItems: StageMenuItem[] = [
    { id: "bug-report", label: "Reportar um bug", icon: <RiBugFill />, separatorBefore: true, onSelect: (event) => bugReportRef.current?.open(event.currentTarget) },
    { id: "notifications", label: "Notificações", icon: <RiNotificationFill />, badge: notificationCount, checked: notificationsOpen, onSelect: (event) => { const header = event.currentTarget.closest("section, header"); setNotificationsTop(header ? Math.round(header.getBoundingClientRect().bottom) + 8 : 57); setServerMenuOpen(false); setNotificationsOpen((current) => !current); } },
    { id: "theme", label: isDark ? "Usar tema claro" : "Usar tema escuro", icon: isDark ? <RiSunFill /> : <RiMoonFill />, onSelect: toggleTheme },
    { id: "logout", label: "Sair", icon: <RiLogoutBoxRFill />, danger: true, onSelect: onLogout },
  ];
  const channelBanner = workspaceMode === "servers" && server?.bannerUrl ? server.bannerUrl : "";
  const bannerUnderHeader = Boolean(channelBanner) && !channelBannerScrolled;
  const imageCropKind: CropKind | null = imageCrop
    ? imageCrop.target === "avatar" || imageCrop.target === "server-icon" || imageCrop.target === "new-server-icon"
      ? "avatar"
      : imageCrop.target === "banner" ? "profile-banner" : "server-banner"
    : null;
  return (
    <div className="community-shell flex min-h-0 flex-col bg-white text-stone-900 dark:bg-stone-800 dark:text-stone-100" data-theme={theme} onPointerDownCapture={() => primeUiSounds()}>
      {adminPanel}
      <DesktopUpdateBanner />
      {desktopDownload && <DesktopDownloadDialog open={desktopDownloadOpen} onClose={() => setDesktopDownloadOpen(false)} choice={desktopDownload} />}
      {notificationsOpen && <aside className="notification-panel fixed inset-x-2 top-[57px] z-[700] animate-menu-in origin-top-right grid max-h-[70svh] gap-0 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl sm:left-auto sm:w-80 dark:border-stone-700 dark:bg-stone-900" style={{ top: notificationsTop }} id="notification-panel" aria-label="Notificações">
        <header className="flex items-center justify-between border-b border-stone-200 px-4 py-3 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiNotificationFill className="h-4 w-4" /> Notificações</span>{unreadMentionCount > 0 && <button type="button" className="ml-auto mr-3 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => void markAllMentionsRead()}>Marcar como lidas</button>}<button onClick={() => setNotificationsOpen(false)} aria-label="Fechar notificações" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button></header>
        <div className="thin-scroll overflow-y-auto p-2">
          {notificationCount === 0 && <p className="p-3 text-xs text-stone-500 dark:text-stone-400"><b className="block text-stone-700 dark:text-stone-200">Tudo tranquilo.</b>Nenhuma menção ou solicitação pendente.</p>}
          {mentionNotifications.length > 0 && <section><h3 className="px-2 pb-1 pt-2 text-xs font-semibold text-stone-400">Menções</h3>{mentionNotifications.map((notification) => <button key={notification.id} className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-stone-100 dark:hover:bg-white/5 ${notification.readAt ? "opacity-60" : ""}`} onClick={() => void openMentionNotification(notification)}><ProfileAvatar name={notification.senderDisplayName} url={notification.senderAvatarUrl} /><span className="min-w-0 flex-1"><b className="block text-xs">{notification.senderDisplayName} mencionou você</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">{notification.sourceKind === "channel" ? `#${notification.sourceName}` : "Conversa privada"} · {notification.body}</small></span><time className="shrink-0 text-xs text-stone-400">{formatNotificationTime(notification.createdAt, appPreferences.use24HourClock)}</time></button>)}</section>}
          {social.incoming.length > 0 && <section><h3 className="px-2 pb-1 pt-2 text-xs font-semibold text-stone-400">Pedidos de amizade</h3>{social.incoming.map((request) => <article key={request.id} className="flex items-center gap-2.5 rounded-lg px-2 py-2"><ProfileAvatar name={request.displayName} url={request.avatarUrl} /><span className="min-w-0 flex-1"><b className="block text-xs">{request.displayName}</b><small className="block text-xs text-stone-500 dark:text-stone-400">@{request.username} quer adicionar você</small></span><IconButton size="sm" className="text-brand-600" onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`}><RiCheckboxCircleFill className="h-3.5 w-3.5" /></IconButton><IconButton size="sm" className="text-danger-600" onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`}><RiCloseFill className="h-3.5 w-3.5" /></IconButton></article>)}</section>}
        </div>
      </aside>}
      <div className="relative flex min-h-0 flex-1 bg-stone-100 dark:bg-stone-900">
        {channelDrawerOpen && <button type="button" className="fixed inset-0 z-30 bg-stone-950/40 md:hidden" aria-label="Fechar painel lateral" onClick={() => { setChannelDrawerOpen(false); setMembersOpen(false); }} />}
        <div className={`channel-list peer fixed inset-y-0 left-0 z-40 flex max-w-[calc(100vw-3rem)] shadow-2xl transition-transform md:static md:max-w-none md:translate-x-0 md:shadow-none ${channelDrawerOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`} id="channel-list-drawer">
          <ServerRail items={serverInboxItems} counts={serverCounts} onPreview={previewServerCounts} activeServerId={workspaceMode === "servers" ? serverId : ""} homeActive={workspaceMode === "friends"} homeBadge={social.incoming.length + (privateCall?.status === "ringing" && privateCall.calleeId === user.id ? 1 : 0)} onHome={openFriendsHome} onSelect={selectServer} onCreate={openCreateServer} onDownload={desktopDownload ? () => setDesktopDownloadOpen(true) : undefined} bottomInset={sidebarCollapsed && wideLayout ? 0 : userDockInset} footer={sidebarCollapsed ? <span className="flex flex-col items-center gap-1.5" aria-label="Controles de voz">
              <IconButton active={micControlMuted} disabled={outputControlMuted} aria-pressed={micControlMuted} aria-label={micControlMuted ? "Ativar microfone" : "Mutar microfone"} title={micControlMuted ? "Ativar microfone" : "Mutar microfone"} onClick={toggleMicrophoneControl}>{micControlMuted ? <RiMicOffFill className="h-4 w-4" /> : <RiMicFill className="h-4 w-4" />}</IconButton>
              <IconButton active={outputControlMuted} aria-pressed={outputControlMuted} aria-label={outputControlMuted ? "Ativar som" : "Mutar som"} title={outputControlMuted ? "Ativar som" : "Mutar som"} onClick={toggleOutputControl}>{outputControlMuted ? <RiVolumeMuteFill className="h-4 w-4" /> : <RiHeadphoneFill className="h-4 w-4" />}</IconButton>
              {activeVoiceChannelId && <IconButton className="text-danger-600 hover:bg-danger-100 dark:hover:bg-danger-950/40" aria-label={activeVoicePrivate ? "Encerrar ligação privada" : "Desconectar da sala de voz"} title={activeVoicePrivate ? "Encerrar ligação" : "Desconectar"} onClick={() => void (activeVoicePrivate ? endPrivateCall() : leaveVoice())}><RiPhoneFill className="h-4 w-4 rotate-[135deg]" /></IconButton>}
              <IconButton aria-label="Configurações de voz" title="Configurações de voz" onClick={() => void openSettings()}><RiSettings3Fill className="h-4 w-4" /></IconButton>
            </span> : undefined} />
          <nav className={`relative flex min-w-0 flex-col bg-stone-100 dark:bg-stone-900 ${sidebarCollapsed ? "md:hidden" : ""}`} style={{ width: channelListWidth, paddingBottom: userDockInset }} aria-label="Canais">
            {/* 49px (48 + borda), padding 8, também com banner: o gatilho ocupa os 32 internos e o nome cai a 16 da borda, alinhado aos ícones dos canais.
                Com banner, a linha flutua sobre o topo dele (texto claro sobre o gradiente escuro) e só ganha fundo e borda quando a lista rola o banner para baixo dela. */}
            <header className={`h-[49px] p-2 shrink-0 border-b font-medium ${channelBanner ? `absolute inset-x-0 top-0 z-10 transition-colors ${channelBannerScrolled ? "border-stone-200 bg-stone-100 dark:border-stone-950/60 dark:bg-stone-900" : "border-transparent"}` : "relative border-stone-200 dark:border-stone-950/60"}`}>
              {workspaceMode === "servers" && server ? <button type="button" className={`server-menu-trigger flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left transition-colors ${bannerUnderHeader ? "text-white [text-shadow:0_1px_3px_rgba(0,0,0,.6)] hover:bg-white/15" : "text-stone-900 hover:bg-stone-200/70 dark:text-stone-50 dark:hover:bg-white/5"}`} aria-expanded={serverMenuOpen} aria-controls="server-menu-panel" aria-haspopup="menu" onClick={() => { setNotificationsOpen(false); setServerMenuOpen((current) => !current); }}><b className="min-w-0 flex-1 truncate text-base font-bold leading-5">{server.name}</b>{serverMenuOpen ? <RiCloseFill className="h-5 w-5 shrink-0" /> : <RiArrowDownSLine className="h-5 w-5 shrink-0" />}</button> : <div className="flex h-8 items-center px-2"><b className="truncate text-base font-semibold leading-5">{workspaceMode === "friends" ? "Conversas" : "Nenhum servidor"}</b></div>}
              {serverMenuOpen && server && workspaceMode === "servers" && <div className="server-menu-panel absolute inset-x-2 top-full z-[600] animate-menu-in origin-top mt-1.5 grid gap-0.5 rounded-xl border border-stone-200 bg-white p-1.5 shadow-2xl dark:border-stone-700 dark:bg-stone-900" id="server-menu-panel" role="menu" aria-label={`Ações de ${server.name}`}>
                <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); void copyInviteLink(); }}><RiUserAddFill className="h-4 w-4 shrink-0" /><span className="flex-1">Convidar pessoas</span></button>
                {canManageServer && <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); openServerSettings(); }}><RiSettings3Fill className="h-4 w-4 shrink-0" /><span className="flex-1">Configurações do servidor</span></button>}
                <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); setDialog("text"); }}><RiHashtag className="h-4 w-4 shrink-0" /><span className="flex-1">Criar sala de texto</span></button>
                <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); setDialog("voice"); }}><RiVolumeUpFill className="h-4 w-4 shrink-0" /><span className="flex-1">Criar sala de voz</span></button>
                {appPreferences.developerMode && <button type="button" role="menuitem" className={SERVER_MENU_ITEM} onClick={() => { setServerMenuOpen(false); void navigator.clipboard.writeText(server.id).then(() => setNotice("ID do servidor copiado."), () => setNotice("Não foi possível copiar o ID.")); }}><RiFileCopyFill className="h-4 w-4 shrink-0" /><span className="flex-1">Copiar ID do servidor</span></button>}
                {server.ownerId === user.id && <><span className="my-1 h-px bg-stone-200 dark:bg-stone-800" aria-hidden="true" /><button type="button" role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-danger-600 hover:bg-danger-600 hover:text-white dark:text-danger-400 dark:hover:bg-danger-600 dark:hover:text-white" onClick={() => { setServerMenuOpen(false); setError(""); setDeleteTarget({ kind: "server", id: server.id, name: server.name }); }}><RiDeleteBinFill className="h-4 w-4 shrink-0" /><span className="flex-1">Excluir servidor</span></button></>}
                {canLeaveServer(server, user.id) && <><span className="my-1 h-px bg-stone-200 dark:bg-stone-800" aria-hidden="true" /><button type="button" role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-danger-600 hover:bg-danger-600 hover:text-white dark:text-danger-400 dark:hover:bg-danger-600 dark:hover:text-white" onClick={() => { setServerMenuOpen(false); setError(""); setDeleteTarget({ kind: "leave-server", id: server.id, name: server.name }); }}><RiLogoutBoxRFill className="h-4 w-4 shrink-0" /><span className="flex-1">Sair do servidor</span></button></>}
              </div>}
            </header>
            <ul className="thin-scroll min-h-0 flex-1 overflow-y-auto pb-3" aria-label={workspaceMode === "friends" ? "Conversas" : server ? `Salas de ${server.name}` : "Salas"} onScroll={(event) => setChannelBannerScrolled(event.currentTarget.scrollTop > CHANNEL_BANNER_SCROLL_OFFSET)}>
              {workspaceMode === "servers" ? <>{!booted ? <li><ChannelListSkeleton /></li> : servers.length === 0 ? <li className="grid justify-items-center gap-2.5 p-6 text-center"><p className="text-xs text-stone-500 dark:text-stone-400">Você ainda não tem um servidor.</p><Button variant="primary" onClick={openCreateServer}>Criar o primeiro</Button></li> : <>
                {channelBanner && <li aria-hidden="true" className="channel-banner h-[130px] bg-stone-300 [&+li]:pt-[15px] bg-cover bg-center dark:bg-stone-950" style={{ backgroundImage: `linear-gradient(180deg,rgba(0,0,0,.6),rgba(0,0,0,.28) 45%,rgba(0,0,0,0) 85%),url(${profileMediaUrl(channelBanner)})` }} />}
                <ChannelCategory label="Salas de texto" collapsed={collapsedCategories.includes("text")} onToggle={() => toggleCategory("text")} createLabel="Criar sala de texto" onCreate={() => setDialog("text")}>
                  {grouped.text.filter((item) => !collapsedCategories.includes("text") || item.id === channel?.id).map((item) => <li className="py-px" key={item.id}><div className={channelRowClass(item.id === channel?.id)}><button type="button" className={CHANNEL_LINK_CLASS} aria-current={item.id === channel?.id ? "page" : undefined} onClick={() => selectText(item)}><RiHashtag className="h-5 w-5 shrink-0 opacity-70" /><span className="truncate">{item.name}</span></button>{(canManageServer || item.createdBy === user.id) && <button type="button" className={CHANNEL_ACTION_CLASS} onClick={() => { setError(""); setRenameTarget(item); }} aria-label={`Renomear sala de texto ${item.name}`} data-tooltip="Renomear sala"><RiPencilFill className="h-4 w-4" /></button>}{(canManageServer || item.createdBy === user.id) && <button type="button" className={CHANNEL_DELETE_ACTION_CLASS} onClick={() => requestChannelDeletion(item)} aria-label={`Remover sala de texto ${item.name}`} data-tooltip="Remover sala"><RiDeleteBinFill className="h-4 w-4" /></button>}</div></li>)}
                </ChannelCategory>
                <ChannelCategory label="Salas de voz" collapsed={collapsedCategories.includes("voice")} onToggle={() => toggleCategory("voice")} createLabel="Criar sala de voz" onCreate={() => setDialog("voice")}>
                  {grouped.voice.filter((item) => !collapsedCategories.includes("voice") || item.id === channel?.id || item.id === activeVoiceChannelId).map((item) => <li className="py-px" key={item.id}>
                    <div className={channelRowClass(item.id === channel?.id)}>
                      <button type="button" className={CHANNEL_LINK_CLASS} aria-current={item.id === channel?.id ? "page" : undefined} onClick={() => void enterVoice(item)}><RiVolumeUpFill className="h-5 w-5 shrink-0 opacity-70" /><span className="truncate">{item.name}</span>{callStartsByChannel.has(item.id) && <CallTimer startedAt={callStartsByChannel.get(item.id)!} className="ml-auto pl-1" />}</button>
                      <button type="button" className={CHANNEL_ACTION_CLASS} onClick={() => selectVoiceChat(item)} aria-label={`Abrir chat da sala ${item.name}`} data-tooltip="Abrir chat da sala"><RiChat3Fill className="h-4 w-4" /></button>
                      <button type="button" className={CHANNEL_ACTION_CLASS} onClick={() => void copyInviteLink(item.id)} aria-label={`Copiar convite da sala de voz ${item.name}`} data-tooltip="Convidar para esta sala de voz"><RiUserAddFill className="h-4 w-4" /></button>
                      {(canManageServer || item.createdBy === user.id) && <button type="button" className={CHANNEL_ACTION_CLASS} onClick={() => { setError(""); setRenameTarget(item); }} aria-label={`Renomear sala de voz ${item.name}`} data-tooltip="Renomear sala"><RiPencilFill className="h-4 w-4" /></button>}{(canManageServer || item.createdBy === user.id) && <button type="button" className={CHANNEL_DELETE_ACTION_CLASS} onClick={() => requestChannelDeletion(item)} aria-label={`Remover sala de voz ${item.name}`} data-tooltip="Remover sala"><RiDeleteBinFill className="h-4 w-4" /></button>}
                    </div>
                  {/* conectados: linhas de 32 começando a 36 da borda da coluna (px-2 da lista + ml-7) */}
                  <div className="ml-7 grid py-px">{voiceMembers
                    .filter((member) => member.channelId === item.id && (member.userId !== user.id || item.id === activeVoiceChannelId))
                    .map((member) => {
                      const isLocal = member.userId === user.id;
                      const level = isLocal ? localVoiceRef.current.level : member.level;
                      // Na MINHA chamada o anel vem da detecção local do áudio; nas outras salas, do nível que a pessoa manda (> 8).
                      const inMyCall = item.id === activeVoiceChannelId;
                      const memberMuted = isLocal ? localVoiceRef.current.muted : member.muted;
                      const memberOutputMuted = isLocal ? localVoiceRef.current.outputMuted : member.outputMuted;
                      const memberSpeaking = !memberMuted && !memberOutputMuted && (inMyCall ? speakingUserIds.includes(member.userId) : level > 8);
                      // só se sabe de quem está NA MINHA chamada (o evento vem pela malha P2P)
                      const memberPlayingSound = item.id === activeVoiceChannelId && soundboardPlayingIds.includes(member.userId);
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
                        <button className={`profile-open-button inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full p-0 leading-none transition-shadow duration-200 ${memberPlayingSound ? "ring-2 ring-sound-400 ring-offset-2 ring-offset-stone-100 dark:ring-offset-stone-900" : memberSpeaking ? "ring-[3px] ring-brand-500 ring-offset-1 ring-offset-stone-100 dark:ring-brand-400 dark:ring-offset-stone-900" : ""}`} data-speaking={memberSpeaking || undefined} onClick={() => void openProfile(member.userId)} aria-label={`Ver perfil de ${member.displayName}${memberPlayingSound ? " (tocando som)" : ""}`}><ProfileAvatar name={member.displayName} url={avatar} accent={accent} size="xs" /></button>
                        <span className="min-w-0 flex-1 truncate text-stone-600 dark:text-stone-300">{member.displayName}</span>
                        {showLiveTrigger && <button
                          type="button"
                          className="live-activity-trigger flex items-center gap-1 rounded-md bg-danger-600 px-1.5 py-1 text-xs font-bold leading-none text-white shadow-sm hover:bg-danger-700"
                          data-tooltip={memberScreenSharing && memberSyncSession ? "Tela e sessão ao vivo" : memberScreenSharing ? "Transmitindo tela" : "Em sessão sincronizada"}
                          aria-label={`Ver o que ${member.displayName} está transmitindo`}
                          aria-expanded={activityPopover?.userId === member.userId && activityPopover.channelId === item.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            const box = event.currentTarget.getBoundingClientRect();
                            openLiveActivity(liveMember, item, { left: box.left, right: box.right, top: box.top, bottom: box.bottom });
                          }}
                        ><i className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/90 ring-1 ring-white/35" />Ao vivo</button>}
                        {memberOutputMuted && <span className="text-danger-500" data-tooltip="Áudio totalmente mutado" aria-label="Áudio totalmente mutado"><RiHeadphoneFill className="h-4 w-4" /></span>}
                        {memberMuted && <RiMicOffFill className="h-4 w-4 text-stone-400" />}
                      </div>;
                    })}</div>
                  </li>)}
                </ChannelCategory>
              </>}</> : <>
                <li className="grid gap-0.5 px-2 pt-3"><div className={channelRowClass(!directId)}><button type="button" className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm font-medium" aria-current={!directId ? "page" : undefined} onClick={() => { if (directId && directId !== activeVoiceChannelId) setDirectId(""); setChannelDrawerOpen(false); }}><RiGroupFill className="h-4 w-4 shrink-0 opacity-70" /> Amigos{social.incoming.length > 0 && <Badge tone="danger" className="ml-auto">{social.incoming.length}</Badge>}</button></div></li>
                <ChannelCategory label="Chats privados" collapsed={collapsedCategories.includes("direct")} onToggle={() => toggleCategory("direct")} createLabel="Adicionar amigo" onCreate={() => setPeopleOpen(true)}>
                  {social.incoming.length > 0 && <li><button type="button" className="mb-1 flex w-full items-center gap-2 rounded-md bg-brand-50 px-2.5 py-2 text-xs font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-200" onClick={() => setNotificationsOpen(true)}><RiNotificationFill className="h-3.5 w-3.5" /> {social.incoming.length === 1 ? "1 pedido de amizade esperando resposta" : `${social.incoming.length} pedidos de amizade esperando resposta`}</button></li>}
                  {!booted && <li><ListRowSkeleton rows={4} size="sm" label="Carregando conversas" /></li>}
                  {booted && directConversations.length === 0 && <li><small className="block px-2 text-xs italic text-stone-400">Abra uma conversa pela tela Amigos para ela aparecer aqui.</small></li>}
                  {orderedDirectConversations.filter((item) => !collapsedCategories.includes("direct") || item.id === directId).map((item) => { const isCurrentCall = privateCall?.conversationId === item.id; return <li className="py-px" key={item.id}><div className={channelRowClass(item.id === directId)}><button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left text-sm font-medium" aria-current={item.id === directId ? "page" : undefined} onClick={() => { setDirectId(item.id); setChannelId(""); setChannelDrawerOpen(false); }}><PresenceRing status={friendPresence(item.otherUserId)} dotClassName="!h-3 !w-3 !ring-stone-100 dark:!ring-stone-900"><ProfileAvatar size="sm" name={item.otherDisplayName} url={item.otherAvatarUrl} accent={item.accentColor} /></PresenceRing><span className="min-w-0 flex-1"><span className="block truncate leading-4">{item.otherDisplayName}</span><small className="block truncate text-xs font-normal leading-4 text-stone-500 dark:text-stone-400">{PRESENCE_LABELS[friendPresence(item.otherUserId)]}</small></span>{isCurrentCall && <small className="text-xs font-normal text-brand-600 dark:text-brand-300">{privateCall?.status === "ringing" ? "chamando" : "em ligação"}</small>}</button></div></li>; })}
                </ChannelCategory>
              </>}
            </ul>
          {!sidebarCollapsed && <div className="absolute inset-y-0 right-0 hidden w-1.5 cursor-col-resize hover:bg-brand-200 md:block dark:hover:bg-brand-800" role="slider" data-channel-resizer aria-orientation="vertical" aria-label="Redimensionar lista de canais" aria-valuenow={channelListWidth} aria-valuemin={CHANNEL_LIST_MIN_WIDTH} aria-valuemax={CHANNEL_LIST_MAX_WIDTH} tabIndex={0} onPointerDown={startChannelListResize} onKeyDown={(event) => { if (event.key === "ArrowLeft") { const next = Math.max(CHANNEL_LIST_MIN_WIDTH, channelListWidthRef.current - 16); channelListWidthRef.current = next; setChannelListWidth(next); localStorage.setItem(CHANNEL_LIST_WIDTH_KEY, String(next)); } else if (event.key === "ArrowRight") { const next = Math.min(CHANNEL_LIST_MAX_WIDTH, channelListWidthRef.current + 16); channelListWidthRef.current = next; setChannelListWidth(next); localStorage.setItem(CHANNEL_LIST_WIDTH_KEY, String(next)); } }} />}
          </nav>
          {/* painel do usuário: camada flutuante sobre barra + coluna (largura 72 + canais - 16, a 8/8 do canto), não rodapé da coluna */}
          <section ref={userDockRef} className={`user-dock absolute bottom-2 left-2 z-20 max-w-[calc(100%-16px)] rounded-[14px] border border-stone-300/80 bg-white shadow-xl shadow-stone-900/15 dark:border-stone-700 dark:bg-stone-900 dark:shadow-black/50 ${sidebarCollapsed ? "md:hidden" : ""}`} style={{ width: RAIL_WIDTH + channelListWidth - 16 }} aria-label="Painel do usuário">
            {/* mesmo cartão (moldura 2,5 + 300 de conteúdo) do miniperfil que os outros abrem; o menu da conta entra no fim dele */}
            {ownProfileOpen && <aside className="own-profile-popover absolute bottom-full left-0 z-[600] animate-menu-in origin-bottom-left mb-2 w-[min(305px,calc(100vw-20px))] rounded-md border-[2.5px] border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900">
              <div className="thin-scroll max-h-[calc(100dvh-120px)] overflow-y-auto overflow-x-hidden rounded-[3.5px]"><ProfileCard profile={profileUser} extra={<div className="grid gap-2">
                {activeVoiceChannelId && <section className="grid gap-1.5 rounded-lg bg-stone-100 p-2.5 text-xs dark:bg-white/5"><header className="flex items-center justify-between font-semibold text-stone-500 dark:text-stone-400"><b>Em voz</b></header><div className="flex items-center gap-2"><RiVolumeUpFill className="h-3.5 w-3.5 text-brand-600" /><span><b className="block text-stone-800 dark:text-stone-100">{activeVoicePrivate ? "Chamada privada" : activeVoiceLabel}</b><small className="text-stone-500 dark:text-stone-400">{activeVoicePrivate ? `com ${activeVoiceLabel}` : `em ${server?.name ?? "servidor"}`}</small></span></div><Button size="sm" variant="secondary" onClick={focusActiveVoice}>Abrir chamada de voz</Button></section>}
                <section className="grid gap-0.5">
                  <button type="button" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5" onClick={() => { setOwnProfileOpen(false); setPresenceMenuOpen(false); openProfileEditor(); }}><RiPencilFill className="h-3.5 w-3.5" /><span>Editar perfil</span></button>
                  <button type="button" className="presence-menu-trigger flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-white/5" aria-expanded={presenceMenuOpen} onClick={() => setPresenceMenuOpen((current) => !current)}><i className={`h-2.5 w-2.5 rounded-full ${PRESENCE_DOT_CLASS[profileUser.presenceStatus]}`} /><span className="flex-1">{PRESENCE_LABELS[profileUser.presenceStatus]}</span><RiArrowRightSFill className="h-3.5 w-3.5" /></button>
                </section>
                <section className="grid gap-0.5 border-t border-stone-200 pt-2 dark:border-stone-800"><button type="button" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-white/5" onClick={() => void copyOwnUserId()}><RiFileCopyFill className="h-3.5 w-3.5" /><span>{profileIdCopied ? "ID copiado" : "Copiar ID do usuário"}</span></button><button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-danger-600 hover:bg-danger-50 dark:text-danger-400 dark:hover:bg-danger-950/30" onClick={onLogout}><RiLogoutBoxRFill className="h-3.5 w-3.5" /><span>Sair</span></button></section>
              </div>} /></div>
              {presenceMenuOpen && <aside className="absolute bottom-2 left-full ml-2 grid w-60 gap-0.5 overflow-hidden rounded-xl border border-stone-200 bg-white p-1.5 shadow-2xl dark:border-stone-700 dark:bg-stone-900" aria-label="Escolher status">{([
                ["online", "Disponível", "Você aparece disponível"],
                ["away", "Ausente", "Você aparece ausente"],
                ["busy", "Ocupado", "Você está ocupado"],
                ["do_not_disturb", "Não incomodar", "Mostra que você não quer ser interrompido"],
                ["invisible", "Invisível", "Você aparece offline"],
              ] as [PresenceStatus, string, string][]).map(([status, label, description]) => <button type="button" className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs ${profileUser.presenceStatus === status ? "bg-brand-50 dark:bg-brand-900/30" : "hover:bg-stone-100 dark:hover:bg-white/5"}`} key={status} onClick={() => void updatePresenceStatus(status)}><i className={`h-2.5 w-2.5 rounded-full ${PRESENCE_DOT_CLASS[status]}`} /><span className="flex-1"><b className="block text-stone-800 dark:text-stone-100">{label}</b><small className="text-stone-500 dark:text-stone-400">{description}</small></span>{profileUser.presenceStatus === status && <RiCheckboxCircleFill className="h-3.5 w-3.5 text-brand-600" />}</button>)}</aside>}
            </aside>}
            {/* Cartão de voz (2026-12-20): linha de cima só em chamada (conexão, sala, tempo, Sair); a de baixo é sempre a pessoa e
                quatro botões. Câmera, tela, filme, soundboard e as opções de áudio ficam no "Mais". Sem chamada, a linha de cima recolhe. */}
            <div className="voice-dock-status relative p-3">
              <span className={`pointer-events-none absolute inset-y-3 left-0 w-0.5 rounded-r-full bg-brand-500 transition-opacity duration-200 ease-out dark:bg-brand-400 ${activeVoiceChannelId ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
              <div className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${activeVoiceChannelId ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`} inert={!activeVoiceChannelId}>
                <div className="-m-1 min-h-0 overflow-hidden p-1">
                  <div className="flex items-center gap-2 pb-3">
                    <button type="button" className={`voice-network-trigger grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-[background-color] duration-150 ease-out ${DOCK_SIGNAL_TILE[dockQuality]} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500`} aria-expanded={connectionStatsOpen} aria-label="Ver estatísticas da conexão" data-tooltip={`${dockVoice.text}${dockVoice.tone === "good" && lastPingSample?.latencyMs != null ? ` · ${Math.round(lastPingSample.latencyMs)} ms` : ""}`} onClick={toggleConnectionStats}>
                      <span className="flex h-[13px] items-end gap-0.5" aria-hidden="true">
                        {DOCK_SIGNAL_BARS.map((height, index) => <i className={`w-0.5 rounded-full ${height} transition-[background-color] duration-200 ease-out ${dockSignalBarClass(dockQuality, index)}`} key={height} />)}
                      </span>
                    </button>
                    <button type="button" className="min-w-0 flex-1 rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500" aria-label={`Ir para ${activeVoiceLabel}${activeVoiceServerName ? ` em ${activeVoiceServerName}` : ""}`} onClick={focusActiveVoice}>
                      <span className="flex items-center gap-2"><b className="min-w-0 truncate text-sm font-semibold text-stone-900 dark:text-white">{activeVoiceLabel}</b>{dockStreamBadge && <span className="inline-flex shrink-0" data-tooltip={dockStreamBadge.title}><Badge tone={dockStreamBadge.tone === "live" ? "danger" : dockStreamBadge.tone === "warning" ? "warning" : "neutral"}>{dockStreamBadge.text}</Badge></span>}</span>
                      <small className={`block truncate text-xs/4 ${dockVoice.tone === "good" ? "text-stone-500 dark:text-stone-400" : CONNECTION_QUALITY_TEXT[dockQuality]}`} aria-live="polite">{dockVoice.tone === "good" ? (activeVoicePrivate ? "Chamada privada" : activeVoiceServerName) : dockVoice.text}</small>
                    </button>
                    {/* sala de servidor já mostra o tempo na lista de canais; só a ligação privada, que não tem essa linha, mostra aqui */}
                    {activeVoicePrivate && activeVoiceChannelId && callStartsByChannel.has(activeVoiceChannelId) && <CallTimer startedAt={callStartsByChannel.get(activeVoiceChannelId)!} />}
                    {/* supressão ao lado do Sair, como no painel antigo */}
                    <IconButton size="sm" className={`${DOCK_ICON_BUTTON_CLASS} ${voiceSettings.suppressor !== "off" ? `${DOCK_HOVER_BG_CLASS} !text-brand-600 dark:!text-brand-400` : DOCK_IDLE_ICON_CLASS}`} aria-pressed={voiceSettings.suppressor !== "off"} aria-label={voiceSettings.suppressor !== "off" ? "Desligar supressão de ruído" : "Ligar supressão de ruído"} title={voiceSettings.suppressor !== "off" ? "Desligar supressão de ruído" : "Ligar supressão de ruído"} onClick={() => void toggleQuickNoiseSuppression()}><RiVoiceprintFill className="h-5 w-5" /></IconButton>
                    <IconButton size="sm" className={`${DOCK_ICON_BUTTON_CLASS} !rounded-full !text-stone-500 dark:!text-stone-400 hover:!bg-danger-600 hover:!text-white dark:hover:!bg-danger-600 dark:hover:!text-white`} aria-label={activeVoicePrivate ? "Encerrar ligação privada" : "Sair da chamada"} title={activeVoicePrivate ? "Encerrar ligação privada" : "Sair da chamada"} onClick={() => void (activeVoicePrivate ? endPrivateCall() : leaveVoice())}><RiPhoneFill className="h-4 w-4 rotate-[135deg]" aria-hidden="true" /></IconButton>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 pb-3" aria-label="Mídia da chamada">
                    <IconButton className={dockMediaButtonClass(mediaState.camera)} disabled={!mediaControlsAvailable} aria-pressed={mediaState.camera} aria-label={mediaState.camera ? "Desligar webcam" : "Ligar webcam"} title={mediaControlsAvailable ? (mediaState.camera ? "Desligar webcam" : "Ligar webcam") : "Entre em uma sala de voz para usar a webcam"} onClick={() => activeRoomRef.current?.toggleCamera()}>{mediaState.camera ? <RiVideoOnFill className="h-5 w-5" /> : <RiVideoOffFill className="h-5 w-5" />}</IconButton>
                    <IconButton className={dockMediaButtonClass(mediaState.screen)} disabled={!mediaControlsAvailable} aria-pressed={mediaState.screen} aria-label={mediaState.screen ? "Parar transmissão de tela" : "Transmitir tela"} title={mediaControlsAvailable ? (mediaState.screen ? "Parar transmissão de tela" : "Transmitir tela") : "Entre em uma sala de voz para transmitir"} onClick={() => activeRoomRef.current?.toggleScreenShare()}><RiCastFill className="h-5 w-5" /></IconButton>
                    <IconButton className={`soundboard-trigger ${dockMediaButtonClass(soundboardOpen)}`} disabled={!activeVoiceChannelId} aria-haspopup="dialog" aria-expanded={soundboardOpen} aria-label="Sons do soundboard" title="Sons do soundboard" onClick={() => toggleSoundboardPanel()}><RiSoundModuleFill className="h-5 w-5" /></IconButton>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" className="own-profile-trigger -m-1 flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left transition-colors duration-150 ease-out hover:bg-stone-100 dark:hover:bg-white/[0.06]" onClick={() => { if (ownProfileOpen) setPresenceMenuOpen(false); setOwnProfileOpen(!ownProfileOpen); }} aria-expanded={ownProfileOpen} aria-label={`Seu perfil: ${profileUser.displayName}, ${activeVoiceChannelId ? `em voz${outputControlMuted ? ", som mudo" : micControlMuted ? ", microfone mudo" : ""}` : PRESENCE_LABELS[profileUser.presenceStatus]}`}>
                  <PresenceRing status={profileUser.presenceStatus} dotClassName="dark:!ring-stone-900"><ProfileAvatar name={profileUser.displayName} url={profileUser.avatarUrl} accent={profileUser.accentColor} size="sm" className={`ring-2 transition-shadow duration-150 ease-out ${traySpeaking ? "ring-brand-500 dark:ring-brand-400" : "ring-transparent"}`} /></PresenceRing>
                  <span className="min-w-0 flex-1"><b className="block truncate text-sm font-semibold text-stone-900 dark:text-white">{profileUser.displayName}</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">{activeVoiceChannelId ? (outputControlMuted ? "Ensurdecido" : micControlMuted ? "Mudo" : "Em voz") : PRESENCE_LABELS[profileUser.presenceStatus]}</small></span>
                </button>
                <IconButton size="sm" className={`${DOCK_ICON_BUTTON_CLASS} ${micControlMuted ? DOCK_DANGER_ICON_CLASS : DOCK_IDLE_ICON_CLASS}`} disabled={outputControlMuted} aria-pressed={micControlMuted} aria-label={micControlMuted ? "Ativar microfone" : "Mutar microfone"} title={outputControlMuted ? "Ative o áudio antes de ativar o microfone" : (activeVoiceChannelId ? (micControlMuted ? "Ativar microfone" : "Mutar microfone") : (micControlMuted ? "Entrar com microfone mudo" : "Entrar com microfone ligado"))} onClick={toggleMicrophoneControl}>{micControlMuted ? <RiMicOffFill key="off" className="h-5 w-5 animate-mute-toggle" /> : <RiMicFill key="on" className="h-5 w-5 animate-mute-toggle" />}</IconButton>
                <IconButton size="sm" className={`-ml-1 ${DOCK_CARET_CLASS}`} aria-haspopup="dialog" aria-expanded={quickAudioMenu === "mic"} aria-label="Mais opções de microfone" title="Mais opções de microfone" onClick={() => toggleQuickAudioMenu("mic")}><RiArrowDownSFill className="h-4 w-4" /></IconButton>
                <IconButton size="sm" className={`${DOCK_ICON_BUTTON_CLASS} ${outputControlMuted ? DOCK_DANGER_ICON_CLASS : DOCK_IDLE_ICON_CLASS}`} aria-pressed={outputControlMuted} aria-label={outputControlMuted ? "Ativar som" : "Mutar som"} title={activeVoiceChannelId ? (outputControlMuted ? "Ativar som" : "Mutar som e microfone") : (outputControlMuted ? "Entrar com som mudo" : "Entrar com som e microfone mudos")} onClick={toggleOutputControl}>{outputControlMuted ? <RiVolumeMuteFill key="off" className="h-5 w-5 animate-mute-toggle" /> : <RiHeadphoneFill key="on" className="h-5 w-5 animate-mute-toggle" />}</IconButton>
                <IconButton size="sm" className={`-ml-1 ${DOCK_CARET_CLASS}`} aria-haspopup="dialog" aria-expanded={quickAudioMenu === "output"} aria-label="Mais opções de áudio" title="Mais opções de áudio" onClick={() => toggleQuickAudioMenu("output")}><RiArrowDownSFill className="h-4 w-4" /></IconButton>
                {/* fora de chamada a supressão fica ao lado das configurações, como no painel antigo */}
                {!activeVoiceChannelId && <IconButton size="sm" className={`${DOCK_ICON_BUTTON_CLASS} ${voiceSettings.suppressor !== "off" ? `${DOCK_HOVER_BG_CLASS} !text-brand-600 dark:!text-brand-400` : DOCK_IDLE_ICON_CLASS}`} aria-pressed={voiceSettings.suppressor !== "off"} aria-label={voiceSettings.suppressor !== "off" ? "Desligar supressão de ruído" : "Ligar supressão de ruído"} title={voiceSettings.suppressor !== "off" ? "Desligar supressão de ruído" : "Ligar supressão de ruído"} onClick={() => void toggleQuickNoiseSuppression()}><RiVoiceprintFill className="h-5 w-5" /></IconButton>}
                <IconButton size="sm" className={`${DOCK_ICON_BUTTON_CLASS} ${DOCK_IDLE_ICON_CLASS}`} aria-label="Configurações do usuário" title="Configurações do usuário" onClick={() => void openSettings(settingsSection, true)}><RiSettings3Fill className="h-5 w-5" /></IconButton>
                {activeVoiceChannelId && <IconButton size="sm" className={`voice-more-trigger ${DOCK_ICON_BUTTON_CLASS} ${DOCK_IDLE_ICON_CLASS} ${dockMoreOpen ? "!bg-stone-200/70 !text-stone-900 dark:!bg-white/[0.06] dark:!text-white" : ""}`} aria-haspopup="menu" aria-expanded={dockMoreOpen} aria-label="Mais opções" title="Mais opções" onClick={() => { setQuickAudioMenu(""); setSoundboardOpen(false); setConnectionStatsOpen(false); setOwnProfileOpen(false); setDockMoreOpen((current) => !current); }}><RiMoreFill className="h-5 w-5" /></IconButton>}
              </div>
              {dockMoreOpen && activeVoiceChannelId && <div className="voice-more-menu absolute bottom-full right-0 z-[600] animate-menu-in origin-bottom-right mb-2 grid w-64 max-w-[calc(100vw-1.5rem)] gap-0.5 rounded-xl border border-stone-200 bg-white p-1.5 shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="menu" aria-label="Mais opções">
                <button type="button" role="menuitemcheckbox" aria-checked={mediaState.movie} className={DOCK_MENU_ITEM_CLASS} disabled={!syncControlsAvailable} data-tooltip={syncControlsAvailable ? undefined : "Entre na sala exibida para abrir um filme"} onClick={() => { setDockMoreOpen(false); activeRoomRef.current?.toggleSyncSession(); }}><RiMovieFill className="h-5 w-5 shrink-0" /><span className="flex-1">{mediaState.movie ? "Encerrar sessão de filme" : "Abrir sessão de filme"}</span>{mediaState.movie && <RiCheckFill className="h-4 w-4 shrink-0" aria-hidden="true" />}</button>
              </div>}
            </div>
            {connectionStatsOpen && <ConnectionStatsPopover stats={connectionStats} loading={connectionStatsLoading} samples={pingSamples} now={pingSamples.at(-1)?.at ?? 0} onClose={() => setConnectionStatsOpen(false)} onRetry={() => activeRoomRef.current?.retryVoiceConnection()} onRunTest={() => activeRoomRef.current?.runConnectionTest()} onCopyDiagnostics={() => activeRoomRef.current?.getDiagnosticsReport().then((report) => JSON.stringify(report, null, 2))} />}
            {quickAudioMenu === "mic" && dockPopover(<div className={`voice-quick-menu absolute bottom-full ${dockPopoverPlacement} z-[600] animate-menu-in origin-bottom mb-2 w-72 max-w-[calc(100vw-5.5rem)] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900`} role="dialog" aria-label="Opções de microfone">
              <header className="flex items-center justify-between border-b border-stone-200 px-3.5 py-2.5 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiMicFill className="h-4 w-4" /><b>Microfone</b></span><button type="button" onClick={() => setQuickAudioMenu("")} aria-label="Fechar opções de microfone" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button></header>
              <div className="grid gap-2.5 p-3.5">
                <label className="grid gap-1 text-xs"><span className="flex items-center justify-between text-stone-500"><small>Dispositivo de entrada</small></span><Select value={selectedMicrophone} onChange={(event) => { if (activeVoiceChannelId) void changeMicrophone(event.target.value); else setSelectedMicrophone(event.target.value); }} aria-label="Dispositivo de entrada">{microphones.length ? microphones.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>) : <option value="">Padrão do sistema</option>}</Select></label>
                <section className="grid gap-2.5 rounded-lg bg-stone-100 p-2.5 dark:bg-white/5">
                  <div className="grid gap-1.5">
                    <span className="text-xs"><b className="block">Supressão de ruído</b><small className="text-stone-500 dark:text-stone-400">{voiceSettings.processingMode === "studio" ? "No modo Estúdio o som vai sem processamento nenhum." : NOISE_SUPPRESSOR_DESCRIPTIONS[voiceSettings.suppressor]}</small></span>
                    <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Supressor de ruído">
                      {suppressorOptions.map((kind) => <button type="button" role="radio" aria-checked={voiceSettings.suppressor === kind} disabled={!activeVoiceChannelId || voiceSettings.processingMode === "studio"} key={kind} data-mode={kind} data-tooltip={NOISE_SUPPRESSOR_LABELS[kind]} className={`truncate rounded-md px-1.5 py-1 text-xs font-medium disabled:opacity-50 ${voiceSettings.suppressor === kind ? "bg-brand-500 text-white" : "bg-stone-200 text-stone-600 hover:bg-stone-300 dark:bg-white/10 dark:text-stone-300 dark:hover:bg-white/20"}`} onClick={(event) => void setNoiseSuppressor(event.currentTarget.dataset.mode as NoiseSuppressor)}>{NOISE_SUPPRESSOR_SHORT_LABELS[kind]}</button>)}
                    </div>
                  </div>
                  <div className="grid gap-1.5 border-t border-stone-200 pt-2.5 dark:border-stone-800">
                    <b className="text-xs">Teste do microfone</b>
                    <div className="flex items-center gap-2"><Button size="sm" disabled={!activeVoiceChannelId} onClick={() => setMicTestActive((current) => !current)}>{micTestActive ? "Parar" : "Testar"}</Button><span className="flex flex-1 items-center gap-0.5" aria-label={micTestActive ? `Nível do microfone ${localVoiceLevel}%` : "Teste inativo"}>{Array.from({ length: 18 }, (_, index) => <i className={`h-3 w-1 rounded-full ${micTestActive && localVoiceLevel >= (index + 1) * 5 ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-700"}`} key={index} />)}</span></div>
                    {micTestActive && <label className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400"><input type="checkbox" className="accent-brand-500" checked={micListenEnabled} onChange={(event) => setMicListenEnabled(event.target.checked)} aria-label="Ouvir minha voz processada" /> Ouvir minha voz processada</label>}
                    {micTestActive && micListenEnabled && <p className="text-xs font-medium text-warn-600 dark:text-warn-400">Use fones de ouvido: ouvir pela caixa de som pode causar eco.</p>}
                    <audio ref={micMonitorAudioRef} className="visually-hidden" muted={!micListenEnabled} aria-hidden="true"><track kind="captions" label="Sem legendas disponíveis" /></audio>
                  </div>
                  <footer className="flex items-center justify-between border-t border-stone-200 pt-2.5 text-xs text-stone-400 dark:border-stone-800"><span>Processado localmente pelo Dispeak</span><button type="button" className="font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}>Ajustes avançados</button></footer>
                </section>
                <div className="grid gap-1"><span className="flex items-center justify-between text-xs text-stone-500"><small>Volume de entrada</small><b>{Math.round(micGain * 100)}%</b></span><input className="range-slider w-full text-brand-500" type="range" min={0} max={200} value={Math.round(micGain * 100)} onChange={(event) => changeMicGain(Number(event.target.value) / 100)} aria-label="Volume de entrada" /></div>
                <button type="button" className="flex items-center gap-2 border-t border-stone-200 pt-2.5 text-left text-xs font-medium text-stone-600 dark:border-stone-800 dark:text-stone-300" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}><RiSettings3Fill className="h-3.5 w-3.5" /><span>Configurações de voz</span></button>
              </div>
            </div>)}
            {quickAudioMenu === "output" && dockPopover(<div className={`voice-quick-menu absolute bottom-full ${dockPopoverPlacement} z-[600] animate-menu-in origin-bottom mb-2 w-72 max-w-[calc(100vw-5.5rem)] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900`} role="dialog" aria-label="Opções de áudio">
              <header className="flex items-center justify-between border-b border-stone-200 px-3.5 py-2.5 text-sm font-semibold dark:border-stone-800"><span className="flex items-center gap-2"><RiHeadphoneFill className="h-4 w-4" /><b>Áudio da chamada</b></span><button type="button" onClick={() => setQuickAudioMenu("")} aria-label="Fechar opções de áudio" className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"><RiCloseFill className="h-4 w-4" /></button></header>
              <div className="grid gap-3 p-3.5">
                {outputSelectable ? <label className="grid gap-1 text-xs"><span className="flex items-center justify-between text-stone-500"><small>Dispositivo de saída</small></span><Select value={selectedOutput} onChange={(event) => changeOutputDevice(event.target.value)} aria-label="Dispositivo de saída"><option value="">Padrão do sistema</option>{outputDevices.filter((item) => item.deviceId !== "default").map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>)}</Select></label> : <p className="text-xs text-stone-500 dark:text-stone-400">Seu navegador não permite escolher a saída de áudio.</p>}
                <div className="grid gap-1"><span className="flex items-center justify-between text-xs text-stone-500"><small>Volume das vozes</small><b>{Math.round(masterVolume * 100)}%</b></span><input className="range-slider w-full text-brand-500" type="range" min={0} max={100} value={Math.round(masterVolume * 100)} onChange={(event) => changeMasterVolume(Number(event.target.value) / 100)} aria-label="Volume geral da chamada" /><p className="text-xs text-stone-400">Não altera filmes nem transmissões.</p></div>
                <button type="button" className="flex items-center gap-2 border-t border-stone-200 pt-2.5 text-left text-xs font-medium text-stone-600 dark:border-stone-800 dark:text-stone-300" onClick={() => { setQuickAudioMenu(""); void openSettings(); }}><RiSettings3Fill className="h-3.5 w-3.5" /><span>Configurações de voz</span></button>
              </div>
            </div>)}
            {soundboardOpen && dockPopover(<SoundboardPopover className={dockPopoverPlacement} query={soundboardQuery} onQueryChange={changeSoundboardQuery} tab={soundboardTab} onTabChange={setSoundboardTab} trending={soundboardTrending ?? []} results={soundboardResults} loading={soundboardLoading} error={soundboardError} playingId={soundboardJustPlayed} canPlay={Boolean(activeVoiceChannelId)} volume={soundboardPrefs.volume} muted={soundboardPrefs.muted} onVolumeChange={(volume) => changeSoundboardPrefs({ ...soundboardPrefs, volume })} onToggleMuted={() => changeSoundboardPrefs({ ...soundboardPrefs, muted: !soundboardPrefs.muted })} onPlay={(sound) => void triggerSoundboardSound(sound)} onClose={() => setSoundboardOpen(false)} />)}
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
              <div className="flex items-center justify-between gap-3"><span className="grid gap-0.5"><small className="text-xs text-stone-300">Ligação privada</small><b className="text-sm">{privateCall.status === "ringing" ? (privateCall.callerId === user.id ? `Ligando para ${privateCallOtherName}…` : `${privateCallOtherName} está ligando…`) : `Em ligação com ${privateCallOtherName}`}</b></span><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${privateCall.status === "ringing" ? "bg-warn-500/20 text-warn-300" : "bg-brand-500/20 text-brand-300"}`}>{privateCall.status === "ringing" ? "CHAMANDO" : "CONECTADA"}</span></div>
              <div className="flex items-center justify-center gap-6">
                <span className="grid justify-items-center gap-1.5"><ProfileAvatar name={profileUser.displayName} url={profileUser.avatarUrl} accent={profileUser.accentColor} size="xl" className="ring-2 ring-brand-400" /><b className="text-xs">{profileUser.displayName}</b><small className="text-xs text-stone-400">você</small></span>
                <span className={`grid justify-items-center gap-1.5 ${privatePeerConnected ? "" : "opacity-55"}`}><ProfileAvatar name={privateCallOtherName} url={direct.otherAvatarUrl} accent={direct.accentColor} className={`h-14 w-14 text-base ${privatePeerConnected ? "ring-2 ring-brand-400" : ""}`} /><b className="text-xs">{privateCallOtherName}</b><small className="text-xs text-stone-400">{privatePeerConnected ? "na ligação" : privateCall.status === "ringing" ? "aguardando atender" : "conectando…"}</small></span>
              </div>
              <Button variant="danger" className="mx-auto" onClick={() => void endPrivateCall()}><RiPhoneFill className="h-4 w-4 rotate-[135deg]" /> Encerrar</Button>
            </section>}
            <div className="min-h-0 flex-1"><RoomClient ref={directRoomRef} user={profileUser} channel={directChannel} messageScope="direct" navigationSlot={navigationButton} headerActions={headerActions} stageMenuItems={stageMenuItems} authorDirectory={directAuthorDirectory} onOpenParticipantMenu={openParticipantMenu} directPeerName={direct.otherDisplayName} directPeerId={direct.otherUserId} directPeerPresence={friendPresence(direct.otherUserId)} masterVolume={masterVolume} memberVolumes={memberVolumes} micGain={micGain} onOpenProfile={(userId, anchor) => void openProfile(userId, anchor)} onStartPrivateCall={privateCall ? undefined : () => void startPrivateCall(direct)} callRoomId={directChannel.id} activeVoiceChannelId={activeVoicePrivate ? activeVoiceChannelId : ""} voiceSettings={voiceSettings} onMediaStateChange={setMediaState} onVoicePresenceUpsert={upsertRealtimePresence} onVoicePresenceRemove={removeRealtimePresence} onVoiceChannelUnavailable={() => { void endPrivateCall(); void load(); }} onLocalVoiceActivity={handleLocalVoiceActivity} onSpeakingChange={handleSpeakingChange} onCallConnectionStateChange={setDirectCallConnection} mobileVoiceLabel={activeVoiceLabel} mobileVoiceHangupTitle="Encerrar ligação" onMobileVoiceHangup={() => void endPrivateCall()} onToggleMic={toggleVoiceMute} onToggleOutput={toggleOutputMute} audioMenu={quickAudioMenu} onToggleAudioMenu={toggleQuickAudioMenu} soundboardOpen={soundboardOpen} onToggleSoundboard={toggleSoundboardPanel} onFullscreenPopoverHost={setFullscreenPopoverHost} onCallBarPopoverHost={setCallBarPopoverHost} soundboardVolume={soundboardPrefs.volume} soundboardMuted={soundboardPrefs.muted} onSoundboardActivity={markSoundboardActivity} callParticipants={callParticipants} prioritizeSpeakers={callPrioritizeSpeakers} showNonVideoParticipants={callShowNonVideo} qualityReports={qualityReports} /></div>
          </div>}
          {workspaceMode === "friends" && !directChannel && <div className="flex h-full min-h-0 flex-col">
            {/* barra de 49: ícone + "Amigos", divisor vertical, abas e o botão-aba de marca "Adicionar amigo" */}
            <header className="friends-header flex h-[49px] shrink-0 items-center gap-2 border-b border-stone-200 py-2 pl-4 pr-2 leading-5 shadow-sm dark:border-stone-900">{navigationButton}<RiGroupFill className="h-5 w-5 shrink-0 text-stone-400 dark:text-stone-500" /><h1 className="shrink-0 text-base font-medium leading-5">Amigos</h1>
              <span className="mx-2 h-6 w-px shrink-0 bg-stone-300 dark:bg-stone-600" aria-hidden="true" />
              <div className="thin-scroll flex min-w-0 items-center gap-4 overflow-x-auto" role="tablist" aria-label="Filtrar amigos">
                {([["online", "Disponível"], ["all", "Todos"], ["pending", "Pendente"]] as const).map(([tab, label]) => <button type="button" role="tab" key={tab} aria-selected={friendsTab === tab} className={FRIENDS_TAB_CLASS(friendsTab === tab)} onClick={() => setFriendsTab(tab)}>{label}{tab === "pending" && social.incoming.length > 0 && <Badge tone="danger">{social.incoming.length}</Badge>}</button>)}
                <button type="button" role="tab" aria-selected={friendsTab === "add"} className={`flex h-8 shrink-0 items-center rounded-md px-2 text-base font-medium transition-colors ${friendsTab === "add" ? "bg-transparent text-brand-600 dark:text-brand-300" : "bg-brand-500 text-white hover:bg-brand-600"}`} onClick={() => { setFriendsTab("add"); resetFriendFinder(); }}>Adicionar amigo</button>
              </div>
              {headerActions}</header>
            <div className="flex min-h-0 flex-1">
            <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Amigos">
              {friendsTab === "add" ? <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
                <section className="add-friend-panel border-b border-stone-200 px-[30px] py-5 dark:border-white/10">
                  <h2 className="text-base font-semibold leading-5 text-stone-900 dark:text-stone-50">Adicionar amigo</h2>
                  <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">Você pode adicionar amigos com o @nome de usuário deles.</p>
                  <form className={`mt-4 flex h-[52px] items-center gap-3 rounded-lg border bg-stone-100 pl-4 pr-3 transition-colors focus-within:border-brand-500 dark:bg-stone-950 ${friendSearchStatus === "missing" ? "border-danger-500" : friendSearchStatus === "found" && friendSearchResult?.relationship === "outgoing" ? "border-brand-500" : "border-stone-300 dark:border-stone-700"}`} onSubmit={(event) => void submitAddFriend(event)}>
                    <label className="visually-hidden" htmlFor="add-friend-input">@nome de usuário</label>
                    <input id="add-friend-input" className="min-w-0 flex-1 bg-transparent text-base text-stone-900 outline-none placeholder:text-stone-400 dark:text-stone-100 dark:placeholder:text-stone-500" value={friendSearch} onChange={(event) => { setFriendSearch(event.target.value); setFriendSearchStatus("idle"); setFriendSearchResult(null); setFriendSearchError(""); }} maxLength={33} placeholder="@nome de usuário" autoComplete="off" />
                    <Button variant="primary" size="sm" type="submit" disabled={!friendSearch.trim() || friendSearchStatus === "loading"}>{friendSearchStatus === "loading" ? "Enviando…" : "Enviar pedido de amizade"}</Button>
                  </form>
                  {friendSearchStatus === "missing" && <p className="mt-2 text-sm text-danger-600 dark:text-danger-400" role="alert">{friendSearchError || "Hmm, não deu certo. Confira se o @nome está escrito certinho."}</p>}
                  {friendSearchStatus === "found" && friendSearchResult && <p className={`mt-2 flex flex-wrap items-center gap-2 text-sm ${friendSearchResult.relationship === "outgoing" ? "text-brand-700 dark:text-brand-400" : "text-stone-600 dark:text-stone-300"}`} role="status">{friendSearchResult.relationship === "outgoing" ? <>Pronto! Seu pedido de amizade para <b>{friendSearchResult.displayName}</b> foi enviado.</> : friendSearchResult.relationship === "friend" ? <>Você e <b>{friendSearchResult.displayName}</b> já são amigos.<Button size="sm" onClick={() => void startDirect(friendSearchResult)}><RiChat3Fill className="h-3.5 w-3.5" /> Conversar</Button></> : <><b>{friendSearchResult.displayName}</b> já enviou um pedido para você.<Button size="sm" onClick={() => setFriendsTab("pending")}>Ver pendentes</Button></>}</p>}
                </section>
                <div className="grid justify-items-center gap-3 px-8 py-16 text-center"><span className="grid h-20 w-20 place-items-center rounded-full bg-stone-100 text-stone-400 dark:bg-white/5 dark:text-stone-500"><RiUserAddFill className="h-10 w-10" /></span><p className="max-w-sm text-sm text-stone-500 dark:text-stone-400">O pedido só chega para quem tem exatamente esse @nome. Ninguém aparece em lista pública.</p></div>
              </div> : <>
              <form className="relative mx-[30px] mt-4 shrink-0" onSubmit={(event) => event.preventDefault()}>
                <label htmlFor="friends-filter"><RiSearchFill className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><span className="visually-hidden">Buscar amigos</span></label>
                <TextInput id="friends-filter" className="pl-9" value={friendsFilter} onChange={(event) => setFriendsFilter(event.target.value)} placeholder="Buscar" autoComplete="off" />
              </form>
              {friendsTab === "pending" ? <>
                <h2 className="shrink-0 px-[30px] pb-2 pt-6 text-xs font-semibold leading-4 text-stone-500 dark:text-stone-400">Pendentes<span className="ml-1.5 font-normal tabular-nums text-stone-400 dark:text-stone-500">{friendsHubIncoming.length + friendsHubOutgoing.length}</span></h2>
                {!booted ? <ListRowSkeleton className="px-5" rows={3} subtitle label="Carregando pedidos" /> : friendsHubIncoming.length === 0 && friendsHubOutgoing.length === 0 ? <FriendsEmptyState icon={<RiUserAddFill className="h-10 w-10" />} title="Nenhum pedido pendente" text="Quando alguém pedir sua amizade, o pedido aparece aqui. Você também pode procurar alguém pelo @nome." action={<Button variant="primary" size="sm" onClick={() => setFriendsTab("add")}><RiUserAddFill className="h-4 w-4" /> Adicionar amigo</Button>} /> : <ul className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-4" aria-label="Pedidos pendentes">
                  {friendsHubIncoming.map((request) => <li className={FRIEND_ROW_CLASS} key={request.id}>
                    <button type="button" className="shrink-0 rounded-full" onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} size="sm" /></button>
                    <span className="min-w-0 flex-1"><span className="flex min-w-0 items-baseline gap-1"><b className="truncate text-base font-semibold leading-5">{request.displayName}</b><small className="hidden truncate text-sm text-stone-500 group-hover:inline dark:text-stone-400">@{request.username}</small></span><small className="block truncate text-sm leading-4 text-stone-500 dark:text-stone-400">Pedido de amizade recebido</small></span>
                    <span className="flex shrink-0 gap-2.5"><button type="button" className={`${FRIEND_ACTION_CLASS} hover:!text-brand-600 dark:hover:!text-brand-400`} onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`} data-tooltip="Aceitar"><RiCheckFill className="h-5 w-5" /></button><button type="button" className={`${FRIEND_ACTION_CLASS} hover:!text-danger-600 dark:hover:!text-danger-400`} onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`} data-tooltip="Recusar"><RiCloseFill className="h-5 w-5" /></button></span>
                  </li>)}
                  {friendsHubOutgoing.map((request) => <li className={FRIEND_ROW_CLASS} key={request.id}>
                    <button type="button" className="shrink-0 rounded-full" onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} size="sm" /></button>
                    <span className="min-w-0 flex-1"><span className="flex min-w-0 items-baseline gap-1"><b className="truncate text-base font-semibold leading-5">{request.displayName}</b><small className="hidden truncate text-sm text-stone-500 group-hover:inline dark:text-stone-400">@{request.username}</small></span><small className="block truncate text-sm leading-4 text-stone-500 dark:text-stone-400">Pedido de amizade enviado</small></span>
                  </li>)}
                </ul>}
              </> : <>
                <h2 className="shrink-0 px-[30px] pb-2 pt-6 text-xs font-semibold leading-4 text-stone-500 dark:text-stone-400">{friendsTab === "online" ? "Disponíveis" : "Todos os amigos"}<span className="ml-1.5 font-normal tabular-nums text-stone-400 dark:text-stone-500">{friendsHubList.length}</span></h2>
                {!booted ? <ListRowSkeleton className="px-5" rows={7} subtitle label="Carregando amigos" /> : friendsHubList.length === 0 ? <FriendsEmptyState icon={<RiGroupFill className="h-10 w-10" />} title={social.friends.length === 0 ? "Ainda não há amigos por aqui" : friendsTab === "online" ? "Ninguém disponível agora" : "Nenhum amigo encontrado"} text={social.friends.length === 0 ? "Adicione alguém pelo @nome de usuário." : friendsTab === "online" ? "Quando seus amigos ficarem disponíveis, eles aparecem aqui." : "Tente outro nome na busca."} action={social.friends.length === 0 ? <Button variant="primary" size="sm" onClick={() => setFriendsTab("add")}><RiUserAddFill className="h-4 w-4" /> Adicionar amigo</Button> : undefined} /> : <ul className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-4" aria-label="Amigos">
                  {friendsHubList.map((friend) => <li key={friend.id} className={FRIEND_ROW_CLASS}>
                    <button type="button" className="shrink-0 rounded-full" onClick={() => void openProfile(friend.id)} aria-label={`Ver perfil de ${friend.displayName}`}><PresenceRing status={friend.presenceStatus} dotClassName="!h-3 !w-3 !ring-[3px] !ring-white group-hover:!ring-stone-100 dark:!ring-stone-800 dark:group-hover:!ring-stone-700"><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} size="sm" /></PresenceRing></button>
                    <button type="button" className="min-w-0 flex-1 self-stretch text-left" onClick={() => void startDirect(friend)} aria-label={`Abrir conversa com ${friend.displayName}`}><span className="flex min-w-0 items-baseline gap-1"><b className="truncate text-base font-semibold leading-5">{friend.displayName}</b><small className="hidden truncate text-sm text-stone-500 group-hover:inline dark:text-stone-400">@{friend.username}</small></span><small className="block truncate text-sm leading-4 text-stone-500 dark:text-stone-400">{friendActivity.get(friend.id) ?? PRESENCE_LABELS[friend.presenceStatus]}</small></button>
                    <span className="relative flex shrink-0 gap-2.5">
                      <button type="button" className={FRIEND_ACTION_CLASS} onClick={() => void startDirect(friend)} aria-label={`Enviar mensagem para ${friend.displayName}`} title="Enviar mensagem" data-tooltip="Mensagem"><RiChat3Fill className="h-5 w-5" /></button>
                      <button type="button" className={`friend-more-trigger ${FRIEND_ACTION_CLASS}`} aria-haspopup="menu" aria-expanded={friendMenuFor === friend.id} aria-label={`Mais opções para ${friend.displayName}`} data-tooltip="Mais opções" onClick={() => setFriendMenuFor((current) => current === friend.id ? "" : friend.id)}><RiMore2Fill className="h-5 w-5" /></button>
                      {friendMenuFor === friend.id && <div className="friend-more-menu absolute right-0 top-full z-[600] animate-menu-in origin-top-right mt-1 grid w-52 gap-0.5 rounded-lg border border-stone-200 bg-white p-1.5 shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="menu">
                        <button type="button" role="menuitem" className={`${SERVER_MENU_ITEM} disabled:pointer-events-none disabled:opacity-50`} disabled={Boolean(privateCall)} onClick={() => void callFriend(friend)}><RiPhoneFill className="h-4 w-4 shrink-0" /><span className="flex-1">Iniciar chamada de voz</span></button>
                        <button type="button" role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-danger-600 hover:bg-danger-600 hover:text-white dark:text-danger-400 dark:hover:bg-danger-600 dark:hover:text-white" onClick={() => requestFriendRemoval(friend)}><RiCloseFill className="h-4 w-4 shrink-0" /><span className="flex-1">Remover amizade</span></button>
                      </div>}
                    </span>
                  </li>)}
                </ul>}
              </>}
              </>}
            </section>
            {/* "Ativo agora": coluna de 360 só a partir de 1200 de largura, como na referência */}
            <aside className="active-now thin-scroll hidden w-[360px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-stone-200 p-4 min-[1200px]:flex dark:border-white/10" aria-label="Ativo agora">
              <h2 className="text-xl font-bold leading-6 text-stone-900 dark:text-stone-50">Ativo agora</h2>
              {!booted ? <ListRowSkeleton rows={3} subtitle label="Carregando atividade" /> : activeFriends.length === 0 ? <div className="grid justify-items-center gap-1 px-4 py-4 text-center"><b className="text-base font-semibold leading-5">Está tranquilo por enquanto…</b><p className="text-sm text-stone-500 dark:text-stone-400">Quando um amigo entrar numa sala de voz ou numa ligação, a atividade aparece aqui.</p></div> : <ul className="grid gap-4">{activeFriends.map(({ friend, room, streaming }) => <li key={friend.id}><article className="grid gap-3 rounded-lg border border-stone-200 bg-stone-50 p-4 dark:border-white/10 dark:bg-stone-900">
                <button type="button" className="flex min-w-0 items-center gap-3 text-left" onClick={() => void openProfile(friend.id)} aria-label={`Ver perfil de ${friend.displayName}`}><PresenceRing status={friend.presenceStatus} dotClassName="!ring-stone-50 dark:!ring-stone-900"><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} size="sm" /></PresenceRing><span className="min-w-0 flex-1"><b className="block truncate text-base font-semibold leading-5">{friend.displayName}</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">{room ? (streaming ? "Transmitindo agora" : "Em uma sala de voz") : "Em ligação com você"}</small></span>{room?.server.iconUrl ? <ProfileAvatar name={room.server.name} url={room.server.iconUrl} size="sm" className="!rounded-lg" /> : null}</button>
                {room ? <div className="flex items-center gap-2 rounded-lg bg-white p-2 dark:bg-stone-950"><RiVolumeUpFill className="h-5 w-5 shrink-0 text-stone-400" /><span className="min-w-0 flex-1"><b className="block truncate text-sm">{room.channel.name}</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">{room.server.name}</small></span><Button size="sm" variant={activeVoiceChannelId === room.channel.id ? "secondary" : "primary"} onClick={() => void joinFriendRoom(room)}>{activeVoiceChannelId === room.channel.id ? "Abrir" : "Entrar"}</Button></div> : <Button size="sm" className="w-full" onClick={focusActiveVoice}><RiPhoneFill className="h-4 w-4" /> Abrir ligação</Button>}
              </article></li>)}</ul>}
            </aside>
            </div>
          </div>}
          <div style={{ display: workspaceMode === "servers" ? undefined : "none" }} className="h-full min-h-0 overflow-hidden">
          {!booted && <MessageSkeleton rows={7} />}
          {channel && server ? <RoomClient ref={roomRef} user={profileUser} channel={channel} canModerateMessages={canManageServer} callRoomId={channel.id} navigationSlot={navigationButton} headerActions={headerActions} stageMenuItems={stageMenuItems} channelTopic={channelTopic} authorDirectory={authorDirectory} onInviteToCall={channel.kind === "voice" && !activeVoicePrivate && channel.id === activeVoiceChannelId ? () => void copyInviteLink(channel.id) : undefined} onOpenParticipantMenu={openParticipantMenu}activeVoiceChannelId={activeVoicePrivate ? "" : activeVoiceChannelId} masterVolume={masterVolume} memberVolumes={memberVolumes} micGain={micGain} voiceSettings={voiceSettings} onOpenProfile={(userId, anchor) => void openProfile(userId, anchor)} onOpenMembers={() => void openMembers()} membersPanelOpen={membersOpen} onMediaStateChange={setMediaState} onVoicePresenceUpsert={upsertRealtimePresence} onVoicePresenceRemove={removeRealtimePresence} onVoiceChannelUnavailable={() => { void leaveVoice(); void load(); }} onLocalVoiceActivity={handleLocalVoiceActivity} onSpeakingChange={handleSpeakingChange} onCallConnectionStateChange={setServerCallConnection} mobileVoiceLabel={activeVoiceLabel} mobileVoiceHangupTitle="Desconectar" onMobileVoiceHangup={() => void leaveVoice()} onToggleMic={toggleVoiceMute} onToggleOutput={toggleOutputMute} audioMenu={quickAudioMenu} onToggleAudioMenu={toggleQuickAudioMenu} soundboardOpen={soundboardOpen} onToggleSoundboard={toggleSoundboardPanel} onFullscreenPopoverHost={setFullscreenPopoverHost} onCallBarPopoverHost={setCallBarPopoverHost} onReturnToCall={focusActiveVoice} soundboardVolume={soundboardPrefs.volume} soundboardMuted={soundboardPrefs.muted} onSoundboardActivity={markSoundboardActivity} callParticipants={callParticipants} prioritizeSpeakers={callPrioritizeSpeakers} showNonVideoParticipants={callShowNonVideo} qualityReports={qualityReports} /> : <div className="flex h-full min-h-0 flex-col"><header className="flex h-[49px] shrink-0 items-center gap-2 border-b border-stone-200 py-2 pl-4 pr-2 shadow-sm dark:border-stone-900">{navigationButton}<b className="text-base font-semibold md:hidden">Dispeak</b>{headerActions}</header><div className="grid flex-1 place-content-center p-6 text-center"><h1 className="font-display text-xl text-stone-500 dark:text-stone-400">Crie ou entre em um servidor</h1><p className="mt-1 text-sm text-stone-400">Servidores são privados e aparecem somente para membros. Use o botão + na barra à esquerda ou abra um convite.</p></div></div>}
          </div>
        </section>
        {membersOpen && workspaceMode === "servers" && <button type="button" className="fixed inset-0 z-40 bg-stone-950/30 lg:hidden" aria-label="Fechar membros" onClick={closeMembersModal} />}
        <aside className={`fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col border-l border-stone-200 bg-stone-100 shadow-2xl transition-transform lg:static lg:z-auto lg:w-60 lg:max-w-none lg:shadow-none dark:border-stone-950/60 dark:bg-stone-900 ${membersOpen && workspaceMode === "servers" ? "translate-x-0" : "translate-x-full lg:hidden"}`} id="server-members-panel" aria-label="Membros" aria-hidden={!(membersOpen && workspaceMode === "servers")}>
          <header className="flex h-[49px] shrink-0 items-center justify-between gap-2 border-b border-stone-200 py-2 pl-4 pr-2 dark:border-stone-950/60"><span className="flex min-w-0 items-center gap-2 text-sm font-semibold"><RiGroupFill className="h-4 w-4 shrink-0 text-stone-400 dark:text-stone-500" /><span className="truncate">Membros</span>{members.length > 0 && <span className="font-normal text-stone-400">{members.length}</span>}</span><IconButton size="sm" className="lg:hidden" onClick={closeMembersModal} aria-label="Fechar membros" title="Fechar"><RiCloseFill className="h-4 w-4" /></IconButton></header>
          {/* lista: grupos por cargo separado → Disponível → Offline (ver member-list.tsx e server-roles.ts) */}
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pb-3">
            {membersLoading || members.length === 0 ? (booted ? <DeferredSkeleton><MemberListSkeleton /></DeferredSkeleton> : <MemberListSkeleton />) : <MemberList members={members} roles={serverRoles} activityFor={(member) => memberVoiceActivity.get(member.id) ?? ""} onOpenProfile={(member, anchor) => void openProfile(member.id, anchor)} />}
            <div className="px-2 pt-4">{!membersLoading && social.friends.filter((friend) => !members.some((member) => member.id === friend.id)).length > 0 && <section><h2 className="mb-1 px-2 text-xs font-semibold text-stone-500 dark:text-stone-400">Convidar amigos</h2>{social.friends.filter((friend) => !members.some((member) => member.id === friend.id)).map((friend) => <article key={friend.id} className="flex items-center gap-2.5 px-2 py-1.5"><button onClick={() => void openProfile(friend.id)} aria-label={`Ver perfil de ${friend.displayName}`}><ProfileAvatar name={friend.displayName} url={friend.avatarUrl} accent={friend.accentColor} /></button><span className="min-w-0 flex-1"><b className="block truncate text-sm">{friend.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{friend.username}</small></span><IconButton size="sm" disabled={invitingFriendId === friend.id} onClick={() => void inviteFriendToServer(friend)} aria-label={`Convidar ${friend.displayName} para o servidor`} title={invitingFriendId === friend.id ? "Enviando…" : "Convidar"}><RiSendPlaneFill className="h-3.5 w-3.5" /></IconButton></article>)}</section>}</div>
            <FormError>{error}</FormError>
          </div>
        </aside>
      </div>
      {privateCall?.status === "ringing" && privateCall.calleeId === user.id && <Dialog open onClose={() => void rejectPrivateCall()} title="Ligação recebida" description="Chamada privada" footer={<><Button className="flex-1" variant="danger" onClick={() => void rejectPrivateCall()}><RiPhoneFill className="h-4 w-4 rotate-[135deg]" /> Recusar</Button><Button className="flex-1" variant="primary" onClick={() => void acceptPrivateCall()}><RiPhoneFill className="h-4 w-4" /> Atender</Button></>}>
        <div className="grid justify-items-center gap-2 text-center">
          <i className="grid h-16 w-16 place-items-center rounded-full bg-brand-500 text-lg font-bold text-white">{initials(privateCall.callerDisplayName)}</i>
          <b className="text-base/5 font-semibold text-stone-900 dark:text-stone-100">{privateCall.callerDisplayName}</b>
          <p className="text-sm text-stone-500 dark:text-stone-400">está ligando para você…</p>
        </div>
      </Dialog>}
      <Dialog open={dialog === "text" || dialog === "voice"} onClose={() => { setDialog(null); setError(""); }} title={`Criar sala de ${dialog === "text" ? "texto" : "voz"}`} description={`A sala aparece na lista de ${dialog === "text" ? "texto" : "voz"} do servidor.`} footer={<Button className="w-full" variant="primary" type="submit" form="create-dialog-form">Criar</Button>}>
        <form id="create-dialog-form" className="grid gap-3.5" onSubmit={createChannel}>
          <label className="grid gap-2 text-sm/[18px] font-medium text-stone-600 dark:text-stone-300">Nome da sala<TextInput name="name" minLength={2} maxLength={60} required /></label>
          <FormError>{error}</FormError>
        </form>
      </Dialog>
      <Dialog open={Boolean(renameTarget)} onClose={() => { if (!renaming) { setRenameTarget(null); setError(""); } }} closeDisabled={renaming} title="Renomear sala" footer={<><Button disabled={renaming} onClick={() => { setRenameTarget(null); setError(""); }}>Cancelar</Button><Button variant="primary" type="submit" form="rename-channel-form" disabled={renaming}>{renaming ? "Salvando…" : "Salvar"}</Button></>}>
        <form id="rename-channel-form" className="grid gap-3.5" onSubmit={renameChannel}>
          <label className="grid gap-2 text-sm/[18px] font-medium text-stone-600 dark:text-stone-300">Nome da sala<TextInput name="name" key={renameTarget?.id} defaultValue={renameTarget?.name} minLength={2} maxLength={60} required /></label>
          <FormError>{error}</FormError>
        </form>
      </Dialog>
      <CreateServerDialog open={dialog === "server"} draft={newServerDraft} uploading={profileUploading === "new-server-icon" ? "server-icon" : profileUploading === "new-server-banner" ? "server-banner" : null} creating={creatingServer} error={error} onDraftChange={(patch) => setNewServerDraft((current) => ({ ...current, ...patch }))} onPickAsset={(file, kind) => prepareProfileAsset(file, kind === "server-icon" ? "new-server-icon" : "new-server-banner")} onSubmit={() => void createServer()} onClose={() => { setDialog(null); setError(""); }} />
      <SettingsLayer open={settingsOpen && Boolean(settingsDraft)} user={profileUser} section={settingsSection} onSectionChange={setSettingsSection} onEditProfile={openProfileEditor} onLogout={onLogout} mobileStartsOnMenu={settingsMobileMenu} onClose={closeSettingsModal}>
        {settingsSection === "account" && <>
          <SettingsBlock title="Conta" description="Para mudar nome de exibição, avatar, banner e bio, use “Editar perfil” no topo do menu.">
            <div className="grid gap-4 rounded-lg border border-stone-200 p-4 dark:border-stone-700">
            <div className="grid gap-1"><h2 className={SETTINGS_FIELD_LABEL}>Nome de usuário</h2><p className={SETTINGS_HINT}>@{profileUser.username}</p></div>
            <div className="grid gap-1"><h2 className={SETTINGS_FIELD_LABEL}>E-mail</h2><p className={SETTINGS_HINT}>{profileUser.email}</p></div>
            {formatMemberSince(profileUser.createdAt) && <div className="grid gap-1"><h2 className={SETTINGS_FIELD_LABEL}>Membro desde</h2><p className={SETTINGS_HINT}>{formatMemberSince(profileUser.createdAt)}</p></div>}
            </div>
          </SettingsBlock>
          <SettingsBlock title="Senha" description="Ao alterar, os outros aparelhos saem da conta. Este continua conectado.">
            <ChangePasswordForm email={profileUser.email} onChanged={() => setNotice("Senha alterada.")} />
          </SettingsBlock>
          <SettingsBlock title="Sessões" description="Encerra a sessão em todos os aparelhos onde você está logado, inclusive este.">
            <Button type="button" variant={logoutAllConfirming ? "danger" : "secondary"} className="w-fit" onClick={() => void logoutAllDevices()}>{logoutAllConfirming ? "Clique de novo para confirmar" : "Sair de todos os dispositivos"}</Button>
          </SettingsBlock>
        </>}
        {settingsSection === "appearance" && <AppearanceSettings themeChoice={themeChoice} onThemeChange={changeTheme} />}
        {settingsSection === "accessibility" && <AccessibilitySettings />}
        {settingsSection === "chat" && <ChatSettings />}
        {settingsSection === "notifications" && <NotificationSettings />}
        {settingsSection === "privacy" && <PrivacySettings />}
        {settingsSection === "keybinds" && <KeybindSettings />}
        {settingsSection === "advanced" && <AdvancedSettings userId={profileUser.id} />}
        {settingsSection === "voice" && settingsDraft && <><fieldset className="grid gap-5"><legend className="float-left mb-1 w-full text-lg/[1.3] font-semibold text-stone-900 dark:text-stone-50">Dispositivos e processamento</legend>
          <label className={`grid gap-2 ${SETTINGS_FIELD_LABEL}`}>Microfone{devicesLoading ? <Skeleton className="h-10 w-full" /> : <Select value={selectedMicrophone} onChange={(event) => { settingsDirtyRef.current = true; if (activeVoiceChannelId) void changeMicrophone(event.target.value); else setSelectedMicrophone(event.target.value); }}>{microphones.length ? microphones.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>) : <option value="">padrão do sistema</option>}</Select>}</label>
          {outputSelectable ? <label className={`grid gap-2 ${SETTINGS_FIELD_LABEL}`}>Saída de áudio{devicesLoading ? <Skeleton className="h-10 w-full" /> : <Select value={selectedOutput} onChange={(event) => { settingsDirtyRef.current = true; changeOutputDevice(event.target.value); }}><option value="">Padrão do sistema</option>{outputDevices.filter((item) => item.deviceId !== "default").map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>)}</Select>}<small className="text-sm font-normal text-stone-400">Vozes, transmissões, sessão, soundboard e sons do Dispeak tocam aqui.</small></label>
            : <p className={SETTINGS_HINT}>Seu navegador não permite escolher a saída de áudio.</p>}
          {activeVoiceChannelId && <label className={`grid gap-2 ${SETTINGS_FIELD_LABEL}`}><span className="flex items-center gap-2">{masterVolume === 0 ? <RiVolumeMuteFill className="h-5 w-5" /> : <RiVolumeUpFill className="h-5 w-5" />}Volume da chamada</span><input className="range-slider text-brand-500" type="range" min={0} max={100} value={Math.round(masterVolume * 100)} onChange={(event) => changeMasterVolume(Number(event.target.value) / 100)} aria-label="Volume da chamada" /><small className="text-sm font-normal text-stone-400">{Math.round(masterVolume * 100)}%</small></label>}
          <label className={`grid gap-2 ${SETTINGS_FIELD_LABEL}`}>Volume de entrada<input className="range-slider text-brand-500" type="range" min={0} max={200} value={Math.round(micGain * 100)} onChange={(event) => changeMicGain(Number(event.target.value) / 100)} aria-label="Volume de entrada" /><small className="text-sm font-normal text-stone-400">{Math.round(micGain * 100)}%</small></label>
          <div className="grid gap-2">
            <span className={SETTINGS_FIELD_LABEL}>Modo de processamento</span>
            <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Modo de processamento da voz">
              {VOICE_PROCESSING_MODE_ORDER.map((mode) => <button type="button" role="radio" aria-checked={settingsDraft.processingMode === mode} key={mode} className={`h-8 rounded-lg px-2.5 text-sm font-medium ${settingsDraft.processingMode === mode ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-300 dark:hover:bg-white/10"}`} onClick={() => patchVoiceDraft({ processingMode: mode })}>{VOICE_PROCESSING_MODE_LABELS[mode]}</button>)}
            </div>
            <p className={SETTINGS_HINT}>{VOICE_PROCESSING_MODE_DESCRIPTIONS[settingsDraft.processingMode]}</p>
          </div>
          <div className="grid gap-2">
            <span className={SETTINGS_FIELD_LABEL}>Supressão de ruído</span>
            <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Supressor de ruído">
              {suppressorOptions.map((kind) => <button type="button" role="radio" aria-checked={settingsDraft.suppressor === kind} disabled={settingsDraft.processingMode === "studio"} key={kind} className={`h-8 truncate rounded-lg px-2.5 text-sm font-medium disabled:opacity-50 ${settingsDraft.suppressor === kind ? "bg-brand-500 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-white/5 dark:text-stone-300 dark:hover:bg-white/10"}`} onClick={() => patchVoiceDraft({ suppressor: kind })}>{NOISE_SUPPRESSOR_LABELS[kind]}</button>)}
            </div>
            <p className={SETTINGS_HINT}>{settingsDraft.processingMode === "studio" ? "No modo Estúdio o som vai sem processamento nenhum." : NOISE_SUPPRESSOR_DESCRIPTIONS[settingsDraft.suppressor]}</p>
          </div>
          <div className="grid gap-2"><InlineLabel className="!text-sm" data-tooltip={settingsDraft.processingMode === "custom" ? undefined : "Escolha o modo Personalizado para mudar"}><input type="checkbox" className="accent-brand-500 disabled:opacity-50" checked={settingsDraft.processingMode === "studio" ? false : settingsDraft.processingMode === "voice" ? true : settingsDraft.echoCancellation} disabled={settingsDraft.processingMode !== "custom"} onChange={(event) => patchVoiceDraft({ echoCancellation: event.target.checked })} /> Cancelamento de eco</InlineLabel><InlineLabel className="!text-sm" data-tooltip={settingsDraft.processingMode === "studio" ? "No modo Estúdio não há processamento" : undefined}><input type="checkbox" className="accent-brand-500 disabled:opacity-50" checked={settingsDraft.processingMode !== "studio" && settingsDraft.autoGainControl} disabled={settingsDraft.processingMode === "studio"} onChange={(event) => patchVoiceDraft({ autoGainControl: event.target.checked })} /> Ganho automático do microfone</InlineLabel></div>
          {settingsDraft.processingMode !== "studio" && <div className="grid gap-3">
            <div className="flex items-center justify-between gap-4">
              <span className="grid gap-1"><span id="voice-auto-sensitivity-label" className={SETTINGS_FIELD_LABEL}>Determinar sensibilidade automaticamente</span><small className={SETTINGS_HINT}>O Dispeak mede o ruído do ambiente e só abre o microfone quando você fala acima dele.</small></span>
              <button type="button" role="switch" aria-checked={settingsDraft.autoSensitivity} aria-labelledby="voice-auto-sensitivity-label" className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${settingsDraft.autoSensitivity ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-600"}`} onClick={() => patchVoiceDraft({ autoSensitivity: !settingsDraft.autoSensitivity })}><i className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm left-0.5 transition-transform duration-160 ease-in-out ${settingsDraft.autoSensitivity ? "translate-x-4" : ""}`} aria-hidden="true" /></button>
            </div>
            {!settingsDraft.autoSensitivity && <div className="grid gap-2">
              <label className={`grid gap-2 ${SETTINGS_FIELD_LABEL}`}>Sensibilidade de entrada<input className="range-slider text-brand-500" type="range" min={0} max={100} value={settingsDraft.sensitivity} onChange={(event) => patchVoiceDraft({ sensitivity: Number(event.target.value) })} aria-label="Sensibilidade de entrada" aria-valuetext={`${settingsDraft.sensitivity} (limiar ${(20 * Math.log10(sensitivityToGateThreshold(settingsDraft.sensitivity))).toFixed(0)} dBFS)`} /></label>
              {/* medidor ao vivo (relatórios do gate) com o marcador do limiar: o que passa do marcador abre o microfone */}
              <div className="relative h-2 overflow-visible rounded-full bg-stone-200 dark:bg-stone-700" role="meter" aria-label="Nível do microfone em relação à sensibilidade" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(gateMeter?.level ?? 0)}>
                <span className={`absolute inset-0 origin-left rounded-full transition-transform duration-75 ease-out ${gateMeter && gateMeter.level >= settingsDraft.sensitivity ? "bg-brand-500 dark:bg-brand-400" : "bg-warn-500 dark:bg-warn-400"}`} style={{ transform: `scaleX(${Math.min(100, Math.max(0, gateMeter?.level ?? 0)) / 100})` }} />
                <span className="absolute -inset-y-1 w-0.5 rounded-full bg-stone-900 dark:bg-stone-50" style={{ left: `calc(${settingsDraft.sensitivity}% - 1px)` }} aria-hidden="true" />
              </div>
              <small className={SETTINGS_HINT}>{activeVoiceChannelId ? "Fale normalmente: a barra precisa passar do marcador quando você fala e ficar abaixo dele no silêncio." : "Entre numa sala de voz para ver o nível do seu microfone aqui."}</small>
            </div>}
          </div>}
        </fieldset>
        <fieldset className="mt-6 grid gap-2 border-t border-stone-200 pt-6 dark:border-stone-700"><legend className="float-left mb-1 w-full text-lg/[1.3] font-semibold text-stone-900 dark:text-stone-50 !mb-2">Ao entrar em uma chamada</legend>
          <InlineLabel className="!text-sm"><input type="checkbox" className="accent-brand-500" checked={joinMicMuted} disabled={joinOutputMuted} onChange={(event) => updateJoinMicMuted(event.target.checked)} /> Entrar com microfone mudo</InlineLabel>
          <InlineLabel className="!text-sm"><input type="checkbox" className="accent-brand-500" checked={joinOutputMuted} onChange={(event) => { if (event.target.checked) updateJoinMicMuted(true); updateJoinOutputMuted(event.target.checked); }} /> Entrar sem ouvir áudio</InlineLabel>
        </fieldset>
        <fieldset className="call-grid-settings mt-6 grid gap-4 border-t border-stone-200 pt-6 dark:border-stone-700"><legend className="float-left mb-1 w-full text-lg/[1.3] font-semibold text-stone-900 dark:text-stone-50">Grade da chamada</legend>
          {([
            { id: "call-prioritize-speakers", label: "Priorizar quem está falando", hint: "Quem transmite a tela ou está falando (ou falou nos últimos segundos) sobe para o começo da grade e da fileira de membros.", checked: callPrioritizeSpeakers, onChange: updateCallPrioritizeSpeakers },
            { id: "call-show-non-video", label: "Mostrar participantes sem vídeo", hint: "Desligado, a grade mostra só as telas transmitidas e as webcams ligadas.", checked: callShowNonVideo, onChange: updateCallShowNonVideo },
          ]).map((option) => <div key={option.id} className="flex items-center justify-between gap-4">
            <span className="grid gap-1"><span id={`${option.id}-label`} className={SETTINGS_FIELD_LABEL}>{option.label}</span><small className={SETTINGS_HINT}>{option.hint}</small></span>
            <button type="button" role="switch" aria-checked={option.checked} aria-labelledby={`${option.id}-label`} className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${option.checked ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-600"}`} onClick={() => option.onChange(!option.checked)}><i className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm left-0.5 transition-transform duration-160 ease-in-out ${option.checked ? "translate-x-4" : ""}`} aria-hidden="true" /></button>
          </div>)}
        </fieldset>
        <fieldset className="quality-report-settings mt-6 grid gap-4 border-t border-stone-200 pt-6 dark:border-stone-700"><legend className="float-left mb-1 w-full text-lg/[1.3] font-semibold text-stone-900 dark:text-stone-50">Qualidade da transmissão</legend>
          <div className="flex items-center justify-between gap-4">
            <span className="grid gap-1"><span id="quality-report-label" className={SETTINGS_FIELD_LABEL}>Enviar relatório automático quando a transmissão estiver ruim</span><small className={SETTINGS_HINT}>Quando a tela compartilhada trava de verdade por rede ou desempenho, cerca de 3 minutos de estatísticas técnicas (perda de pacotes, quadros por segundo, banda) vão para o dono do Dispeak. Nunca imagem, som ou endereço de rede.</small></span>
            <button type="button" role="switch" aria-checked={qualityReports} aria-labelledby="quality-report-label" className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${qualityReports ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-600"}`} onClick={() => updateQualityReports(!qualityReports)}><i className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm left-0.5 transition-transform duration-160 ease-in-out ${qualityReports ? "translate-x-4" : ""}`} aria-hidden="true" /></button>
          </div>
        </fieldset></>}
        {!profileEditorOpen && <FormError>{error}</FormError>}
      </SettingsLayer>
      <ProfileEditor open={profileEditorOpen} suspended={Boolean(imageCrop)} user={profileUser} draft={profileDraft} dirty={profileDirty} saving={profileSaving} uploading={profileUploading === "avatar" || profileUploading === "banner" ? profileUploading : null} error={error} onDraftChange={(patch) => setProfileDraft((current) => ({ ...current, ...patch }))} onPickAsset={prepareProfileAsset} onRemoveAsset={(kind) => setProfileDraft((current) => ({ ...current, [kind === "avatar" ? "avatarUrl" : "bannerUrl"]: "" }))} onSave={() => void saveProfile()} onReset={resetProfileDraft} onClose={closeProfileEditor} />
      {server && serverDraft && <ServerSettingsLayer open={serverSettingsOpen} suspended={Boolean(imageCrop)} server={server} draft={serverDraft} dirty={serverDraftDirty(serverDraft, server)} saving={settingsSaving} uploading={profileUploading === "server-icon" || profileUploading === "server-banner" ? profileUploading : null} error={error} memberCount={membersLoading || !members.length ? undefined : members.length} roles={serverRoles} rolesLoading={membersLoading} onRolesChange={setServerRoles} onDraftChange={(patch) => setServerDraft((current) => current ? { ...current, ...patch } : current)} onPickAsset={prepareProfileAsset} onSave={() => void saveServerProfile()} onReset={resetServerDraft} onDelete={server.ownerId === user.id ? requestServerDeletionFromSettings : undefined} onClose={closeServerSettingsModal} />}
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
          {social.incoming.length > 0 && <section><h2 className="mb-1.5 text-xs font-semibold text-stone-400">Solicitações recebidas</h2>{social.incoming.map((request) => <article key={request.id} className="flex items-center gap-2.5 py-1.5"><button onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span className="min-w-0 flex-1"><b className="block text-sm">{request.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{request.username}</small></span><IconButton size="sm" className="text-brand-600" onClick={() => void respondFriendRequest(request.id, true)} aria-label={`Aceitar ${request.displayName}`}><RiCheckboxCircleFill className="h-3.5 w-3.5" /></IconButton><IconButton size="sm" className="text-danger-600" onClick={() => void respondFriendRequest(request.id, false)} aria-label={`Recusar ${request.displayName}`}><RiCloseFill className="h-3.5 w-3.5" /></IconButton></article>)}</section>}
          {social.outgoing.length > 0 && <section><h2 className="mb-1.5 text-xs font-semibold text-stone-400">Aguardando resposta</h2>{social.outgoing.map((request) => <article key={request.id} className="flex items-center gap-2.5 py-1.5"><button onClick={() => void openProfile(request.userId)} aria-label={`Ver perfil de ${request.displayName}`}><ProfileAvatar name={request.displayName} url={request.avatarUrl} /></button><span><b className="block text-sm">{request.displayName}</b><small className="text-xs text-stone-500 dark:text-stone-400">@{request.username}</small></span></article>)}</section>}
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
      {profileOpening && !profileView && <DeferredSkeleton><aside className="profile-card-popover fixed z-[600] animate-menu-in origin-top-left w-[min(305px,calc(100vw-20px))] overflow-hidden rounded-md border-[2.5px] border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" style={profileAnchor ? { left: profileAnchor.left, top: profileAnchor.top } : undefined}><ProfileCardSkeleton /></aside></DeferredSkeleton>}
      {profileView && <aside className="profile-card-popover thin-scroll fixed z-[600] animate-menu-in origin-top-left max-h-[calc(100dvh-20px)] w-[min(305px,calc(100vw-20px))] overflow-y-auto overflow-x-hidden rounded-md border-[2.5px] border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="dialog" aria-label={`Perfil de ${profileView.displayName}`} style={profileAnchor ? { left: profileAnchor.left, top: profileAnchor.top } : undefined}>
        <button className="absolute right-2 top-2 z-10 rounded-full bg-black/30 p-1.5 text-white hover:bg-black/50" onClick={() => { setProfileView(null); setProfileAnchor(null); }} aria-label="Fechar perfil"><RiCloseFill className="h-3.5 w-3.5" /></button>
        {(() => {
          /* "Cargos" só no contexto de um servidor em que a pessoa é membro */
          const serverMember = workspaceMode === "servers" ? members.find((member) => member.id === profileView.id) : undefined;
          return <ProfileCard profile={profileView} extra={serverMember && <div className="grid gap-3"><MemberRolesSection key={serverMember.id} member={serverMember} roles={serverRoles} canManage={canManageServer} busy={roleAssignBusy} onAssign={(roleId) => void changeMemberRole(serverMember.id, roleId, true)} onUnassign={(roleId) => void changeMemberRole(serverMember.id, roleId, false)} />{canManageServer && server && !serverMember.isOwner && serverMember.id !== user.id && <Button size="sm" className="w-full !text-danger-600 dark:!text-danger-400" onClick={() => { setError(""); setDeleteTarget({ kind: "member", id: serverMember.id, serverId: server.id, name: serverMember.displayName }); }}>Remover do servidor</Button>}</div>} />;
        })()}
      </aside>}
      <Dialog open={Boolean(deleteTarget)} onClose={closeDeleteModal} closeDisabled={deleting} title={deleteTarget ? (deleteTarget.kind === "server" ? "Excluir servidor?" : deleteTarget.kind === "leave-server" ? "Sair do servidor?" : deleteTarget.kind === "channel" ? "Remover sala?" : deleteTarget.kind === "member" ? "Remover do servidor?" : "Desfazer amizade?") : "Confirmar remoção"} description={deleteTarget && (deleteTarget.kind === "leave-server" ? <>Você deixará de participar de <b className="font-semibold text-stone-800 dark:text-stone-100">{deleteTarget.name}</b>.</> : <><b className="font-semibold text-stone-800 dark:text-stone-100">{deleteTarget.name}</b>{deleteTarget.kind === "friend" ? " deixará de ser seu amigo." : deleteTarget.kind === "member" ? ` perderá o acesso a ${server?.name ?? "este servidor"}.` : " será removido permanentemente."}</>)} footer={deleteTarget && <><Button disabled={deleting} onClick={closeDeleteModal}>Cancelar</Button><Button variant="danger" disabled={deleting} onClick={() => void confirmDeletion()}>{deleting ? (deleteTarget.kind === "leave-server" ? "Saindo…" : "Removendo…") : deleteTarget.kind === "friend" ? "Desfazer amizade" : deleteTarget.kind === "leave-server" ? "Sair do servidor" : deleteTarget.kind === "member" ? "Remover" : "Remover definitivamente"}</Button></>}>
        {deleteTarget && <div className="grid gap-3 text-center">
          <p className="text-sm text-stone-500 dark:text-stone-400">{deleteTarget.kind === "leave-server" ? "Para voltar, você vai precisar de um novo convite. Suas mensagens continuam no servidor." : deleteTarget.kind === "server" ? "Todas as salas, mensagens e chamadas deste servidor também serão apagadas." : deleteTarget.kind === "channel" ? `As mensagens${deleteTarget.channelKind === "voice" ? " e a chamada ativa" : ""} desta sala também serão apagadas.` : deleteTarget.kind === "member" ? "As mensagens continuam no servidor. Com um convite novo, a pessoa pode voltar." : "Vocês podem voltar a ser amigos depois, mas o pedido precisa ser enviado de novo. As conversas privadas continuam disponíveis."}</p>
          <FormError>{error}</FormError>
        </div>}
      </Dialog>

      {activityPopover && <aside
        className="live-activity-popover thin-scroll fixed z-[600] max-h-[calc(100dvh-20px)] w-[min(360px,calc(100vw-20px))] overflow-x-hidden overflow-y-auto rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900"
        role="dialog"
        aria-label={`Atividade ao vivo de ${activityPopover.displayName}`}
        style={{ left: activityPopover.left, top: activityPopover.top }}
      >
        <div className="relative overflow-hidden">
          <LiveActivityPreview activity={activityPopover} />
          <button className="absolute right-2 top-2 z-10 rounded-full bg-black/45 p-1.5 text-white hover:bg-black/65" onClick={() => setActivityPopover(null)} aria-label="Fechar atividade ao vivo"><RiCloseFill className="h-3.5 w-3.5" /></button>
          <div className="absolute inset-x-4 bottom-3 flex items-end gap-3 text-white">
            <ProfileAvatar name={activityPopover.displayName} url={activityPopover.avatarUrl} accent={activityPopover.accentColor} size="lg" className="ring-2 ring-white/70" />
            <span className="min-w-0 flex-1"><small className="block text-xs font-bold text-white/70">Ao vivo agora</small><b className="block truncate text-base">{activityPopover.displayName}</b><small className="block truncate text-xs text-white/75">{activityPopover.channelName}</small></span>
            <span className="mb-0.5 flex shrink-0 items-center gap-1 rounded-md bg-danger-600 px-2 py-1 text-xs font-bold"><i className="h-1.5 w-1.5 rounded-full bg-white/90 ring-1 ring-white/35" />Ao vivo</span>
          </div>
        </div>
        <div className="grid gap-2.5 p-3.5">
          <p className="text-xs text-stone-500 dark:text-stone-400">Escolha o que quer abrir. Entrar na voz sozinho não inicia nenhum player.</p>
          {activityPopover.screenSharing && <section className="grid min-w-0 gap-2.5 rounded-xl border border-stone-200 p-3 dark:border-stone-700 dark:bg-white/[0.03]">
            <div className="flex min-w-0 items-center gap-3"><RiCastFill className="h-5 w-5 shrink-0 text-stone-500 dark:text-stone-400" aria-hidden="true" /><span className="min-w-0 flex-1"><b className="block text-sm">Transmissão de tela</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">Imagem e áudio compartilhados</small></span></div>
            <Button className="w-full" size="sm" variant="primary" onClick={() => void watchLive(activityPopover, "screen")}><RiPlayFill className="h-4 w-4" /> Assistir à tela</Button>
          </section>}
          {activityPopover.syncSession && <section className="grid min-w-0 gap-2.5 rounded-xl border border-stone-200 p-3 dark:border-stone-700 dark:bg-white/[0.03]">
            <div className="flex min-w-0 items-center gap-3"><RiMovieFill className="h-5 w-5 shrink-0 text-stone-500 dark:text-stone-400" aria-hidden="true" /><span className="min-w-0 flex-1"><b className="block text-sm">Sessão sincronizada</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">Filme ou vídeo com o grupo</small></span></div>
            <Button className="w-full" size="sm" variant="primary" onClick={() => void watchLive(activityPopover, "sync")}><RiPlayFill className="h-4 w-4" /> Assistir à sessão</Button>
          </section>}
        </div>
      </aside>}
      {memberVolumeMenu && <div className="member-context-menu fixed z-[600] animate-menu-in origin-top-left w-44 overflow-hidden rounded-xl border border-stone-200 bg-white p-3 shadow-2xl dark:border-stone-700 dark:bg-stone-900" role="menu" style={{ left: memberVolumeMenu.left, top: memberVolumeMenu.top }}>
        <div className="mb-2 truncate text-xs font-semibold">{memberVolumeMenu.displayName}</div>
        <div className="flex items-center gap-2">
          {(memberVolumes[memberVolumeMenu.userId] ?? 1) === 0 ? <RiVolumeMuteFill className="h-4 w-4 shrink-0 text-stone-400" /> : <RiVolumeUpFill className="h-4 w-4 shrink-0 text-stone-400" />}
          <input className="range-slider flex-1 text-brand-500" type="range" min={0} max={100} value={Math.round((memberVolumes[memberVolumeMenu.userId] ?? 1) * 100)} onChange={(event) => changeMemberVolume(memberVolumeMenu.userId, Number(event.target.value) / 100)} aria-label={`Volume de ${memberVolumeMenu.displayName}`} />
          <small className="w-8 shrink-0 text-right text-xs text-stone-400">{Math.round((memberVolumes[memberVolumeMenu.userId] ?? 1) * 100)}%</small>
        </div>
      </div>}
      <Toast notice={notice} onDismiss={dismissNotice} />
      <BugReportWidget ref={bugReportRef} onCelebratingChange={setBugCelebrating} />
    </div>
  );
}

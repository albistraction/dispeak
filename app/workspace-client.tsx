"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faComment, faDisplay, faFilm, faGear, faHeadphones, faMicrophone, faMicrophoneSlash, faMoon, faPhone, faPhoneSlash, faSun, faTrashCan, faUserPlus, faUsers, faVideo, faVolumeHigh, faVolumeXmark, faXmark } from "@fortawesome/free-solid-svg-icons";
import { API_URL, api } from "./api-client";
import RoomClient, { RoomClientHandle } from "./room-client";
import { playUiSound, primeUiSounds } from "./ui-sounds";
import { DEFAULT_VOICE_SETTINGS, normalizeVoiceSettings, type VoiceSettings } from "./voice-settings";

export type User = { id: string; displayName: string; email: string; role: "admin" | "member"; status: string; createdAt: string };
type Channel = { id: string; serverId: string; name: string; kind: "text" | "voice"; createdBy: string; createdAt: string };
type Server = { id: string; name: string; ownerId: string; createdAt: string; channels: Channel[] };
type DirectConversation = { id: string; otherUserId: string; otherDisplayName: string; createdAt: string };
type PrivateCall = { id: string; conversationId: string; callerId: string; callerDisplayName: string; calleeId: string; calleeDisplayName: string; status: "ringing" | "accepted" | "rejected" | "ended"; createdAt: string; answeredAt?: string | null; endedAt?: string | null };
export type VoiceMember = { channelId: string; userId: string; displayName: string; level: number; muted: boolean; outputMuted: boolean; joinedAt: string; lastSeen: string };
type MicrophoneOption = { deviceId: string; label: string };
type DeleteTarget =
  | { kind: "server"; id: string; name: string }
  | { kind: "channel"; id: string; serverId: string; name: string; channelKind: "text" | "voice" };
const REALTIME_PRESENCE_GRACE_MS = 12_000;

export default function WorkspaceClient({ user, onLogout, adminPanel }: { user: User; onLogout: () => void; adminPanel?: React.ReactNode }) {
  const [servers, setServers] = useState<Server[]>([]);
  const [serverId, setServerId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [people, setPeople] = useState<User[]>([]);
  const [directConversations, setDirectConversations] = useState<DirectConversation[]>([]);
  const [directId, setDirectId] = useState("");
  const [workspaceMode, setWorkspaceMode] = useState<"servers" | "friends">("servers");
  const [privateCall, setPrivateCall] = useState<PrivateCall | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [dialog, setDialog] = useState<"server" | "text" | "voice" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState("");
  const [activeVoicePrivate, setActiveVoicePrivate] = useState(false);
  const [voiceMembers, setVoiceMembers] = useState<VoiceMember[]>([]);
  const [microphones, setMicrophones] = useState<MicrophoneOption[]>([]);
  const [selectedMicrophone, setSelectedMicrophone] = useState("");
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [outputMuted, setOutputMuted] = useState(false);
  const [joinMicMuted, setJoinMicMuted] = useState(false);
  const [joinOutputMuted, setJoinOutputMuted] = useState(false);
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<VoiceSettings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [mediaState, setMediaState] = useState({ screen: false, camera: false, movie: false });
  const roomRef = useRef<RoomClientHandle>(null);
  const localVoiceRef = useRef({ level: 0, muted: false, outputMuted: false });
  const activeVoiceChannelRef = useRef("");
  const presenceHeartbeatPendingRef = useRef<Promise<void> | null>(null);
  const realtimePresenceRef = useRef(new Map<string, { member: VoiceMember; receivedAt: number }>());
  const departedPresenceRef = useRef(new Map<string, number>());
  const privateCallRef = useRef<PrivateCall | null>(null);

  async function load() {
    try {
      const [result, social] = await Promise.all([
        api<{ servers: Server[] }>("/api/servers"),
        Promise.all([api<{ users: User[] }>("/api/users"), api<{ conversations: DirectConversation[] }>("/api/direct")]),
      ]);
      setServers(result.servers);
      setPeople(social[0].users);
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
    const websocketHeartbeat = () => {
      if (activeVoiceChannelRef.current !== activeVoiceChannelId) return;
      roomRef.current?.updatePresence(localVoiceRef.current.level, localVoiceRef.current.muted, localVoiceRef.current.outputMuted);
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
    const websocketInterval = window.setInterval(websocketHeartbeat, 800);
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
  const grouped = useMemo(() => ({ text: server?.channels.filter((item) => item.kind === "text") ?? [], voice: server?.channels.filter((item) => item.kind === "voice") ?? [] }), [server]);
  const canManageServer = Boolean(server && (server.ownerId === user.id || user.role === "admin"));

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
      } else {
        if (activeVoiceChannelId === deleteTarget.id) await leaveVoice();
        await api<void>(`/api/channels/${deleteTarget.id}`, { method: "DELETE" });
        const currentServer = servers.find((item) => item.id === deleteTarget.serverId);
        const remainingChannels = currentServer?.channels.filter((item) => item.id !== deleteTarget.id) ?? [];
        setServers((current) => current.map((item) => item.id === deleteTarget.serverId ? { ...item, channels: remainingChannels } : item));
        if (channelId === deleteTarget.id) setChannelId(remainingChannels[0]?.id ?? "");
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
        displayName: user.displayName,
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
    setSettingsDraft({ ...voiceSettings });
    setSettingsOpen(true);
    await refreshMicrophones().catch(() => undefined);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settingsDraft || settingsSaving) return;
    setSettingsSaving(true);
    setError("");
    try {
      if (activeVoiceChannelId && !await roomRef.current?.applyVoiceSettings(settingsDraft, selectedMicrophone || undefined))
        throw new Error("Não foi possível aplicar as configurações ao microfone atual.");
      setVoiceSettings(settingsDraft);
      localStorage.setItem("concord-voice-settings", JSON.stringify(settingsDraft));
      if (selectedMicrophone) localStorage.setItem("concord-microphone-device", selectedMicrophone);
      setSettingsOpen(false);
      setSettingsDraft(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Falha ao salvar configurações.");
    } finally { setSettingsSaving(false); }
  }

  async function enterVoice(target: Channel) {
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
    if (!await roomRef.current?.prepareMicrophone(preferredMicrophone || undefined)) return false;
    const startsMicMuted = joinMicMuted || joinOutputMuted;
    roomRef.current?.setMuted(startsMicMuted);
    roomRef.current?.setOutputMuted(joinOutputMuted);
    setVoiceMuted(startsMicMuted);
    setOutputMuted(joinOutputMuted);
    localVoiceRef.current = { level: 0, muted: startsMicMuted, outputMuted: joinOutputMuted };
    if (await registerVoice(target.id, true)) { playUiSound("voice-enter"); return true; }
    roomRef.current?.leaveVoice();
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

  async function startDirect(other: User) {
    try {
      const result = await api<{ conversation: DirectConversation }>("/api/direct", { method: "POST", body: JSON.stringify({ userId: other.id }) });
      setDirectConversations((current) => [...current.filter((item) => item.id !== result.conversation.id), result.conversation]);
      setWorkspaceMode("friends");
      setDirectId(result.conversation.id);
      setChannelId("");
      setPeopleOpen(false);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível abrir a conversa privada."); }
  }

  async function leaveVoice() {
    primeUiSounds();
    if (activeVoiceChannelId) playUiSound("voice-leave");
    roomRef.current?.leaveVoice();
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
  }

  function upsertRealtimePresence(member: VoiceMember) {
    departedPresenceRef.current.delete(member.userId);
    realtimePresenceRef.current.set(member.userId, { member, receivedAt: Date.now() });
    setVoiceMembers((current) => [...current.filter((item) => item.userId !== member.userId), member]
      .sort((left, right) => Date.parse(left.joinedAt) - Date.parse(right.joinedAt)));
  }

  function removeRealtimePresence(userId: string) {
    realtimePresenceRef.current.delete(userId);
    departedPresenceRef.current.set(userId, Date.now());
    setVoiceMembers((current) => current.filter((member) => member.userId !== userId));
  }

  async function changeMicrophone(deviceId: string) {
    const previous = selectedMicrophone;
    setSelectedMicrophone(deviceId);
    if (!await roomRef.current?.changeMicrophone(deviceId)) setSelectedMicrophone(previous);
    else localStorage.setItem("concord-microphone-device", deviceId);
  }

  function toggleVoiceMute() {
    if (outputMuted) return;
    const next = !voiceMuted;
    roomRef.current?.setMuted(next);
    setVoiceMuted(next);
    updateJoinMicMuted(next);
    localVoiceRef.current = { ...localVoiceRef.current, muted: next, level: next ? 0 : localVoiceRef.current.level };
    playUiSound(next ? "mic-mute" : "mic-unmute");
  }

  function toggleOutputMute() {
    const next = !outputMuted;
    if (next) {
      roomRef.current?.setMuted(true);
      setVoiceMuted(true);
      updateJoinMicMuted(true);
      localVoiceRef.current = { ...localVoiceRef.current, level: 0, muted: true, outputMuted: true };
    } else localVoiceRef.current = { ...localVoiceRef.current, outputMuted: false };
    roomRef.current?.setOutputMuted(next);
    //    setOutputMuted(next);
    updateJoinOutputMuted(next);
    playUiSound(next ? "audio-mute" : "audio-unmute");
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
  const mediaControlsAvailable = Boolean(activeVoiceChannelId && activeVoiceChannelId === visibleRoomId);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("concord-theme", next);
  }

  return (
    <main className="community-shell" data-theme={theme} onPointerDownCapture={() => primeUiSounds()}>
      <header className="community-account"><span className="account-logo-lockup"><img src="/concord-mark.png" alt="" /><b>Concord</b><small>conectado como {user.displayName}</small></span><nav className="workspace-tabs" aria-label="Áreas do Concord"><button className={workspaceMode === "servers" ? "active" : ""} onClick={() => setWorkspaceMode("servers")}>Servidores</button><button className={workspaceMode === "friends" ? "active" : ""} onClick={() => setWorkspaceMode("friends")}><FontAwesomeIcon icon={faUsers} fixedWidth /> Amigos{privateCall?.status === "ringing" && privateCall.calleeId === user.id ? <i /> : null}</button></nav><span className="account-actions"><span>{user.email}</span><button onClick={toggleTheme} aria-label={theme === "dark" ? "Usar tema claro" : "Usar tema escuro"} title={theme === "dark" ? "Tema claro" : "Tema escuro"}><FontAwesomeIcon icon={theme === "dark" ? faSun : faMoon} fixedWidth /> {theme === "dark" ? "Claro" : "Escuro"}</button><button onClick={() => void openSettings()}><FontAwesomeIcon icon={faGear} fixedWidth /> Configurações</button><button onClick={onLogout}>Sair</button></span></header>
      {adminPanel}
      <div className="community-layout">
        <aside className="channel-list">
          <div className="channel-scroll">
            <div className="channel-server-title"><span><small>{workspaceMode === "friends" ? "Área pessoal" : "Servidor conectado"}</small><b>{workspaceMode === "friends" ? "Amigos" : server?.name ?? "Nenhum servidor"}</b></span></div>
            {workspaceMode === "servers" ? <><div className="server-switcher">
              <label htmlFor="server-select">Trocar servidor:</label>
              <select id="server-select" value={serverId} onChange={(event) => { const selected = servers.find((item) => item.id === event.target.value); setServerId(event.target.value); setChannelId(selected?.channels[0]?.id ?? ""); setDirectId(""); setWorkspaceMode("servers"); }} disabled={servers.length === 0}>
                {servers.length === 0 ? <option value="">nenhum cadastrado</option> : servers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <div className="server-switcher-actions"><button onClick={() => setDialog("server")}>Criar novo servidor…</button>{canManageServer && <button className="danger-link" onClick={() => { if (server) { setError(""); setDeleteTarget({ kind: "server", id: server.id, name: server.name }); } }}>Remover servidor…</button>}</div>
            </div>
            {servers.length === 0 ? <div className="no-server"><p>Você ainda não tem um servidor.</p><button onClick={() => setDialog("server")}>Criar o primeiro</button></div> : <>
              <section><div className="channel-heading"><h2>Salas de texto</h2><button onClick={() => setDialog("text")}>+ nova</button></div>{grouped.text.map((item) => <div className="channel-row" key={item.id}><button className={`channel-primary ${item.id === channel?.id ? "active" : ""}`} onClick={() => selectText(item)}><span>#</span>{item.name}</button>{(canManageServer || item.createdBy === user.id) && <button className="channel-delete" onClick={() => requestChannelDeletion(item)} aria-label={`Remover sala de texto ${item.name}`} title="Remover sala"><FontAwesomeIcon icon={faTrashCan} fixedWidth /></button>}</div>)}</section>
              <section><div className="channel-heading"><h2>Salas de voz</h2><button onClick={() => setDialog("voice")}>+ nova</button></div>{grouped.voice.map((item) => <div className="voice-tree-item" key={item.id}><div className="channel-row"><button className={`channel-primary ${item.id === channel?.id ? "active" : ""} ${item.id === activeVoiceChannelId ? "joined" : ""}`} onClick={() => void enterVoice(item)}><span>◖</span>{item.name}{item.id === activeVoiceChannelId && <small>conectado</small>}</button>{(canManageServer || item.createdBy === user.id) && <button className="channel-delete" onClick={() => requestChannelDeletion(item)} aria-label={`Remover sala de voz ${item.name}`} title="Remover sala"><FontAwesomeIcon icon={faTrashCan} fixedWidth /></button>}</div><div className="voice-tree-members">{voiceMembers.filter((member) => member.channelId === item.id && (member.userId !== user.id || item.id === activeVoiceChannelId)).map((member) => { const isLocal = member.userId === user.id; const level = isLocal ? localVoiceRef.current.level : member.level; const memberMuted = isLocal ? localVoiceRef.current.muted : member.muted; const memberOutputMuted = isLocal ? localVoiceRef.current.outputMuted : member.outputMuted; return <div className={`${level > 8 && !memberMuted ? "talking" : ""}${memberMuted ? " mic-muted" : ""}${memberOutputMuted ? " deafened" : ""}`} key={member.userId}><i className={`voice-presence-ring${memberMuted ? " muted" : ""}`} style={{ "--voice-level": `${memberMuted ? 100 : Math.max(8, level)}%` } as React.CSSProperties} /> <span>{member.displayName}</span>{memberOutputMuted && <span className="deafened-indicator" title="Áudio totalmente mutado" aria-label="Áudio totalmente mutado"><FontAwesomeIcon icon={faHeadphones} /></span>}{memberMuted && <small>mudo</small>}</div>; })}</div></div>)}</section>
            </>}</> : <section className="direct-section friends-list"><div className="channel-heading"><h2>Chats privados</h2><button onClick={() => setPeopleOpen(true)}><FontAwesomeIcon icon={faUserPlus} /> novo</button></div>{directConversations.length === 0 && <small className="direct-empty">Nenhuma conversa privada.</small>}{directConversations.map((item) => { const isCurrentCall = privateCall?.conversationId === item.id; return <div className="voice-tree-item direct-row" key={item.id}><div className="channel-row"><button className={`channel-primary ${item.id === directId ? "active" : ""}`} onClick={() => { setDirectId(item.id); setChannelId(""); }}><span><FontAwesomeIcon icon={faComment} /></span>{item.otherDisplayName}<small className={isCurrentCall ? "person-in-call" : "person-out-call"}>{isCurrentCall ? (privateCall?.status === "ringing" ? "chamando" : "em ligação") : "chat"}</small></button><button className={`direct-call-button ${isCurrentCall ? "active" : ""}`} disabled={Boolean(privateCall)} onClick={() => void startPrivateCall(item)} aria-label={`Ligar para ${item.otherDisplayName}`} title="Iniciar ligação privada"><FontAwesomeIcon icon={faPhone} fixedWidth /></button></div></div>; })}</section>}
          </div>
          <footer className="voice-dock">
            <div className="voice-dock-status"><i className="online-dot"/><span><b>{user.displayName}</b><small>{activeVoiceChannelId ? `na voz: ${activeVoicePrivate ? directConversations.find((item) => item.id === activeVoiceChannelId)?.otherDisplayName ?? "privada" : servers.flatMap((item) => item.channels).find((item) => item.id === activeVoiceChannelId)?.name ?? "sala"}` : "fora da chamada"}</small></span></div>
            <label>Microfone<select value={selectedMicrophone} disabled={!activeVoiceChannelId} onChange={(event) => void changeMicrophone(event.target.value)}>{microphones.length ? microphones.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>) : <option value="">padrão do sistema</option>}</select></label>
            <div className="voice-dock-controls"><small>Áudio e mídia</small><div className="join-quick-controls"><button type="button" className={micControlMuted ? "active" : ""} disabled={outputControlMuted} aria-pressed={micControlMuted} aria-label={micControlMuted ? "Ativar microfone" : "Mutar microfone"} title={outputControlMuted ? "Ative o áudio antes de ativar o microfone" : (activeVoiceChannelId ? (micControlMuted ? "Ativar microfone" : "Mutar microfone") : (micControlMuted ? "Entrar com microfone mudo" : "Entrar com microfone ligado"))} onClick={toggleMicrophoneControl}><FontAwesomeIcon icon={micControlMuted ? faMicrophoneSlash : faMicrophone} fixedWidth /></button><button type="button" className={outputControlMuted ? "active" : ""} aria-pressed={outputControlMuted} aria-label={outputControlMuted ? "Ativar som" : "Mutar som"} title={activeVoiceChannelId ? (outputControlMuted ? "Ativar som" : "Mutar som e microfone") : (outputControlMuted ? "Entrar com som mudo" : "Entrar com som e microfone mudos")} onClick={toggleOutputControl}><FontAwesomeIcon icon={outputControlMuted ? faVolumeXmark : faVolumeHigh} fixedWidth /></button><span className="voice-control-divider" aria-hidden="true" /><button type="button" className={mediaState.screen ? "media-active" : ""} disabled={!mediaControlsAvailable} aria-pressed={mediaState.screen} aria-label={mediaState.screen ? "Parar transmissão de tela" : "Transmitir tela"} title={mediaControlsAvailable ? (mediaState.screen ? "Parar transmissão de tela" : "Transmitir tela") : "Entre na sala exibida para transmitir"} onClick={() => roomRef.current?.toggleScreenShare()}><FontAwesomeIcon icon={faDisplay} fixedWidth /></button><button type="button" className={mediaState.camera ? "media-active" : ""} disabled={!mediaControlsAvailable} aria-pressed={mediaState.camera} aria-label={mediaState.camera ? "Desligar webcam" : "Ligar webcam"} title={mediaControlsAvailable ? (mediaState.camera ? "Desligar webcam" : "Ligar webcam") : "Entre na sala exibida para usar a webcam"} onClick={() => roomRef.current?.toggleCamera()}><FontAwesomeIcon icon={faVideo} fixedWidth /></button><button type="button" className={mediaState.movie ? "media-active" : ""} disabled={!mediaControlsAvailable} aria-pressed={mediaState.movie} aria-label={mediaState.movie ? "Encerrar sessão de filme" : "Abrir sessão de filme"} title={mediaControlsAvailable ? (mediaState.movie ? "Encerrar sessão sincronizada" : "Sessão sincronizada") : "Entre na sala exibida para abrir um filme"} onClick={() => roomRef.current?.toggleSyncSession()}><FontAwesomeIcon icon={faFilm} fixedWidth /></button>{activeVoiceChannelId && <button type="button" className="disconnect-voice" aria-label={activeVoicePrivate ? "Encerrar ligação privada" : "Desconectar da sala de voz"} title={activeVoicePrivate ? "Encerrar ligação" : "Desconectar"} onClick={() => void (activeVoicePrivate ? endPrivateCall() : leaveVoice())}><FontAwesomeIcon className="hangup-icon" icon={faPhone} fixedWidth /></button>}</div></div>
          </footer>
        </aside>
        <section className="community-content">
          {workspaceMode === "friends" && directChannel ? <div className={`private-workspace ${privateCall?.conversationId === directChannel.id ? "has-private-call" : ""}`}>{privateCall?.conversationId === directChannel.id && <section className="private-call-stage" aria-live="polite"><div className="private-call-heading"><span><small>Ligação privada</small><b>{privateCall.status === "ringing" ? (privateCall.callerId === user.id ? `Ligando para ${privateCallOtherName}…` : `${privateCallOtherName} está ligando…`) : `Em ligação com ${privateCallOtherName}`}</b></span><span className={`call-status ${privateCall.status}`}>{privateCall.status === "ringing" ? "CHAMANDO" : "CONECTADA"}</span></div><div className="private-call-participants"><article className="connected"><i>{user.displayName.slice(0, 2).toUpperCase()}</i><b>{user.displayName}</b><small>você</small></article><article className={privatePeerConnected ? "connected" : "waiting"}><i>{privateCallOtherName.slice(0, 2).toUpperCase()}</i><b>{privateCallOtherName}</b><small>{privatePeerConnected ? "na ligação" : privateCall.status === "ringing" ? "aguardando atender" : "conectando…"}</small></article></div><button className="private-hangup" onClick={() => void endPrivateCall()}><FontAwesomeIcon icon={faPhoneSlash} fixedWidth /> Encerrar</button></section>}<RoomClient ref={roomRef} user={user} serverName="Amigos" channel={directChannel} messageScope="direct" directPeerName={direct.otherDisplayName} privateCallActive={privateCall?.conversationId === directChannel.id} onStartPrivateCall={() => void startPrivateCall(direct)} onOpenPeople={() => setPeopleOpen(true)} callRoomId={directChannel.id} activeVoiceChannelId={activeVoiceChannelId} voiceSettings={voiceSettings} onMediaStateChange={setMediaState} onVoicePresenceUpsert={upsertRealtimePresence} onVoicePresenceRemove={removeRealtimePresence} onVoiceChannelUnavailable={() => { void endPrivateCall(); void load(); }} onLocalVoiceActivity={(level, muted) => { localVoiceRef.current = { ...localVoiceRef.current, level, muted }; setVoiceMuted(muted); }} /></div> : workspaceMode === "friends" ? <div className="empty-community friends-empty"><FontAwesomeIcon icon={faUsers} /><h1>Amigos</h1><p>Escolha uma conversa ou inicie um novo chat privado.</p><button onClick={() => setPeopleOpen(true)}><FontAwesomeIcon icon={faUserPlus} /> Nova conversa</button></div> : channel && server ? <RoomClient ref={roomRef} user={user} serverName={server.name} channel={channel} callRoomId={channel.id} activeVoiceChannelId={activeVoiceChannelId} voiceSettings={voiceSettings} onMediaStateChange={setMediaState} onVoicePresenceUpsert={upsertRealtimePresence} onVoicePresenceRemove={removeRealtimePresence} onVoiceChannelUnavailable={() => { void leaveVoice(); void load(); }} onLocalVoiceActivity={(level, muted) => { localVoiceRef.current = { ...localVoiceRef.current, level, muted }; setVoiceMuted(muted); }} /> : <div className="empty-community"><h1>Crie um servidor</h1><p>Depois você poderá adicionar salas de texto e de voz.</p></div>}
        </section>
      </div>
      {privateCall?.status === "ringing" && privateCall.calleeId === user.id && <div className="retro-modal incoming-call-modal"><section><div className="window-title"><span>Ligação recebida</span></div><div className="incoming-call"><i className="incoming-avatar">{privateCall.callerDisplayName.slice(0, 2).toUpperCase()}</i><small>CHAMADA PRIVADA</small><h2>{privateCall.callerDisplayName}</h2><p>está ligando para você…</p><div><button className="reject-call" onClick={() => void rejectPrivateCall()}><FontAwesomeIcon icon={faXmark} /> Recusar</button><button className="accept-call" onClick={() => void acceptPrivateCall()}><FontAwesomeIcon icon={faPhone} /> Atender</button></div></div></section></div>}
      {dialog && <div className="retro-modal"><section><div className="window-title"><span>{dialog === "server" ? "Criar servidor" : `Criar sala de ${dialog === "text" ? "texto" : "voz"}`}</span><button onClick={() => setDialog(null)}>Fechar</button></div><form className="classic-dialog app-form" onSubmit={dialog === "server" ? createServer : createChannel}>
        <label>{dialog === "server" ? "Nome do servidor" : "Nome da sala"}<input name="name" minLength={2} maxLength={60} required /></label>
        {error && <p className="form-error">{error}</p>}<button className="account-primary">Criar</button>
      </form></section></div>}
      {settingsOpen && settingsDraft && <div className="retro-modal settings-modal"><section><div className="window-title"><span>Configurações pessoais</span><button disabled={settingsSaving} onClick={() => { setSettingsOpen(false); setSettingsDraft(null); setError(""); }}>Fechar</button></div><form className="settings-dialog app-form" onSubmit={saveSettings}>
        <fieldset><legend>Voz e microfone</legend><label>Microfone<select value={selectedMicrophone} onChange={(event) => setSelectedMicrophone(event.target.value)}>{microphones.length ? microphones.map((item) => <option key={item.deviceId} value={item.deviceId}>{item.label}</option>) : <option value="">padrão do sistema</option>}</select></label><label>Supressão de ruído<select value={settingsDraft.noiseSuppression} onChange={(event) => setSettingsDraft((current) => current ? { ...current, noiseSuppression: event.target.value as VoiceSettings["noiseSuppression"] } : current)}><option value="light">Leve — filtro nativo</option><option value="balanced">Equilibrada — RNNoise</option><option value="strong">Forte — RNNoise + gate</option></select></label>{settingsDraft.noiseSuppression === "strong" && <label>Sensibilidade do gate<select value={settingsDraft.noiseGate} onChange={(event) => setSettingsDraft((current) => current ? { ...current, noiseGate: event.target.value as VoiceSettings["noiseGate"] } : current)}><option value="gentle">Suave — preserva mais a voz</option><option value="medium">Média</option><option value="aggressive">Alta — corta mais ruído</option></select></label>}<div className="settings-checks"><label><input type="checkbox" checked={settingsDraft.echoCancellation} onChange={(event) => setSettingsDraft((current) => current ? { ...current, echoCancellation: event.target.checked } : current)} /> Cancelamento de eco</label><label><input type="checkbox" checked={settingsDraft.autoGainControl} onChange={(event) => setSettingsDraft((current) => current ? { ...current, autoGainControl: event.target.checked } : current)} /> Ganho automático do microfone</label></div><p className="settings-help">O modo forte combina o filtro nativo, RNNoise, corte de graves e um gate local. Em microfones ruins ele pode cortar finais de palavras.</p></fieldset>
        <fieldset><legend>Ao entrar em uma chamada</legend><div className="settings-checks"><label><input type="checkbox" checked={joinMicMuted} disabled={joinOutputMuted} onChange={(event) => updateJoinMicMuted(event.target.checked)} /> Entrar com microfone mudo</label><label><input type="checkbox" checked={joinOutputMuted} onChange={(event) => { if (event.target.checked) updateJoinMicMuted(true); updateJoinOutputMuted(event.target.checked); }} /> Entrar sem ouvir áudio</label></div></fieldset>
        <aside className="media-isolation-note"><b>Áudio de mídia preservado</b><span>Esses filtros processam somente seu microfone. Filmes, URLs diretas e áudio da tela compartilhada não passam pelo supressor.</span></aside>
        {error && <p className="form-error">{error}</p>}<div className="settings-actions"><button type="button" disabled={settingsSaving} onClick={() => { setSettingsOpen(false); setSettingsDraft(null); setError(""); }}>Cancelar</button><button className="account-primary" disabled={settingsSaving}>{settingsSaving ? "Aplicando…" : "Salvar e aplicar"}</button></div>
      </form></section></div>}
      {peopleOpen && <div className="retro-modal"><section><div className="window-title"><span>Nova conversa privada</span><button onClick={() => setPeopleOpen(false)}>Fechar</button></div><div className="people-picker">{people.length === 0 ? <p>Nenhum outro usuário aprovado.</p> : people.map((person) => <button key={person.id} onClick={() => void startDirect(person)}><i className={voiceMembers.some((member) => member.userId === person.id) ? "online-dot" : "offline-dot"} /><span><b>{person.displayName}</b><small>{voiceMembers.some((member) => member.userId === person.id) ? "em uma chamada" : "fora da chamada"}</small></span><FontAwesomeIcon icon={faComment} /></button>)}</div></section></div>}
      {deleteTarget && <div className="retro-modal"><section><div className="window-title"><span>Confirmar remoção</span><button disabled={deleting} onClick={() => { setDeleteTarget(null); setError(""); }}>Fechar</button></div><div className="classic-dialog delete-dialog"><span className="delete-symbol"><FontAwesomeIcon icon={faTrashCan} /></span><h2>Remover {deleteTarget.kind === "server" ? "servidor" : "sala"}?</h2><p><b>{deleteTarget.name}</b> será removido permanentemente.</p><p>{deleteTarget.kind === "server" ? "Todas as salas, mensagens e chamadas deste servidor também serão apagadas." : `As mensagens${deleteTarget.channelKind === "voice" ? " e a chamada ativa" : ""} desta sala também serão apagadas.`}</p>{error && <p className="form-error">{error}</p>}<div className="delete-actions"><button type="button" disabled={deleting} onClick={() => { setDeleteTarget(null); setError(""); }}>Cancelar</button><button type="button" className="danger-button" disabled={deleting} onClick={() => void confirmDeletion()}>{deleting ? "Removendo…" : "Remover definitivamente"}</button></div></div></section></div>}
    </main>
  );
}

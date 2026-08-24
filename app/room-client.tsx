"use client";

import { FormEvent, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { API_URL, api } from "./api-client";
import type { User } from "./workspace-client";

type Channel = { id: string; serverId: string; name: string; kind: "text" | "voice"; createdBy: string; createdAt: string };
type ChatMessage = { id: string; channelId: string; userId: string; displayName: string; body: string; createdAt: string };
type PeerInfo = { sessionId: string; userId: string; displayName: string };
type SignalMessage =
  | { type: "signal_ready"; sessionId: string; peers: PeerInfo[] }
  | { type: "peer_joined"; sessionId: string; userId: string; displayName: string }
  | { type: "peer_left"; sessionId: string }
  | { type: "offer" | "answer"; senderSessionId: string; description: RTCSessionDescriptionInit }
  | { type: "ice_candidate"; senderSessionId: string; candidate: RTCIceCandidateInit };

type VoteChoice = "yes" | "no";
type VoteState = { id: string; yes: number; no: number; choice: VoteChoice | null; total: number };
type WireMessage =
  | { type: "vote_request"; id: string; total: number }
  | { type: "vote"; id: string; choice: VoteChoice }
  | { type: "vote_result"; id: string; approved: boolean }
  | { type: "playback_state"; paused: boolean }
  | { type: "screen_state"; active: boolean };

type ScreenSenders = { video?: RTCRtpSender; audio?: RTCRtpSender };

export type RoomClientHandle = {
  prepareMicrophone(deviceId?: string): Promise<boolean>;
  changeMicrophone(deviceId: string): Promise<boolean>;
  setMuted(muted: boolean): void;
  setOutputMuted(muted: boolean): void;
  leaveVoice(): void;
};

type RoomClientProps = {
  user: User;
  serverName: string;
  channel: Channel;
  activeVoiceChannelId: string;
  onLocalVoiceActivity(level: number, muted: boolean): void;
};

const rtcConfig: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302",
        "stun:stun2.l.google.com:19302",
        "stun:stun3.l.google.com:19302",
        "stun:stun4.l.google.com:19302",
        "stun:stun01.sipphone.com",
        "stun:stun.ekiga.net",
        "stun:stun.fwdnet.net",
        "stun:stun.ideasip.com",
        "stun:stun.iptel.org",
        "stun:stun.rixtelecom.se",
        "stun:stun.schlund.de",
        "stun:stunserver.org",
        "stun:stun.softjoys.com",
        "stun:stun.voiparound.com",
        "stun:stun.voipbuster.com",
        "stun:stun.voipstunt.com",
        "stun:stun.voxgratia.org",
        "stun:stun.xten.com",
      ],
    },
  ],
  iceCandidatePoolSize: 10,
};

const RoomClient = forwardRef<RoomClientHandle, RoomClientProps>(function RoomClient(
  { user, serverName, channel, activeVoiceChannelId, onLocalVoiceActivity },
  ref,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const screenAudioRef = useRef<HTMLAudioElement>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remoteScreenStreamRef = useRef<MediaStream | null>(null);
  const remoteScreenOwnerRef = useRef<string | null>(null);
  const remoteScreenStreamIdsRef = useRef(new Set<string>());
  const micStreamRef = useRef<MediaStream | null>(null);
  const signalSocketRef = useRef<WebSocket | null>(null);
  const voiceMeshPeersRef = useRef(new Map<string, RTCPeerConnection>());
  const voiceMeshChannelsRef = useRef(new Map<string, RTCDataChannel>());
  const voiceMeshAudiosRef = useRef(new Map<string, HTMLAudioElement>());
  const voiceMeshMicSendersRef = useRef(new Map<string, RTCRtpSender>());
  const screenMeshSendersRef = useRef(new Map<string, ScreenSenders>());
  const pendingIceRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const iceRestartTimersRef = useRef(new Map<string, number>());
  const localSessionIdRef = useRef("");
  const screenSharingRef = useRef(false);
  const outputMutedRef = useRef(false);
  const micMutedRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const lastActivitySentRef = useRef(0);
  const resolvedVotesRef = useRef(new Set<string>());

  const [paramountOpen, setParamountOpen] = useState(false);
  const [shareAudio, setShareAudio] = useState(true);
  const [shareModal, setShareModal] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [receivingScreen, setReceivingScreen] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [outputMuted, setOutputMutedState] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [peerStatus, setPeerStatus] = useState<"offline" | "waiting" | "connecting" | "connected" | "failed">("offline");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [vote, setVote] = useState<VoteState | null>(null);
  const [playbackPaused, setPlaybackPaused] = useState(false);

  const isCurrentVoiceChannel = Boolean(activeVoiceChannelId) && activeVoiceChannelId === channel.id;
  const connected = peerStatus === "connected";

  useEffect(() => {
    setParamountOpen(localStorage.getItem("circulo-paramount-open") === "1");
  }, []);

  useEffect(() => {
    let active = true;
    const loadMessages = async () => {
      try {
        const result = await api<{ messages: ChatMessage[] }>(`/api/channels/${channel.id}/messages`);
        if (active) setMessages(result.messages);
      } catch { /* a sessão pode estar sendo restaurada */ }
    };
    void loadMessages();
    const interval = window.setInterval(loadMessages, 3000);
    return () => { active = false; window.clearInterval(interval); };
  }, [channel.id]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!activeVoiceChannelId) {
      setPeerStatus("offline");
      return;
    }

    let active = true;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;

    const scheduleReconnect = () => {
      if (!active || reconnectTimer !== null) return;
      const delay = Math.min(1000 * (2 ** reconnectAttempt), 8000);
      reconnectAttempt += 1;
      setPeerStatus("connecting");
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void connectSocket();
      }, delay);
    };

    const connectSocket = async () => {
      try {
        const result = await api<{ ticket: string; sessionId: string }>(`/api/voice/${activeVoiceChannelId}/signal-ticket`, { method: "POST" });
        if (!active) return;
        localSessionIdRef.current = result.sessionId;
        const webSocketBase = API_URL.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
        const nextSocket = new WebSocket(`${webSocketBase}/ws/voice/${activeVoiceChannelId}?ticket=${encodeURIComponent(result.ticket)}`);
        socket = nextSocket;
        signalSocketRef.current = nextSocket;
        setPeerStatus("connecting");

        nextSocket.onopen = () => { reconnectAttempt = 0; };
        nextSocket.onmessage = (event) => {
          try { void handleSignalMessage(JSON.parse(String(event.data)) as SignalMessage); }
          catch { setNotice("A chamada recebeu uma mensagem de sinalização inválida."); }
        };
        nextSocket.onerror = () => { if (active) setPeerStatus("connecting"); };
        nextSocket.onclose = () => {
          if (!active || signalSocketRef.current !== nextSocket) return;
          signalSocketRef.current = null;
          localSessionIdRef.current = "";
          closeVoiceMesh();
          setNotice("A sinalização caiu. Tentando reconectar a chamada…");
          scheduleReconnect();
        };
      } catch (error) {
        if (!active) return;
        setNotice(error instanceof Error ? `${error.message} Tentando novamente…` : "Não foi possível abrir a sinalização. Tentando novamente…");
        scheduleReconnect();
      }
    };

    void connectSocket();

    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (socket?.readyState === WebSocket.OPEN) socket.close(1000, "saindo da sala");
      else socket?.close();
      if (signalSocketRef.current === socket) signalSocketRef.current = null;
      localSessionIdRef.current = "";
      closeVoiceMesh();
      stopCurrentScreen(false);
    };
  }, [activeVoiceChannelId]);

  useEffect(() => () => {
    stopMicrophoneMeter();
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    signalSocketRef.current?.close();
    closeVoiceMesh();
    stopCurrentScreen(false);
  }, []);

  useImperativeHandle(ref, () => ({
    prepareMicrophone: enableMic,
    changeMicrophone: enableMic,
    setMuted: setMicrophoneMuted,
    setOutputMuted: setPlaybackOutputMuted,
    leaveVoice,
  }));

  function sendSignal(message: object) {
    const socket = signalSocketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  async function handleSignalMessage(data: SignalMessage) {
    if (data.type === "signal_ready") {
      localSessionIdRef.current = data.sessionId;
      setPeerStatus(data.peers.length ? "connecting" : "waiting");
      for (const peer of data.peers) await offerToPeer(peer.sessionId);
      return;
    }
    if (data.type === "peer_joined") {
      setPeerStatus("connecting");
      return;
    }
    if (data.type === "peer_left") {
      removeVoicePeer(data.sessionId);
      updatePeerStatus();
      return;
    }

    const peer = createVoiceMeshPeer(data.senderSessionId);
    if (data.type === "ice_candidate") {
      if (peer.remoteDescription) await peer.addIceCandidate(data.candidate).catch(() => undefined);
      else {
        const pending = pendingIceRef.current.get(data.senderSessionId) ?? [];
        pending.push(data.candidate);
        pendingIceRef.current.set(data.senderSessionId, pending);
      }
      return;
    }

    if (data.type === "offer") {
      if (peer.signalingState === "have-local-offer") await peer.setLocalDescription({ type: "rollback" }).catch(() => undefined);
      await peer.setRemoteDescription(data.description);
      await flushPendingIce(data.senderSessionId, peer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      sendSignal({ type: "answer", targetSessionId: data.senderSessionId, description: peer.localDescription });
      setPeerStatus("connecting");
      return;
    }

    if (data.type === "answer" && peer.signalingState === "have-local-offer") {
      await peer.setRemoteDescription(data.description);
      await flushPendingIce(data.senderSessionId, peer);
    }
  }

  async function flushPendingIce(sessionId: string, peer: RTCPeerConnection) {
    const candidates = pendingIceRef.current.get(sessionId) ?? [];
    pendingIceRef.current.delete(sessionId);
    for (const candidate of candidates) await peer.addIceCandidate(candidate).catch(() => undefined);
  }

  async function offerToPeer(targetSessionId: string) {
    const peer = createVoiceMeshPeer(targetSessionId);
    ensureControlChannel(targetSessionId, peer);
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    sendSignal({ type: "offer", targetSessionId, description: peer.localDescription });
  }

  async function renegotiatePeer(targetSessionId: string) {
    const peer = voiceMeshPeersRef.current.get(targetSessionId);
    if (!peer || peer.signalingState !== "stable") return;
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    sendSignal({ type: "offer", targetSessionId, description: peer.localDescription });
  }

  async function restartIcePeer(targetSessionId: string) {
    const peer = voiceMeshPeersRef.current.get(targetSessionId);
    const localSessionId = localSessionIdRef.current;
    if (!peer || !localSessionId) return;
    if (peer.signalingState !== "stable" || signalSocketRef.current?.readyState !== WebSocket.OPEN) return;

    try {
      peer.restartIce();
      const offer = await peer.createOffer({ iceRestart: true });
      await peer.setLocalDescription(offer);
      sendSignal({ type: "offer", targetSessionId, description: peer.localDescription });
      setPeerStatus("connecting");
      setNotice("A rota P2P mudou. Reconectando o áudio e a transmissão…");
    } catch {
      setPeerStatus("failed");
    }
  }

  function handleIceConnectionState(targetSessionId: string, peer: RTCPeerConnection) {
    const previousTimer = iceRestartTimersRef.current.get(targetSessionId);
    if (previousTimer !== undefined) {
      window.clearTimeout(previousTimer);
      iceRestartTimersRef.current.delete(targetSessionId);
    }

    if (peer.iceConnectionState === "failed" || peer.iceConnectionState === "disconnected") {
      const isPrimaryRestarter = localSessionIdRef.current.localeCompare(targetSessionId) < 0;
      const baseDelay = peer.iceConnectionState === "failed" ? 0 : 4000;
      const delay = baseDelay + (isPrimaryRestarter ? 0 : 2500);
      const timer = window.setTimeout(() => {
        iceRestartTimersRef.current.delete(targetSessionId);
        if (peer.iceConnectionState === "disconnected" || peer.iceConnectionState === "failed") void restartIcePeer(targetSessionId);
      }, delay);
      iceRestartTimersRef.current.set(targetSessionId, timer);
    }
  }

  function createVoiceMeshPeer(targetSessionId: string) {
    const existing = voiceMeshPeersRef.current.get(targetSessionId);
    if (existing) return existing;

    const peer = new RTCPeerConnection(rtcConfig);
    voiceMeshPeersRef.current.set(targetSessionId, peer);

    const micTrack = micStreamRef.current?.getAudioTracks()[0];
    if (micTrack && micStreamRef.current) voiceMeshMicSendersRef.current.set(targetSessionId, peer.addTrack(micTrack, micStreamRef.current));

    const screen = screenStreamRef.current;
    if (screen) {
      const senders: ScreenSenders = {};
      const videoTrack = screen.getVideoTracks()[0];
      const audioTrack = screen.getAudioTracks()[0];
      if (videoTrack) senders.video = peer.addTrack(videoTrack, screen);
      if (audioTrack) senders.audio = peer.addTrack(audioTrack, screen);
      screenMeshSendersRef.current.set(targetSessionId, senders);
    }

    peer.onicecandidate = (event) => {
      if (event.candidate) sendSignal({ type: "ice_candidate", targetSessionId, candidate: event.candidate.toJSON() });
    };
    peer.ondatachannel = (event) => bindControlChannel(targetSessionId, event.channel);
    peer.ontrack = (event) => attachRemoteTrack(targetSessionId, event);
    peer.onconnectionstatechange = updatePeerStatus;
    peer.oniceconnectionstatechange = () => handleIceConnectionState(targetSessionId, peer);
    return peer;
  }

  function ensureControlChannel(targetSessionId: string, peer: RTCPeerConnection) {
    if (voiceMeshChannelsRef.current.has(targetSessionId)) return;
    bindControlChannel(targetSessionId, peer.createDataChannel("concord-control", { ordered: true }));
  }

  function bindControlChannel(targetSessionId: string, dataChannel: RTCDataChannel) {
    voiceMeshChannelsRef.current.set(targetSessionId, dataChannel);
    dataChannel.onopen = () => {
      setPeerStatus("connected");
      dataChannel.send(JSON.stringify({ type: "screen_state", active: screenSharingRef.current } satisfies WireMessage));
    };
    dataChannel.onmessage = (event) => handleWireMessage(String(event.data));
    dataChannel.onclose = () => {
      if (voiceMeshChannelsRef.current.get(targetSessionId) === dataChannel) voiceMeshChannelsRef.current.delete(targetSessionId);
      updatePeerStatus();
    };
  }

  function attachRemoteTrack(targetSessionId: string, event: RTCTrackEvent) {
    const stream = event.streams[0] ?? new MediaStream([event.track]);
    const isScreenStream = event.track.kind === "video" || stream.getVideoTracks().length > 0 || remoteScreenStreamIdsRef.current.has(stream.id);

    if (isScreenStream) {
      remoteScreenStreamIdsRef.current.add(stream.id);
      remoteScreenStreamRef.current = stream;
      remoteScreenOwnerRef.current = targetSessionId;
      if (videoRef.current && !screenSharingRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        if (!playbackPaused) void videoRef.current.play();
      }
      if (screenAudioRef.current) {
        screenAudioRef.current.srcObject = stream;
        screenAudioRef.current.muted = outputMutedRef.current;
        if (!outputMutedRef.current) void screenAudioRef.current.play().catch(() => setAudioPlaybackBlocked(true));
      }
      setReceivingScreen(true);
      event.track.addEventListener("ended", () => clearRemoteScreen(stream));
      return;
    }

    const audio = voiceMeshAudiosRef.current.get(targetSessionId) ?? new Audio();
    voiceMeshAudiosRef.current.set(targetSessionId, audio);
    audio.autoplay = true;
    audio.muted = outputMutedRef.current;
    audio.srcObject = stream;
    if (!audio.muted) void audio.play().catch(() => setAudioPlaybackBlocked(true));
  }

  function clearRemoteScreen(stream?: MediaStream) {
    if (stream) remoteScreenStreamIdsRef.current.delete(stream.id);
    if (stream && remoteScreenStreamRef.current?.id !== stream.id) return;
    remoteScreenStreamRef.current = null;
    remoteScreenOwnerRef.current = null;
    if (videoRef.current && !screenSharingRef.current) videoRef.current.srcObject = null;
    if (screenAudioRef.current) { screenAudioRef.current.pause(); screenAudioRef.current.srcObject = null; }
    setReceivingScreen(false);
    setPlaybackPaused(false);
  }

  function updatePeerStatus() {
    const states = [...voiceMeshPeersRef.current.values()].map((peer) => peer.connectionState);
    if (states.includes("connected")) setPeerStatus("connected");
    else if (states.includes("connecting") || states.includes("new")) setPeerStatus("connecting");
    else if (states.includes("failed")) setPeerStatus("failed");
    else setPeerStatus(signalSocketRef.current?.readyState === WebSocket.OPEN ? "waiting" : "offline");
  }

  function removeVoicePeer(sessionId: string) {
    const restartTimer = iceRestartTimersRef.current.get(sessionId);
    if (restartTimer !== undefined) window.clearTimeout(restartTimer);
    iceRestartTimersRef.current.delete(sessionId);
    voiceMeshChannelsRef.current.get(sessionId)?.close();
    voiceMeshChannelsRef.current.delete(sessionId);
    voiceMeshPeersRef.current.get(sessionId)?.close();
    voiceMeshPeersRef.current.delete(sessionId);
    const audio = voiceMeshAudiosRef.current.get(sessionId);
    if (audio) { audio.pause(); audio.srcObject = null; }
    voiceMeshAudiosRef.current.delete(sessionId);
    voiceMeshMicSendersRef.current.delete(sessionId);
    screenMeshSendersRef.current.delete(sessionId);
    pendingIceRef.current.delete(sessionId);
    if (remoteScreenOwnerRef.current === sessionId) clearRemoteScreen();
  }

  function closeVoiceMesh() {
    for (const sessionId of [...voiceMeshPeersRef.current.keys()]) removeVoicePeer(sessionId);
    iceRestartTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    iceRestartTimersRef.current.clear();
    voiceMeshPeersRef.current.clear();
    voiceMeshChannelsRef.current.clear();
    clearRemoteScreen();
    setPeerStatus("offline");
  }

  function broadcastWire(message: WireMessage) {
    const raw = JSON.stringify(message);
    let sent = 0;
    voiceMeshChannelsRef.current.forEach((dataChannel) => {
      if (dataChannel.readyState === "open") { dataChannel.send(raw); sent += 1; }
    });
    return sent;
  }

  function handleWireMessage(raw: string) {
    try {
      const data = JSON.parse(raw) as WireMessage;
      if (data.type === "screen_state") {
        if (!data.active) clearRemoteScreen();
        else setReceivingScreen(true);
        return;
      }
      if (data.type === "playback_state") { void applyPlaybackState(data.paused, false); return; }
      if (data.type === "vote_request") {
        setVote({ id: data.id, yes: 1, no: 0, choice: null, total: Math.max(1, data.total) });
        return;
      }
      if (data.type === "vote_result") {
        resolvedVotesRef.current.add(data.id);
        if (data.approved) void applyPlaybackState(true, false);
        else setNotice("Votação encerrada: a pausa não foi aprovada.");
        setVote((current) => current?.id === data.id ? null : current);
        return;
      }
      if (data.type === "vote") {
        setVote((current) => {
          if (!current || current.id !== data.id || resolvedVotesRef.current.has(data.id)) return current;
          const next = { ...current, [data.choice]: current[data.choice] + 1 };
          const required = Math.floor(next.total / 2) + 1;
          if (next.yes >= required) void finishVote(next.id, true);
          else if (next.no > next.total - required) void finishVote(next.id, false);
          return next;
        });
      }
    } catch { /* ignora controle P2P inválido */ }
  }

  async function finishVote(id: string, approved: boolean) {
    if (resolvedVotesRef.current.has(id)) return;
    resolvedVotesRef.current.add(id);
    broadcastWire({ type: "vote_result", id, approved });
    if (approved) await applyPlaybackState(true, false);
    else setNotice("Votação encerrada: a pausa não foi aprovada.");
    setVote((current) => current?.id === id ? null : current);
  }

  function setPlaybackOutputMuted(muted: boolean) {
    outputMutedRef.current = muted;
    setOutputMutedState(muted);
    voiceMeshAudiosRef.current.forEach((audio) => {
      audio.muted = muted;
      if (!muted) void audio.play().catch(() => setAudioPlaybackBlocked(true));
    });
    if (screenAudioRef.current) {
      screenAudioRef.current.muted = muted;
      if (!muted && screenAudioRef.current.srcObject) void screenAudioRef.current.play().catch(() => setAudioPlaybackBlocked(true));
    }
    if (!muted) void playRemoteAudio();
  }

  async function playRemoteAudio() {
    try {
      const plays = [...voiceMeshAudiosRef.current.values()].filter((audio) => audio.srcObject).map((audio) => audio.play());
      if (screenAudioRef.current?.srcObject) plays.push(screenAudioRef.current.play());
      await Promise.all(plays);
      setAudioPlaybackBlocked(false);
    } catch {
      setAudioPlaybackBlocked(true);
      setNotice("O navegador bloqueou a voz. Clique novamente em Ativar voz.");
    }
  }

  async function enableMic(deviceId?: string): Promise<boolean> {
    if (micStreamRef.current?.active && !deviceId) return true;
    try {
      const previousStream = micStreamRef.current;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      const newTrack = stream.getAudioTracks()[0];
      await Promise.all([...voiceMeshMicSendersRef.current.values()].map((sender) => sender.replaceTrack(newTrack)));
      previousStream?.getTracks().forEach((track) => track.stop());
      micStreamRef.current = stream;
      newTrack.enabled = !micMutedRef.current;
      startMicrophoneMeter(stream);
      setNotice(voiceMeshPeersRef.current.size ? "Microfone alterado na chamada P2P." : "Microfone pronto para entrar na chamada.");
      return true;
    } catch {
      setNotice("Permissão do microfone negada ou dispositivo indisponível.");
      return false;
    }
  }

  function startMicrophoneMeter(stream: MediaStream) {
    stopMicrophoneMeter();
    const audioContext = new AudioContext();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    audioContext.createMediaStreamSource(stream).connect(analyser);
    audioContextRef.current = audioContext;
    const samples = new Uint8Array(analyser.frequencyBinCount);
    const update = () => {
      analyser.getByteFrequencyData(samples);
      const level = Math.min(100, Math.round(samples.reduce((sum, value) => sum + value, 0) / samples.length * 1.65));
      setMicLevel(level);
      const timestamp = performance.now();
      if (timestamp - lastActivitySentRef.current > 120) {
        onLocalVoiceActivity(micMutedRef.current ? 0 : level, micMutedRef.current);
        lastActivitySentRef.current = timestamp;
      }
      meterFrameRef.current = requestAnimationFrame(update);
    };
    update();
  }

  function stopMicrophoneMeter() {
    if (meterFrameRef.current) cancelAnimationFrame(meterFrameRef.current);
    meterFrameRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
  }

  function setMicrophoneMuted(muted: boolean) {
    micMutedRef.current = muted;
    micStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    setMicMuted(muted);
    onLocalVoiceActivity(muted ? 0 : micLevel, muted);
  }

  async function shareScreen() {
    if (!isCurrentVoiceChannel) { setNotice("Entre nesta sala de voz antes de transmitir."); return; }
    if (signalSocketRef.current?.readyState !== WebSocket.OPEN) {
      setShareModal(false);
      setNotice("Aguarde a conexão WebSocket da sala antes de transmitir.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1920, max: 1920 }, height: { ideal: 1080, max: 1080 }, frameRate: { ideal: 30, max: 30 } },
        audio: shareAudio,
      });
      screenStreamRef.current = stream;

      for (const [sessionId, peer] of voiceMeshPeersRef.current) {
        const senders: ScreenSenders = {};
        const videoTrack = stream.getVideoTracks()[0];
        const audioTrack = stream.getAudioTracks()[0];
        if (videoTrack) senders.video = peer.addTrack(videoTrack, stream);
        if (audioTrack) senders.audio = peer.addTrack(audioTrack, stream);
        screenMeshSendersRef.current.set(sessionId, senders);
      }
      await Promise.all([...voiceMeshPeersRef.current.keys()].map((sessionId) => renegotiatePeer(sessionId)));

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        await videoRef.current.play();
      }
      setPlaybackPaused(false);
      setScreenSharing(true);
      screenSharingRef.current = true;
      broadcastWire({ type: "screen_state", active: true });
      setShareModal(false);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => { if (screenSharingRef.current) void stopSharing(); });
      setNotice(`Tela P2P ativa em até 1080p/30 fps ${shareAudio ? "com áudio" : "sem áudio"}.`);
    } catch {
      setNotice("Compartilhamento cancelado.");
    }
  }

  async function stopSharing() {
    await stopCurrentScreen(true);
    setNotice("Transmissão encerrada.");
  }

  async function stopCurrentScreen(renegotiate: boolean) {
    if (!screenStreamRef.current && !screenSharingRef.current) return;
    for (const [sessionId, senders] of screenMeshSendersRef.current) {
      const peer = voiceMeshPeersRef.current.get(sessionId);
      if (!peer) continue;
      if (senders.video) peer.removeTrack(senders.video);
      if (senders.audio) peer.removeTrack(senders.audio);
    }
    screenMeshSendersRef.current.clear();
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    setScreenSharing(false);
    screenSharingRef.current = false;
    broadcastWire({ type: "screen_state", active: false });
    if (renegotiate) await Promise.all([...voiceMeshPeersRef.current.keys()].map((sessionId) => renegotiatePeer(sessionId)));
    if (videoRef.current) {
      videoRef.current.srcObject = remoteScreenStreamRef.current;
      videoRef.current.muted = true;
      if (remoteScreenStreamRef.current) void videoRef.current.play();
    }
    setPlaybackPaused(false);
  }

  async function applyPlaybackState(paused: boolean, broadcast = true) {
    screenStreamRef.current?.getTracks().forEach((track) => { track.enabled = !paused; });
    const player = videoRef.current;
    if (paused) player?.pause();
    else if (player?.srcObject) {
      try { await player.play(); }
      catch {
        setPlaybackPaused(true);
        setNotice("O navegador bloqueou a retomada automática. Clique novamente em Retomar vídeo.");
        return;
      }
    }
    setPlaybackPaused(paused);
    if (broadcast) broadcastWire({ type: "playback_state", paused });
    setNotice(paused ? "Votação aprovada: a transmissão P2P foi pausada para todos." : "Transmissão retomada para todos.");
  }

  function requestVote() {
    const total = [...voiceMeshChannelsRef.current.values()].filter((item) => item.readyState === "open").length + 1;
    if (total === 1) { void applyPlaybackState(true); return; }
    const next = { id: crypto.randomUUID(), yes: 1, no: 0, choice: "yes" as const, total };
    setVote(next);
    broadcastWire({ type: "vote_request", id: next.id, total });
    setNotice("Votação enviada aos participantes da chamada.");
  }

  function castVote(choice: VoteChoice) {
    if (!vote || vote.choice) return;
    const next = { ...vote, [choice]: vote[choice] + 1, choice };
    setVote(next);
    broadcastWire({ type: "vote", id: vote.id, choice });
    const required = Math.floor(next.total / 2) + 1;
    if (next.yes >= required) void finishVote(next.id, true);
    else if (next.no > next.total - required) void finishVote(next.id, false);
    setNotice("Seu voto foi enviado.");
  }

  function leaveVoice() {
    signalSocketRef.current?.close(1000, "saindo da sala");
    signalSocketRef.current = null;
    closeVoiceMesh();
    void stopCurrentScreen(false);
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    stopMicrophoneMeter();
    clearRemoteScreen();
    setMicMuted(false);
    micMutedRef.current = false;
    setMicLevel(0);
    onLocalVoiceActivity(0, true);
  }

  function openParamount() {
    window.open("https://www.paramountplus.com/br/", "_blank", "noopener,noreferrer");
    localStorage.setItem("circulo-paramount-open", "1");
    setParamountOpen(true);
    setNotice("Faça login na aba oficial. Sua senha nunca passa pelo Concord.");
  }

  async function copyInvite() {
    const link = `${window.location.origin}${window.location.pathname}#channel=${activeVoiceChannelId || channel.id}`;
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Link da sala copiado. Seu amigo entra após fazer login no Concord.");
    } catch { setNotice("Não foi possível copiar o link automaticamente."); }
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const text = message.trim();
    if (!text) return;
    try {
      const result = await api<{ message: ChatMessage }>(`/api/channels/${channel.id}/messages`, { method: "POST", body: JSON.stringify({ body: text }) });
      setMessages((current) => [...current.filter((item) => item.id !== result.message.id), result.message]);
      setMessage("");
    } catch { setNotice("Não foi possível enviar a mensagem ao servidor."); }
  }

  return (
    <main className="retro-shell chat-first-shell">
      <header className="retro-header chat-toolbar">
        <a className="retro-brand" href="#top">Concord</a>
        <div className="protocol-line"><span className="green-dot" /> {serverName} / <b>{channel.name}</b></div>
        <div className="chat-toolbar-actions">
          <button disabled={!isCurrentVoiceChannel || peerStatus === "offline" || peerStatus === "failed"} title={!isCurrentVoiceChannel ? "Entre nesta sala de voz para transmitir" : undefined} className={screenSharing ? "stop-button" : ""} onClick={screenSharing ? () => void stopSharing() : () => setShareModal(true)}>{screenSharing ? "Parar transmissão" : "Transmitir tela"}</button>
          <button disabled={!activeVoiceChannelId} onClick={() => void copyInvite()}>Copiar convite</button>
          {audioPlaybackBlocked && <button onClick={() => void playRemoteAudio()}>Ativar voz</button>}
          {playbackPaused ? <button disabled={!activeVoiceChannelId} onClick={() => void applyPlaybackState(false)}>Retomar vídeo</button> : <button disabled={!connected || (!screenSharing && !receivingScreen)} onClick={requestVote}>Votar pausa</button>}
        </div>
      </header>
      <audio ref={screenAudioRef} autoPlay muted={outputMuted} aria-label="Áudio remoto da transmissão" />
      <section className="chat-first-content" id="top">
        <section className="broadcast-panel" hidden={!screenSharing && !receivingScreen}>
          <div className="window-title"><span>Transmissão de {channel.name}</span><span>● AO VIVO — P2P</span></div>
          <div className="retro-player"><video ref={videoRef} autoPlay playsInline muted className="retro-video active" /><div className="stream-spec">até 1920×1080 • 30 fps • áudio {shareAudio ? "ligado" : "desligado"}</div></div>
        </section>
        <section className="chat-terminal primary-chat">
          <div className="window-title"><span>{channel.kind === "text" ? "#" : "◖"} {channel.name}</span><span>{activeVoiceChannelId ? (micMuted ? "VOZ — MUDO" : `P2P — ${peerStatus.toUpperCase()}`) : "CHAT"}</span></div>
          <div className="chat-log">{messages.length === 0 ? <div className="empty-chat">Nenhuma mensagem em #{channel.name}.<br />Comece a conversa desta sala.</div> : messages.map((item) => <article key={item.id} className={item.userId === user.id ? "mine" : "theirs"}><header>{item.displayName} <time>{new Date(item.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time></header><p>{item.body}</p></article>)}</div>
          <form className="retro-chat-form" onSubmit={sendMessage}><label htmlFor="chat-input">mensagem em #{channel.name}:</label><div><span>&gt;</span><input id="chat-input" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="digite uma mensagem" maxLength={1000} /><button>ENVIAR</button></div></form>
          <footer><span>Sem analytics</span><span>Histórico desta sala</span><span>Voz WebRTC P2P criptografada</span><span>Sinalização WebSocket</span></footer>
        </section>
      </section>

      {vote && <div className="retro-modal"><section><div className="window-title"><span>Votação para pausar</span><button onClick={() => setVote(null)}>Fechar</button></div><div className="modal-body"><span className="pause-symbol">Ⅱ</span><h2>Pausar a transmissão?</h2><p>A maioria dos participantes da chamada precisa aprovar.</p><div className="vote-meter"><span style={{ width: `${Math.min(100, vote.yes / Math.max(1, vote.total) * 100)}%` }} /></div><small>Sim: {vote.yes} &nbsp;|&nbsp; Não: {vote.no} &nbsp;|&nbsp; Participantes: {vote.total}</small><div><button onClick={() => castVote("yes")} disabled={Boolean(vote.choice)}>Sim, pausar</button><button onClick={() => castVote("no")} disabled={Boolean(vote.choice)}>Não</button></div></div></section></div>}
      {shareModal && <div className="retro-modal"><section className="share-dialog"><div className="window-title"><span>Transmitir para {channel.name}</span><button onClick={() => setShareModal(false)}>Fechar</button></div><div className="modal-body"><span className="old-camera">▶</span><h2>Escolher o que transmitir</h2><p>Abra a Paramount+ primeiro ou compartilhe qualquer tela. A seleção final é protegida pelo navegador.</p><div className="share-source"><button onClick={openParamount}>{paramountOpen ? "Abrir Paramount+ novamente" : "Abrir e fazer login na Paramount+"}</button><small>A senha permanece somente no site oficial.</small></div><div className="share-options"><label><span>Qualidade</span><select defaultValue="1080"><option value="1080">Full HD — 1080p</option></select></label><label><span>Quadros</span><select defaultValue="30"><option value="30">30 fps</option></select></label><label className="audio-option"><input type="checkbox" checked={shareAudio} onChange={(event) => setShareAudio(event.target.checked)} /> Compartilhar também o áudio da aba</label></div><button className="account-primary" onClick={() => void shareScreen()}>Escolher tela ou aba</button></div></section></div>}
      {notice && <div className="retro-toast">{notice}</div>}
    </main>
  );
});

export default RoomClient;

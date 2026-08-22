"use client";

import { FormEvent, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { API_URL, api } from "./api-client";
import type { User } from "./workspace-client";

type Channel = { id: string; serverId: string; name: string; kind: "text" | "voice"; createdBy: string; createdAt: string };
type ChatMessage = { id: string; channelId: string; userId: string; displayName: string; body: string; createdAt: string };
type WireMessage =
  | { type: "vote_request"; id: string }
  | { type: "vote"; id: string; choice: "yes" | "no" }
  | { type: "vote_result"; id: string; approved: boolean }
  | { type: "playback_state"; paused: boolean }
  | { type: "screen_state"; active: boolean }
  | { type: "presence"; displayName: string }
  | { type: "voice_activity"; level: number; speaking: boolean };

type SignalMessage =
  | { type: "signal_ready" | "peer_ready" | "peer_left" | "room_full" }
  | { type: "offer" | "answer"; description: string };
type VoiceRtcPeer = { sessionId: string; userId: string; displayName: string };
type VoiceRtcSignal = { id: number; senderSessionId: string; type: "offer" | "answer"; description: string };

export type RoomClientHandle = {
  prepareMicrophone(): Promise<boolean>;
  changeMicrophone(deviceId: string): Promise<boolean>;
  setMuted(muted: boolean): void;
  setOutputMuted(muted: boolean): void;
  leaveVoice(): void;
  resetPeer(): void;
};

type RoomClientProps = {
  user: User;
  serverName: string;
  channel: Channel;
  voiceJoined: boolean;
  onJoinVoice(): Promise<boolean>;
  onLocalVoiceActivity(level: number, muted: boolean): void;
};

const rtcConfig = (lanOnly: boolean): RTCConfiguration => ({
  iceServers: lanOnly ? [] : [{ urls: "stun:stun.cloudflare.com:3478" }],
  iceCandidatePoolSize: 4,
});

function encodeDescription(description: RTCSessionDescriptionInit) {
  const bytes = new TextEncoder().encode(JSON.stringify(description));
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeDescription(value: string): RTCSessionDescriptionInit {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
}

function waitForIce(peer: RTCPeerConnection) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timeout = window.setTimeout(resolve, 6000);
    const listener = () => {
      if (peer.iceGatheringState === "complete") {
        window.clearTimeout(timeout);
        peer.removeEventListener("icegatheringstatechange", listener);
        resolve();
      }
    };
    peer.addEventListener("icegatheringstatechange", listener);
  });
}

const RoomClient = forwardRef<RoomClientHandle, RoomClientProps>(function RoomClient({ user, serverName, channel, voiceJoined, onJoinVoice, onLocalVoiceActivity }, ref) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const signalSocketRef = useRef<WebSocket | null>(null);
  const voiceMeshPeersRef = useRef(new Map<string, RTCPeerConnection>());
  const voiceMeshAudiosRef = useRef(new Map<string, HTMLAudioElement>());
  const screenVideoSenderRef = useRef<RTCRtpSender | null>(null);
  const screenAudioSenderRef = useRef<RTCRtpSender | null>(null);
  const screenSharingRef = useRef(false);
  const outputMutedRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const lastActivitySentRef = useRef(0);

  const [roomCode, setRoomCode] = useState("-------");
  const [paramountOpen, setParamountOpen] = useState(false);
  const [shareAudio, setShareAudio] = useState(true);
  const [shareModal, setShareModal] = useState(false);
  const [pairingModal, setPairingModal] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [receivingScreen, setReceivingScreen] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [outputMuted, setOutputMutedState] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [remoteMicLevel, setRemoteMicLevel] = useState(0);
  const [remoteName, setRemoteName] = useState("amigo");
  const [lanOnly, setLanOnly] = useState(false);
  const [peerStatus, setPeerStatus] = useState<"offline" | "waiting" | "connecting" | "connected" | "failed">("offline");
  const [pendingOffer, setPendingOffer] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState("");
  const [answerCode, setAnswerCode] = useState("");
  const [answerInput, setAnswerInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [vote, setVote] = useState<{ id: string; yes: number; no: number; choice: "yes" | "no" | null } | null>(null);
  const [playbackPaused, setPlaybackPaused] = useState(false);

  useEffect(() => {
    const storageKey = `circulo-room-${channel.id}`;
    const existing = sessionStorage.getItem(storageKey);
    const generated = existing ?? channel.id.slice(0, 7).toUpperCase();
    sessionStorage.setItem(storageKey, generated);
    setRoomCode(generated);
    setParamountOpen(localStorage.getItem("circulo-paramount-open") === "1");
    const params = new URLSearchParams(window.location.hash.slice(1));
    const offer = params.get("join");
    if (offer) { setPendingOffer(offer); setPairingModal(true); }
  }, [channel.id]);

  useEffect(() => {
    let active = true;
    const loadMessages = async () => {
      try {
        const result = await api<{ messages: ChatMessage[] }>(`/api/channels/${channel.id}/messages`);
        if (active) setMessages(result.messages);
      } catch { /* a conexão pode estar iniciando */ }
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

  useEffect(() => () => {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    peerRef.current?.close();
    remoteStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (meterFrameRef.current) cancelAnimationFrame(meterFrameRef.current);
    void audioContextRef.current?.close();
  }, []);

  useEffect(() => {
    if (!voiceJoined || channel.kind !== "voice") return;
    let active = true;
    let after = 0;
    let polling = false;
    const sessionId = crypto.randomUUID();
    const sendSignal = (targetSessionId: string, type: "offer" | "answer", description: RTCSessionDescriptionInit) =>
      api(`/api/voice/${channel.id}/rtc/signals`, { method: "POST", body: JSON.stringify({ sessionId, targetSessionId, type, description: encodeDescription(description) }) });
    const offerTo = async (targetSessionId: string) => {
      const peer = createVoiceMeshPeer(targetSessionId);
      const offer = await peer.createOffer(); await peer.setLocalDescription(offer); await waitForIce(peer);
      await sendSignal(targetSessionId, "offer", peer.localDescription!);
    };
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const result = await api<{ signals: VoiceRtcSignal[] }>(`/api/voice/${channel.id}/rtc/signals?sessionId=${sessionId}&after=${after}`);
        for (const signal of result.signals) {
          after = Math.max(after, signal.id);
          const peer = createVoiceMeshPeer(signal.senderSessionId);
          if (signal.type === "offer") {
            await peer.setRemoteDescription(decodeDescription(signal.description));
            const answer = await peer.createAnswer(); await peer.setLocalDescription(answer); await waitForIce(peer);
            await sendSignal(signal.senderSessionId, "answer", peer.localDescription!);
          } else if (peer.signalingState === "have-local-offer") await peer.setRemoteDescription(decodeDescription(signal.description));
        }
      } catch { if (active) setPeerStatus("failed"); }
      finally { polling = false; }
    };
    void (async () => {
      try {
        const joined = await api<{ peers: VoiceRtcPeer[] }>(`/api/voice/${channel.id}/rtc/join`, { method: "POST", body: JSON.stringify({ sessionId }) });
        if (!active) return;
        setPeerStatus(joined.peers.length ? "connecting" : "waiting");
        for (const peer of joined.peers) await offerTo(peer.sessionId);
        await poll();
      } catch { if (active) setPeerStatus("failed"); }
    })();
    const pollInterval = window.setInterval(() => { if (active) void poll(); }, 500);
    const heartbeat = window.setInterval(() => { if (active) void api(`/api/voice/${channel.id}/rtc/heartbeat`, { method: "POST", body: JSON.stringify({ sessionId }) }); }, 5000);
    return () => {
      active = false; window.clearInterval(pollInterval); window.clearInterval(heartbeat);
      void api(`/api/voice/${channel.id}/rtc?sessionId=${sessionId}`, { method: "DELETE" }).catch(() => undefined);
      voiceMeshPeersRef.current.forEach((peer) => peer.close()); voiceMeshPeersRef.current.clear();
      voiceMeshAudiosRef.current.forEach((audio) => { audio.pause(); audio.srcObject = null; }); voiceMeshAudiosRef.current.clear();
    };
  }, [voiceJoined, channel.id, channel.kind]);

  useImperativeHandle(ref, () => ({
    prepareMicrophone: enableMic,
    changeMicrophone: (deviceId) => enableMic(deviceId),
    setMuted: setMicrophoneMuted,
    setOutputMuted: setPlaybackOutputMuted,
    leaveVoice,
    resetPeer,
  }));

  function addSystemMessage(text: string) {
    setNotice(text);
  }

  function setPlaybackOutputMuted(muted: boolean) {
    outputMutedRef.current = muted;
    setOutputMutedState(muted);
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = muted;
      if (!muted) void playRemoteAudio();
    }
    voiceMeshAudiosRef.current.forEach((audio) => { audio.muted = muted; if (!muted) void audio.play(); });
  }

  function createVoiceMeshPeer(targetSessionId: string) {
    const existing = voiceMeshPeersRef.current.get(targetSessionId);
    if (existing) return existing;
    const peer = new RTCPeerConnection(rtcConfig(lanOnly));
    voiceMeshPeersRef.current.set(targetSessionId, peer);
    micStreamRef.current?.getAudioTracks().forEach((track) => peer.addTrack(track, micStreamRef.current!));
    peer.ontrack = (event) => {
      const audio = voiceMeshAudiosRef.current.get(targetSessionId) ?? new Audio();
      voiceMeshAudiosRef.current.set(targetSessionId, audio);
      audio.autoplay = true; audio.muted = outputMutedRef.current;
      audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      if (!audio.muted) void audio.play().catch(() => setAudioPlaybackBlocked(true));
    };
    peer.onconnectionstatechange = () => {
      const states = [...voiceMeshPeersRef.current.values()].map((item) => item.connectionState);
      if (states.includes("connected")) setPeerStatus("connected");
      else if (states.includes("connecting")) setPeerStatus("connecting");
      else if (states.includes("failed")) setPeerStatus("failed");
    };
    return peer;
  }

  async function playRemoteAudio() {
    const audio = remoteAudioRef.current;
    if (!audio?.srcObject) return;
    try {
      await audio.play();
      setAudioPlaybackBlocked(false);
    } catch {
      setAudioPlaybackBlocked(true);
      setNotice("O navegador bloqueou a voz. Clique em Ativar voz.");
    }
  }

  function handleWireMessage(raw: string) {
    try {
      const data = JSON.parse(raw) as WireMessage;
      if (data.type === "vote_request") setVote({ id: data.id, yes: 1, no: 0, choice: null });
      if (data.type === "presence") setRemoteName(data.displayName.slice(0, 80));
      if (data.type === "voice_activity") setRemoteMicLevel(Math.max(0, Math.min(100, data.speaking ? data.level : 0)));
      if (data.type === "screen_state") {
        setReceivingScreen(data.active);
      }
      if (data.type === "playback_state") void applyPlaybackState(data.paused, false);
      if (data.type === "vote_result") {
        if (data.approved) void applyPlaybackState(true, false);
        else setNotice("Votação encerrada: a pausa não foi aprovada.");
        setVote((current) => current?.id === data.id ? null : current);
      }
      if (data.type === "vote") {
        setVote((current) => {
          if (!current || current.id !== data.id) return current;
          const next = { ...current, [data.choice]: current[data.choice] + 1 };
          if (next.yes >= 2) {
            channelRef.current?.send(JSON.stringify({ type: "vote_result", id: data.id, approved: true } satisfies WireMessage));
            void applyPlaybackState(true, false);
            window.setTimeout(() => setVote(null), 800);
          } else if (next.no >= 1) {
            channelRef.current?.send(JSON.stringify({ type: "vote_result", id: data.id, approved: false } satisfies WireMessage));
            setNotice("Votação encerrada: a pausa não foi aprovada.");
            window.setTimeout(() => setVote(null), 800);
          }
          return next;
        });
      }
    } catch { /* descarta mensagens inválidas */ }
  }

  async function applyPlaybackState(paused: boolean, broadcast = true) {
    const player = videoRef.current;
    if (paused) player?.pause();
    else if (player?.srcObject) {
      try { await player.play(); }
      catch {
        setPlaybackPaused(true);
        setNotice("O navegador bloqueou a retomada automática. Clique em Retomar vídeo.");
        return;
      }
    }
    setPlaybackPaused(paused);
    if (broadcast && channelRef.current?.readyState === "open") {
      channelRef.current.send(JSON.stringify({ type: "playback_state", paused } satisfies WireMessage));
    }
    setNotice(paused ? "Votação aprovada: o player do Concord foi pausado para todos." : "O player do Concord foi retomado para todos.");
  }

  function bindChannel(channel: RTCDataChannel) {
    channelRef.current = channel;
    channel.onopen = () => {
      setPeerStatus("connected");
      channel.send(JSON.stringify({ type: "presence", displayName: user.displayName } satisfies WireMessage));
      channel.send(JSON.stringify({ type: "screen_state", active: screenSharingRef.current } satisfies WireMessage));
      addSystemMessage("canal P2P criptografado conectado");
    };
    channel.onclose = () => { setPeerStatus("offline"); setRemoteMicLevel(0); };
    channel.onmessage = (event) => handleWireMessage(String(event.data));
  }

  function createPeer() {
    peerRef.current?.close();
    const peer = new RTCPeerConnection(rtcConfig(lanOnly));
    peerRef.current = peer;
    peer.ontrack = (event) => {
      const remote = remoteStreamRef.current ?? new MediaStream();
      remoteStreamRef.current = remote;
      if (!remote.getTracks().some((track) => track.id === event.track.id)) remote.addTrack(event.track);
      if (videoRef.current) {
        videoRef.current.srcObject = remote;
        videoRef.current.muted = true;
        if (!playbackPaused) void videoRef.current.play();
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remote;
        remoteAudioRef.current.muted = outputMutedRef.current;
        if (!outputMutedRef.current) void playRemoteAudio();
      }
    };
    peer.ondatachannel = (event) => bindChannel(event.channel);
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") setPeerStatus("connected");
      if (["failed", "disconnected"].includes(peer.connectionState)) setPeerStatus("failed");
      if (peer.connectionState === "connecting") setPeerStatus("connecting");
    };
    micStreamRef.current?.getTracks().forEach((track) => peer.addTrack(track, micStreamRef.current!));
    const screenVideoTrack = screenStreamRef.current?.getVideoTracks()[0];
    const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0];
    screenVideoSenderRef.current = screenVideoTrack ? peer.addTrack(screenVideoTrack, screenStreamRef.current!) : null;
    screenAudioSenderRef.current = screenAudioTrack ? peer.addTrack(screenAudioTrack, screenStreamRef.current!) : null;
    return peer;
  }

  async function sendAutomaticOffer(peer: RTCPeerConnection) {
    if (signalSocketRef.current?.readyState !== WebSocket.OPEN) return false;
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    await waitForIce(peer);
    signalSocketRef.current.send(JSON.stringify({ type: "offer", description: encodeDescription(peer.localDescription!) } satisfies SignalMessage));
    return true;
  }

  async function handleSignalMessage(raw: string) {
    try {
      const data = JSON.parse(raw) as SignalMessage;
      if (data.type === "signal_ready") setPeerStatus("waiting");
      if (data.type === "peer_ready") {
        const peer = createPeer();
        bindChannel(peer.createDataChannel("concord-voice", { ordered: true }));
        await sendAutomaticOffer(peer);
        setPeerStatus("connecting");
      }
      if (data.type === "offer") {
        const peer = peerRef.current ?? createPeer();
        await peer.setRemoteDescription(decodeDescription(data.description));
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        await waitForIce(peer);
        signalSocketRef.current?.send(JSON.stringify({ type: "answer", description: encodeDescription(peer.localDescription!) } satisfies SignalMessage));
        setPeerStatus("connecting");
      }
      if (data.type === "answer" && peerRef.current) {
        await peerRef.current.setRemoteDescription(decodeDescription(data.description));
        setPeerStatus("connecting");
      }
      if (data.type === "peer_left") resetPeer();
      if (data.type === "room_full") setNotice("Esta versão conecta duas pessoas por sala de voz.");
    } catch { setNotice("Não foi possível concluir a conexão automática de voz."); }
  }

  async function enableMic(deviceId?: string): Promise<boolean> {
    if (micStreamRef.current?.active && !deviceId) return true;
    try {
      const previousStream = micStreamRef.current;
      const previousTrack = previousStream?.getAudioTracks()[0];
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      const newTrack = stream.getAudioTracks()[0];
      const sender = peerRef.current?.getSenders().find((item) => item.track?.id === previousTrack?.id);
      if (sender && newTrack) await sender.replaceTrack(newTrack);
      for (const peer of voiceMeshPeersRef.current.values()) {
        const voiceSender = peer.getSenders().find((item) => item.track?.kind === "audio");
        if (voiceSender && newTrack) await voiceSender.replaceTrack(newTrack);
      }
      previousStream?.getTracks().forEach((track) => track.stop());
      if (meterFrameRef.current) cancelAnimationFrame(meterFrameRef.current);
      void audioContextRef.current?.close();
      micStreamRef.current = stream;
      const audioContext = new AudioContext();
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioContextRef.current = audioContext;
      const samples = new Uint8Array(analyser.frequencyBinCount);
      const updateMeter = () => {
        analyser.getByteFrequencyData(samples);
        const level = Math.min(100, Math.round(samples.reduce((sum, value) => sum + value, 0) / samples.length * 1.65));
        setMicLevel(level);
        const timestamp = performance.now();
        if (timestamp - lastActivitySentRef.current > 120) {
          const muted = !(stream.getAudioTracks()[0]?.enabled ?? false);
          onLocalVoiceActivity(level, muted);
          if (channelRef.current?.readyState === "open") channelRef.current.send(JSON.stringify({ type: "voice_activity", level, speaking: level > 8 && !muted } satisfies WireMessage));
          lastActivitySentRef.current = timestamp;
        }
        meterFrameRef.current = requestAnimationFrame(updateMeter);
      };
      updateMeter();
      setMicOn(true);
      setMicMuted(false);
      setNotice("Microfone ligado. O áudio só será enviado quando o P2P conectar.");
      return true;
    } catch {
      setNotice("Permissão do microfone negada.");
      return false;
    }
  }

  function resetPeer() {
    channelRef.current?.close();
    peerRef.current?.close();
    channelRef.current = null;
    peerRef.current = null;
    screenVideoSenderRef.current = null;
    screenAudioSenderRef.current = null;
    remoteStreamRef.current?.getTracks().forEach((track) => track.stop());
    remoteStreamRef.current = null;
    if (remoteAudioRef.current) { remoteAudioRef.current.pause(); remoteAudioRef.current.srcObject = null; }
    setAudioPlaybackBlocked(false);
    setReceivingScreen(false); setRemoteMicLevel(0); setPeerStatus("offline");
    setInviteLink(""); setAnswerCode(""); setAnswerInput("");
  }

  function leaveVoice() {
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    if (meterFrameRef.current) cancelAnimationFrame(meterFrameRef.current);
    meterFrameRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
    setMicOn(false); setMicMuted(false); setMicLevel(0);
    onLocalVoiceActivity(0, true);
    stopSharing();
    resetPeer();
  }

  async function joinCurrentVoice() {
    if (channel.kind !== "voice") { setNotice("Selecione uma sala de voz para entrar."); return false; }
    if (!await enableMic()) return false;
    const joined = await onJoinVoice();
    if (!joined) leaveVoice();
    return joined;
  }

  function toggleMute() {
    const next = !micMuted;
    setMicrophoneMuted(next);
  }

  function setMicrophoneMuted(muted: boolean) {
    micStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    setMicMuted(muted);
    onLocalVoiceActivity(muted ? 0 : micLevel, muted);
  }

  async function shareScreen() {
    if (!voiceJoined || channel.kind !== "voice") { setNotice("Entre nesta sala de voz antes de transmitir."); return; }
    if (channelRef.current?.readyState !== "open") { setShareModal(false); setNotice("Conclua Conectar amigo antes de iniciar a transmissão."); return; }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1920, max: 1920 }, height: { ideal: 1080, max: 1080 }, frameRate: { ideal: 30, max: 30 } },
        audio: shareAudio,
      });
      screenStreamRef.current = stream;
      const peer = peerRef.current;
      const videoTrack = stream.getVideoTracks()[0];
      const audioTrack = stream.getAudioTracks()[0];
      if (peer && videoTrack) screenVideoSenderRef.current = peer.addTrack(videoTrack, stream);
      if (peer && audioTrack) screenAudioSenderRef.current = peer.addTrack(audioTrack, stream);
      if (peer && !await sendAutomaticOffer(peer)) throw new Error("Sinalização indisponível");
      if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.muted = true; await videoRef.current.play(); }
      setPlaybackPaused(false);
      setScreenSharing(true);
      screenSharingRef.current = true;
      if (channelRef.current?.readyState === "open") channelRef.current.send(JSON.stringify({ type: "screen_state", active: true } satisfies WireMessage));
      setShareModal(false);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => { void stopSharing(); });
      setNotice(`Tela ativa em até 1080p/30 fps ${shareAudio ? "com áudio da aba" : "sem áudio"}.`);
    } catch { setNotice("Compartilhamento cancelado."); }
  }

  async function stopSharing() {
    const peer = peerRef.current;
    if (peer && screenVideoSenderRef.current) peer.removeTrack(screenVideoSenderRef.current);
    if (peer && screenAudioSenderRef.current) peer.removeTrack(screenAudioSenderRef.current);
    screenVideoSenderRef.current = null;
    screenAudioSenderRef.current = null;
    if (peer) await sendAutomaticOffer(peer);
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = remoteStreamRef.current;
      videoRef.current.muted = true;
      if (remoteStreamRef.current) void videoRef.current.play();
    }
    setScreenSharing(false);
    screenSharingRef.current = false;
    if (channelRef.current?.readyState === "open") channelRef.current.send(JSON.stringify({ type: "screen_state", active: false } satisfies WireMessage));
    setPlaybackPaused(false);
    setNotice("Transmissão encerrada.");
  }

  function openParamount() {
    window.open("https://www.paramountplus.com/br/", "_blank", "noopener,noreferrer");
    localStorage.setItem("circulo-paramount-open", "1");
    setParamountOpen(true);
    setNotice("Faça login na aba oficial. Sua senha nunca passa pelo Concord.");
  }

  async function copyText(value: string, success: string) {
    try { await navigator.clipboard.writeText(value); setNotice(success); }
    catch { setNotice("Não foi possível copiar automaticamente."); }
  }

  async function createInvite() {
    if (!voiceJoined || channel.kind !== "voice") { setNotice("Entre nesta sala de voz antes de criar o convite."); return; }
    try {
      const peer = createPeer();
      bindChannel(peer.createDataChannel("circulo-chat", { ordered: true }));
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForIce(peer);
      const encoded = encodeDescription(peer.localDescription!);
      const link = `${window.location.origin}${window.location.pathname}#channel=${channel.id}&join=${encoded}`;
      setInviteLink(link);
      setPeerStatus("waiting");
      await copyText(link, "Convite P2P copiado. Envie para seu amigo.");
    } catch { setPeerStatus("failed"); setNotice("Não foi possível criar o convite P2P."); }
  }

  async function joinInvite() {
    if (!pendingOffer) return;
    try {
      if (!voiceJoined && !await joinCurrentVoice()) return;
      const peer = createPeer();
      setPeerStatus("connecting");
      await peer.setRemoteDescription(decodeDescription(pendingOffer));
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await waitForIce(peer);
      const encoded = encodeDescription(peer.localDescription!);
      setAnswerCode(encoded);
      await copyText(encoded, "Resposta copiada. Envie o código de volta ao anfitrião.");
    } catch { setPeerStatus("failed"); setNotice("Convite inválido ou incompatível."); }
  }

  async function applyAnswer() {
    try {
      if (!peerRef.current || !answerInput.trim()) throw new Error();
      await peerRef.current.setRemoteDescription(decodeDescription(answerInput.trim()));
      setPeerStatus("connecting");
      setNotice("Resposta aceita. Conectando diretamente…");
    } catch { setNotice("Código de resposta inválido."); }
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

  function requestVote() {
    const next = { id: crypto.randomUUID(), yes: 1, no: 0, choice: "yes" as const };
    setVote(next);
    if (channelRef.current?.readyState === "open") channelRef.current.send(JSON.stringify({ type: "vote_request", id: next.id } satisfies WireMessage));
    else setNotice("Conecte um amigo antes de abrir votação.");
  }

  function castVote(choice: "yes" | "no") {
    if (!vote || vote.choice) return;
    setVote({ ...vote, [choice]: vote[choice] + 1, choice });
    channelRef.current?.send(JSON.stringify({ type: "vote", id: vote.id, choice } satisfies WireMessage));
    setNotice("Seu voto foi enviado. Aguardando o resultado sincronizado.");
  }

  const connected = peerStatus === "connected";

  return (
    <main className="retro-shell chat-first-shell">
      <header className="retro-header chat-toolbar">
        <a className="retro-brand" href="#top">Concord</a>
        <div className="protocol-line"><span className="green-dot" /> {serverName} / <b>{channel.name}</b></div>
        <div className="chat-toolbar-actions"><button disabled={channel.kind !== "voice" || !voiceJoined || (!connected && !screenSharing)} title={!connected ? "Conecte um amigo por P2P antes de transmitir" : undefined} className={screenSharing ? "stop-button" : ""} onClick={screenSharing ? () => void stopSharing() : () => setShareModal(true)}>{screenSharing ? "Parar transmissão" : "Transmitir tela"}</button><button disabled={channel.kind !== "voice" || !voiceJoined} onClick={() => setPairingModal(true)}>Conectar amigo</button>{audioPlaybackBlocked && <button onClick={() => void playRemoteAudio()}>Ativar voz</button>}{playbackPaused ? <button disabled={!connected} onClick={() => void applyPlaybackState(false)}>Retomar vídeo</button> : <button disabled={!connected || (!screenSharing && !receivingScreen)} onClick={requestVote}>Votar pausa</button>}</div>
      </header>
      <audio ref={remoteAudioRef} autoPlay muted={outputMuted} aria-label="Áudio remoto da chamada" />
      <section className="chat-first-content" id="top">
        <section className="broadcast-panel" hidden={!screenSharing && !receivingScreen}>
          <div className="window-title"><span>Transmissão de {channel.name}</span><span>● AO VIVO</span></div>
          <div className="retro-player"><video ref={videoRef} autoPlay playsInline muted className="retro-video active" /><div className="stream-spec">1920×1080 • 30 fps • áudio {shareAudio ? "ligado" : "desligado"}</div></div>
        </section>
        <section className="chat-terminal primary-chat">
          <div className="window-title"><span>{channel.kind === "text" ? "#" : "◖"} {channel.name}</span><span>{voiceJoined ? (micMuted ? "VOZ — MUDO" : "VOZ CONECTADA") : "CHAT"}</span></div>
          <div className="chat-log">{messages.length === 0 ? <div className="empty-chat">Nenhuma mensagem em #{channel.name}.<br />Comece a conversa desta sala.</div> : messages.map((item) => <article key={item.id} className={item.userId === user.id ? "mine" : "theirs"}><header>{item.displayName} <time>{new Date(item.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time></header><p>{item.body}</p></article>)}</div>
          <form className="retro-chat-form" onSubmit={sendMessage}><label htmlFor="chat-input">mensagem em #{channel.name}:</label><div><span>&gt;</span><input id="chat-input" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="digite uma mensagem" maxLength={1000} /><button>ENVIAR</button></div></form>
          <footer><span>Sem rastreadores</span><span>Histórico desta sala</span><span>Voz P2P criptografada</span></footer>
        </section>
      </section>

      {vote && <div className="retro-modal"><section><div className="window-title"><span>Votação para pausar</span><button onClick={() => setVote(null)}>Fechar</button></div><div className="modal-body"><span className="pause-symbol">Ⅱ</span><h2>Pausar o vídeo?</h2><p>Para duas pessoas, os dois votos precisam aprovar. O resultado controla o player do Concord nos dois navegadores.</p><div className="vote-meter"><span style={{ width: `${vote.yes * 50}%` }} /></div><small>Sim: {vote.yes} &nbsp;|&nbsp; Não: {vote.no}</small><div><button onClick={() => castVote("yes")} disabled={Boolean(vote.choice)}>Sim, pausar</button><button onClick={() => castVote("no")} disabled={Boolean(vote.choice)}>Não</button></div></div></section></div>}
      {shareModal && <div className="retro-modal"><section className="share-dialog"><div className="window-title"><span>Transmitir para {channel.name}</span><button onClick={() => setShareModal(false)}>Fechar</button></div><div className="modal-body"><span className="old-camera">▶</span><h2>Escolher o que transmitir</h2><p>Abra a Paramount+ primeiro ou compartilhe qualquer tela. A seleção final é protegida pelo navegador.</p><div className="share-source"><button onClick={openParamount}>{paramountOpen ? "Abrir Paramount+ novamente" : "Abrir e fazer login na Paramount+"}</button><small>A senha permanece somente no site oficial.</small></div><div className="share-options"><label><span>Qualidade</span><select defaultValue="1080"><option value="1080">Full HD — 1080p</option></select></label><label><span>Quadros</span><select defaultValue="30"><option value="30">30 fps</option></select></label><label className="audio-option"><input type="checkbox" checked={shareAudio} onChange={(event) => setShareAudio(event.target.checked)} /> Compartilhar também o áudio da aba</label></div><button className="account-primary" onClick={shareScreen}>Escolher tela ou aba</button></div></section></div>}
      {pairingModal && <div className="retro-modal"><section className="pairing-dialog"><div className="window-title"><span>Conexão P2P — {channel.name}</span><button onClick={() => setPairingModal(false)}>Fechar</button></div><div className="classic-dialog"><div className="privacy-panel"><div><strong>Conexão direta</strong><p>Uma conexão P2P pode revelar o IP entre os participantes.</p></div><label className="lan-toggle"><input type="checkbox" checked={lanOnly} onChange={(event) => setLanOnly(event.target.checked)} disabled={peerStatus !== "offline"} /> Somente rede local</label><div className={`connection-state ${peerStatus}`}><i /> {peerStatus}</div></div>{pendingOffer ? <section className="pairing-box join-box"><h2>Você recebeu um convite</h2><p>Entre na sala e envie o código-resposta ao anfitrião.</p><button className="action-button" onClick={joinInvite}>Entrar na conexão</button>{answerCode && <textarea readOnly value={answerCode} onFocus={(event) => event.currentTarget.select()} />}</section> : <section className="pairing-box"><h2>Convidar um membro desta sala</h2><button className="action-button" disabled={!voiceJoined} onClick={createInvite}>Gerar e copiar convite</button>{inviteLink && <><input readOnly value={inviteLink} onFocus={(event) => event.currentTarget.select()} /><div className="answer-row"><input value={answerInput} onChange={(event) => setAnswerInput(event.target.value)} placeholder="Cole o código-resposta aqui" /><button onClick={applyAnswer}>Conectar</button></div></>}</section>}</div></section></div>}
      {notice && <div className="retro-toast">{notice}</div>}
    </main>
  );
});

export default RoomClient;

"use client";

import { FormEvent, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { api } from "./api-client";
import type { User } from "./workspace-client";

type Channel = { id: string; serverId: string; name: string; kind: "text" | "voice"; createdBy: string; createdAt: string };
type ChatMessage = { id: string; channelId: string; userId: string; displayName: string; body: string; createdAt: string };
type WireMessage =
  | { type: "vote_request"; id: string }
  | { type: "vote"; id: string; choice: "yes" | "no" }
  | { type: "presence"; displayName: string }
  | { type: "voice_activity"; level: number; speaking: boolean };

export type RoomClientHandle = {
  prepareMicrophone(): Promise<boolean>;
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
  const screenStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const lastActivitySentRef = useRef(0);

  const [roomCode, setRoomCode] = useState("-------");
  const [paramountOpen, setParamountOpen] = useState(false);
  const [shareAudio, setShareAudio] = useState(true);
  const [shareModal, setShareModal] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [receivingScreen, setReceivingScreen] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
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

  useEffect(() => {
    const storageKey = `circulo-room-${channel.id}`;
    const existing = sessionStorage.getItem(storageKey);
    const generated = existing ?? channel.id.slice(0, 7).toUpperCase();
    sessionStorage.setItem(storageKey, generated);
    setRoomCode(generated);
    setParamountOpen(localStorage.getItem("circulo-paramount-open") === "1");
    const params = new URLSearchParams(window.location.hash.slice(1));
    const offer = params.get("join");
    if (offer) setPendingOffer(offer);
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

  useImperativeHandle(ref, () => ({
    prepareMicrophone: enableMic,
    leaveVoice,
    resetPeer,
  }));

  function addSystemMessage(text: string) {
    setNotice(text);
  }

  function handleWireMessage(raw: string) {
    try {
      const data = JSON.parse(raw) as WireMessage;
      if (data.type === "vote_request") setVote({ id: data.id, yes: 1, no: 0, choice: null });
      if (data.type === "presence") setRemoteName(data.displayName.slice(0, 80));
      if (data.type === "voice_activity") setRemoteMicLevel(Math.max(0, Math.min(100, data.speaking ? data.level : 0)));
      if (data.type === "vote") {
        setVote((current) => {
          if (!current || current.id !== data.id) return current;
          const next = { ...current, [data.choice]: current[data.choice] + 1 };
          if (next.yes >= 2) {
            videoRef.current?.pause();
            setNotice("Votação aprovada: reprodução local pausada.");
            window.setTimeout(() => setVote(null), 800);
          }
          return next;
        });
      }
    } catch { /* descarta mensagens inválidas */ }
  }

  function bindChannel(channel: RTCDataChannel) {
    channelRef.current = channel;
    channel.onopen = () => {
      setPeerStatus("connected");
      channel.send(JSON.stringify({ type: "presence", displayName: user.displayName } satisfies WireMessage));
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
        videoRef.current.play().catch(() => setNotice("Clique em qualquer botão para liberar o áudio remoto."));
      }
      if (event.track.kind === "video") {
        setReceivingScreen(true);
        event.track.addEventListener("ended", () => setReceivingScreen(false));
      }
    };
    peer.ondatachannel = (event) => bindChannel(event.channel);
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") setPeerStatus("connected");
      if (["failed", "disconnected"].includes(peer.connectionState)) setPeerStatus("failed");
      if (peer.connectionState === "connecting") setPeerStatus("connecting");
    };
    micStreamRef.current?.getTracks().forEach((track) => peer.addTrack(track, micStreamRef.current!));
    screenStreamRef.current?.getTracks().forEach((track) => peer.addTrack(track, screenStreamRef.current!));
    return peer;
  }

  async function enableMic(): Promise<boolean> {
    if (micStreamRef.current?.active) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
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
    remoteStreamRef.current?.getTracks().forEach((track) => track.stop());
    remoteStreamRef.current = null;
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
    micStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMicMuted(next);
  }

  async function shareScreen() {
    if (!voiceJoined || channel.kind !== "voice") { setNotice("Entre nesta sala de voz antes de transmitir."); return; }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1920, max: 1920 }, height: { ideal: 1080, max: 1080 }, frameRate: { ideal: 30, max: 30 } },
        audio: shareAudio,
      });
      screenStreamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setScreenSharing(true);
      setShareModal(false);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => { setScreenSharing(false); screenStreamRef.current = null; });
      setNotice(`Tela ativa em até 1080p/30 fps ${shareAudio ? "com áudio da aba" : "sem áudio"}.`);
    } catch { setNotice("Compartilhamento cancelado."); }
  }

  function stopSharing() {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScreenSharing(false);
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
    if (choice === "yes") { videoRef.current?.pause(); setNotice("Seu voto foi enviado."); }
  }

  const connected = peerStatus === "connected";

  return (
    <main className="retro-shell">
      <header className="retro-header">
        <a className="retro-brand" href="#top">Concord</a>
        <div className="protocol-line"><span className="green-dot" /> {serverName} / <b>{channel.name}</b> &nbsp;|&nbsp; {roomCode}</div>
        <button className="plain-button" onClick={() => copyText(window.location.href.split("#")[0], "Link-base copiado.")}>Copiar endereço</button>
      </header>

      <div className="warning-bar"><strong>Aviso de privacidade:</strong> uma conexão P2P pode revelar o endereço IP entre os participantes. O modo de rede local não consulta STUN.</div>

      <section className="retro-grid" id="top">
        <div className="main-terminal">
        <div className="window-title"><span>Transmissão da sala</span><span>{screenSharing || receivingScreen ? "● AO VIVO" : "○ DESLIGADA"}</span></div>
          <div className="retro-player">
            <video ref={videoRef} autoPlay playsInline className={screenSharing || receivingScreen ? "retro-video active" : "retro-video"} />
            {!screenSharing && !receivingScreen && <div className="ascii-empty"><span className="old-camera">▶</span><h1>Nenhuma transmissão iniciada</h1><p>Faça login, compartilhe a aba e envie o convite ao seu amigo.</p></div>}
            <div className="stream-spec">Qualidade máxima: 1920×1080 • 30 fps • áudio {shareAudio ? "ligado" : "desligado"}</div>
          </div>

          <div className="control-table">
            <div className="control-step"><b>1.</b><div><strong>Paramount+</strong><small>O login acontece no site oficial. Nenhuma senha é armazenada aqui.</small></div><button onClick={openParamount}>{paramountOpen ? "Abrir novamente" : "Fazer login"}</button></div>
            <div className="control-step"><b>2.</b><div><strong>Compartilhar vídeo</strong><small>{voiceJoined ? "Visível somente aos membros desta sala de voz." : "Entre nesta sala de voz para transmitir."}</small></div><button disabled={channel.kind !== "voice" || (!voiceJoined && !screenSharing)} className={screenSharing ? "stop-button" : ""} onClick={screenSharing ? stopSharing : () => setShareModal(true)}>{screenSharing ? "Parar transmissão" : "Transmitir"}</button></div>
            <div className="control-step"><b>3.</b><div><strong>Chamada de voz</strong><small>{voiceJoined ? (micMuted ? "Microfone silenciado" : "Conectado nesta sala") : channel.kind === "voice" ? "Clique para entrar com cancelamento de ruído" : "Selecione uma sala de voz"}</small>{micOn && <div className="mic-meter" aria-label={`Atividade do microfone: ${micLevel}%`}><span style={{ width: `${micMuted ? 0 : micLevel}%` }} /></div>}</div>{voiceJoined ? <button onClick={toggleMute}>{micMuted ? "Reativar" : "Silenciar"}</button> : <button disabled={channel.kind !== "voice"} onClick={joinCurrentVoice}>Entrar na voz</button>}</div>
          </div>

          <div className="privacy-panel">
            <div><strong>Conexão direta entre vocês</strong><p>Áudio, tela e conversa usam WebRTC. O pareamento é concluído com um código-resposta.</p></div>
            <label className="lan-toggle"><input type="checkbox" checked={lanOnly} onChange={(event) => setLanOnly(event.target.checked)} disabled={peerStatus !== "offline"} /> Somente rede local</label>
            <div className={`connection-state ${peerStatus}`}><i /> {peerStatus}</div>
          </div>

          {channel.kind !== "voice" ? <section className="pairing-box"><h2>Sala de texto</h2><p>Chamadas e transmissões ficam disponíveis quando você entra em uma sala de voz na lateral.</p></section> : pendingOffer ? <section className="pairing-box join-box"><h2>Você recebeu um convite</h2><p>Ao entrar, seu nome aparecerá nesta sala de voz e você poderá receber a transmissão.</p><button className="action-button" onClick={joinInvite}>Entrar na chamada</button>{answerCode && <textarea readOnly value={answerCode} aria-label="Código de resposta" onFocus={(event) => event.currentTarget.select()} />}</section>
          : <section className="pairing-box"><h2>Convidar um amigo desta sala</h2><p>Somente membros que entrarem em {channel.name} poderão concluir a conexão e assistir.</p><button className="action-button" disabled={!voiceJoined} onClick={createInvite}>Gerar e copiar convite</button>{inviteLink && <><input readOnly value={inviteLink} aria-label="Link de convite" onFocus={(event) => event.currentTarget.select()} /><div className="answer-row"><input value={answerInput} onChange={(event) => setAnswerInput(event.target.value)} placeholder="Cole o código-resposta aqui" aria-label="Código de resposta do amigo" /><button onClick={applyAnswer}>Conectar</button></div></>}</section>}

          <div className="bottom-actions"><button onClick={requestVote} disabled={!connected}>Pedir votação para pausar</button><span>{connected ? "2 pessoas conectadas" : "1 pessoa nesta sala"}</span></div>
        </div>

        <aside className="chat-terminal">
          <div className="window-title"><span>Conversa da sala</span><span>{connected ? "CONECTADA" : "SOMENTE LOCAL"}</span></div>
          <div className="voice-members-title">Membros na sala de voz <b>{micOn || connected ? (connected ? "2 conectados" : "1 conectado") : "ninguém conectado"}</b></div>
          <div className="peer-list">{micOn && <div className={micLevel > 8 && !micMuted ? "speaking" : ""}><span className="peer-avatar">EU</span><p><strong>{user.displayName}</strong><small>{micMuted ? "microfone mudo" : "na sala de voz"}</small><span className="peer-mic-meter"><b style={{ width: `${micMuted ? 0 : micLevel}%` }} /></span></p><i /></div>}{connected && <div className={remoteMicLevel > 8 ? "speaking" : ""}><span className="peer-avatar remote">P2</span><p><strong>{remoteName}</strong><small>na sala de voz</small><span className="peer-mic-meter"><b style={{ width: `${remoteMicLevel}%` }} /></span></p><i /></div>}{!micOn && !connected && <small className="no-voice-members">Ligue o microfone para entrar nesta sala.</small>}</div>
          <div className="chat-log">{messages.length === 0 ? <div className="empty-chat">Nenhuma mensagem em #{channel.name}.<br />Comece a conversa desta sala.</div> : messages.map((item) => <article key={item.id} className={item.userId === user.id ? "mine" : "theirs"}><header>{item.displayName} <time>{new Date(item.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time></header><p>{item.body}</p></article>)}</div>
          <form className="retro-chat-form" onSubmit={sendMessage}><label htmlFor="chat-input">mensagem em #{channel.name}:</label><div><span>&gt;</span><input id="chat-input" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="digite uma mensagem" maxLength={1000} /><button>ENVIAR</button></div></form>
          <footer><span>Sem rastreadores</span><span>Histórico desta sala</span><span>Voz P2P criptografada</span></footer>
        </aside>
      </section>

      {vote && <div className="retro-modal"><section><div className="window-title"><span>Votação para pausar</span><button onClick={() => setVote(null)}>Fechar</button></div><div className="modal-body"><span className="pause-symbol">Ⅱ</span><h2>Pausar o vídeo?</h2><p>Para duas pessoas, os dois votos precisam aprovar.</p><div className="vote-meter"><span style={{ width: `${vote.yes * 50}%` }} /></div><small>Sim: {vote.yes} &nbsp;|&nbsp; Não: {vote.no}</small><div><button onClick={() => castVote("yes")} disabled={Boolean(vote.choice)}>Sim, pausar</button><button onClick={() => castVote("no")} disabled={Boolean(vote.choice)}>Não</button></div></div></section></div>}
      {shareModal && <div className="retro-modal"><section className="share-dialog"><div className="window-title"><span>Transmitir para {channel.name}</span><button onClick={() => setShareModal(false)}>Fechar</button></div><div className="modal-body"><span className="old-camera">▶</span><h2>Configurar transmissão</h2><p>Depois de confirmar, o navegador abrirá a seleção protegida de tela, janela ou aba.</p><div className="share-options"><label><span>Qualidade</span><select defaultValue="1080"><option value="1080">Full HD — 1080p</option></select></label><label><span>Quadros</span><select defaultValue="30"><option value="30">30 fps</option></select></label><label className="audio-option"><input type="checkbox" checked={shareAudio} onChange={(event) => setShareAudio(event.target.checked)} /> Compartilhar também o áudio da aba</label></div><button className="account-primary" onClick={shareScreen}>Abrir seletor de tela</button></div></section></div>}
      {notice && <div className="retro-toast">{notice}</div>}
    </main>
  );
});

export default RoomClient;

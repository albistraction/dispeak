"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type ChatMessage = { id: string; mine: boolean; name: string; text: string; time: string };
type WireMessage =
  | { type: "chat"; id: string; text: string; time: string }
  | { type: "vote_request"; id: string }
  | { type: "vote"; id: string; choice: "yes" | "no" };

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

function now() {
  return new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export default function Home() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);

  const [roomCode, setRoomCode] = useState("-------");
  const [paramountOpen, setParamountOpen] = useState(false);
  const [shareAudio, setShareAudio] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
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
    const existing = sessionStorage.getItem("circulo-room");
    const generated = existing ?? crypto.randomUUID().slice(0, 7).toUpperCase();
    sessionStorage.setItem("circulo-room", generated);
    setRoomCode(generated);
    setParamountOpen(localStorage.getItem("circulo-paramount-open") === "1");
    const params = new URLSearchParams(window.location.hash.slice(1));
    const offer = params.get("join");
    if (offer) setPendingOffer(offer);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => () => {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    peerRef.current?.close();
  }, []);

  function addSystemMessage(text: string) {
    setMessages((current) => [...current, { id: crypto.randomUUID(), mine: false, name: "sistema", text, time: now() }]);
  }

  function handleWireMessage(raw: string) {
    try {
      const data = JSON.parse(raw) as WireMessage;
      if (data.type === "chat") {
        setMessages((current) => [...current, { id: data.id, mine: false, name: "amigo", text: data.text, time: data.time }]);
      }
      if (data.type === "vote_request") setVote({ id: data.id, yes: 1, no: 0, choice: null });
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
    channel.onopen = () => { setPeerStatus("connected"); addSystemMessage("canal P2P criptografado conectado"); };
    channel.onclose = () => setPeerStatus("offline");
    channel.onmessage = (event) => handleWireMessage(String(event.data));
  }

  function createPeer() {
    peerRef.current?.close();
    const peer = new RTCPeerConnection(rtcConfig(lanOnly));
    peerRef.current = peer;
    peer.ontrack = (event) => {
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        remoteAudioRef.current.play().catch(() => setNotice("Clique em qualquer botão para liberar o áudio remoto."));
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

  async function enableMic() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      micStreamRef.current = stream;
      setMicOn(true);
      setMicMuted(false);
      setNotice("Microfone ligado. O áudio só será enviado quando o P2P conectar.");
    } catch {
      setNotice("Permissão do microfone negada.");
    }
  }

  function toggleMute() {
    const next = !micMuted;
    micStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMicMuted(next);
  }

  async function shareScreen() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1920, max: 1920 }, height: { ideal: 1080, max: 1080 }, frameRate: { ideal: 30, max: 30 } },
        audio: shareAudio,
      });
      screenStreamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setScreenSharing(true);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => { setScreenSharing(false); screenStreamRef.current = null; });
      setNotice(`Tela ativa em até 1080p/30 fps ${shareAudio ? "com áudio da aba" : "sem áudio"}.`);
    } catch { setNotice("Compartilhamento cancelado."); }
  }

  function openParamount() {
    window.open("https://www.paramountplus.com/br/", "_blank", "noopener,noreferrer");
    localStorage.setItem("circulo-paramount-open", "1");
    setParamountOpen(true);
    setNotice("Faça login na aba oficial. Sua senha nunca passa pelo Círculo.");
  }

  async function copyText(value: string, success: string) {
    try { await navigator.clipboard.writeText(value); setNotice(success); }
    catch { setNotice("Não foi possível copiar automaticamente."); }
  }

  async function createInvite() {
    try {
      const peer = createPeer();
      bindChannel(peer.createDataChannel("circulo-chat", { ordered: true }));
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForIce(peer);
      const encoded = encodeDescription(peer.localDescription!);
      const link = `${window.location.origin}${window.location.pathname}#join=${encoded}`;
      setInviteLink(link);
      setPeerStatus("waiting");
      await copyText(link, "Convite P2P copiado. Envie para seu amigo.");
    } catch { setPeerStatus("failed"); setNotice("Não foi possível criar o convite P2P."); }
  }

  async function joinInvite() {
    if (!pendingOffer) return;
    try {
      if (!micStreamRef.current) await enableMic();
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

  function sendMessage(event: FormEvent) {
    event.preventDefault();
    const text = message.trim();
    if (!text) return;
    const item = { id: crypto.randomUUID(), mine: true, name: "você", text, time: now() };
    setMessages((current) => [...current, item]);
    if (channelRef.current?.readyState === "open") channelRef.current.send(JSON.stringify({ type: "chat", id: item.id, text, time: item.time } satisfies WireMessage));
    else setNotice("Mensagem salva só neste aparelho: conecte o P2P para enviar.");
    setMessage("");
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
      <audio ref={remoteAudioRef} autoPlay />
      <header className="retro-header">
        <a className="retro-brand" href="#top">[ CÍRCULO_P2P ]</a>
        <div className="protocol-line"><span className="green-dot" /> DTLS-SRTP // SEM ANALYTICS // SALA {roomCode}</div>
        <button className="plain-button" onClick={() => copyText(window.location.href.split("#")[0], "Link-base copiado.")}>copiar link</button>
      </header>

      <div className="warning-bar">AVISO :: P2P não significa anonimato total. Participantes podem ver o IP um do outro. Use “somente rede local” para não consultar STUN.</div>

      <section className="retro-grid" id="top">
        <div className="main-terminal">
          <div className="window-title"><span>stream://paramount/player</span><span>{screenSharing ? "● LIVE" : "○ OFFLINE"}</span></div>
          <div className="retro-player">
            <video ref={videoRef} autoPlay playsInline className={screenSharing ? "retro-video active" : "retro-video"} />
            {!screenSharing && <div className="ascii-empty"><pre>{`       .       *       .
              /\\
         .   /  \\   .
            / /\\ \\
       ____/ /  \\ \\____
      /__________________\\`}</pre><h1>nenhum stream ativo</h1><p>1. login oficial → 2. compartilhar aba → 3. criar convite p2p</p></div>}
            <div className="stream-spec">VIDEO 1920×1080 MAX // 30 FPS // AUDIO {shareAudio ? "ON" : "OFF"}</div>
          </div>

          <div className="control-table">
            <div className="control-step"><b>01</b><div><strong>PARAMOUNT+</strong><small>login fora do Círculo; zero senhas armazenadas</small></div><button onClick={openParamount}>{paramountOpen ? "abrir novamente" : "fazer login"}</button></div>
            <div className="control-step"><b>02</b><div><strong>TRANSMISSÃO</strong><label><input type="checkbox" checked={shareAudio} onChange={(event) => setShareAudio(event.target.checked)} /> incluir áudio da aba</label></div><button onClick={shareScreen}>{screenSharing ? "trocar tela" : "transmitir"}</button></div>
            <div className="control-step"><b>03</b><div><strong>CHAMADA DE VOZ</strong><small>{micOn ? (micMuted ? "microfone silenciado" : "microfone pronto") : "eco e ruído reduzidos pelo navegador"}</small></div>{!micOn ? <button onClick={enableMic}>ligar mic</button> : <button onClick={toggleMute}>{micMuted ? "reativar" : "silenciar"}</button>}</div>
          </div>

          <div className="privacy-panel">
            <div><strong>CONEXÃO DIRETA P2P</strong><p>Áudio, tela e chat usam WebRTC. O servidor de deploy só entrega os arquivos do site; o pareamento abaixo é trocado por código.</p></div>
            <label className="lan-toggle"><input type="checkbox" checked={lanOnly} onChange={(event) => setLanOnly(event.target.checked)} disabled={peerStatus !== "offline"} /> somente rede local (sem STUN)</label>
            <div className={`connection-state ${peerStatus}`}><i /> {peerStatus}</div>
          </div>

          {pendingOffer ? <section className="pairing-box join-box"><h2>convite p2p detectado</h2><p>Ligue seu microfone, entre e envie o código-resposta ao anfitrião pela conversa que vocês já usam.</p><button className="action-button" onClick={joinInvite}>ENTRAR NA CHAMADA</button>{answerCode && <textarea readOnly value={answerCode} aria-label="Código de resposta" onFocus={(event) => event.currentTarget.select()} />}</section>
          : <section className="pairing-box"><h2>abrir sala com um amigo</h2><p>Ative microfone e transmissão antes do convite. Depois envie o link; seu amigo devolverá um código-resposta.</p><button className="action-button" onClick={createInvite}>GERAR + COPIAR CONVITE</button>{inviteLink && <><input readOnly value={inviteLink} aria-label="Link de convite" onFocus={(event) => event.currentTarget.select()} /><div className="answer-row"><input value={answerInput} onChange={(event) => setAnswerInput(event.target.value)} placeholder="cole o código-resposta aqui" aria-label="Código de resposta do amigo" /><button onClick={applyAnswer}>conectar</button></div></>}</section>}

          <div className="bottom-actions"><button onClick={requestVote} disabled={!connected}>[ pedir votação para pausar ]</button><span>{connected ? "2 peers conectados" : "1 peer nesta sala"}</span></div>
        </div>

        <aside className="chat-terminal">
          <div className="window-title"><span>chat.dat</span><span>{connected ? "P2P" : "LOCAL"}</span></div>
          <div className="peer-list"><div><span className="peer-avatar">EU</span><p><strong>você</strong><small>{micOn ? (micMuted ? "mic mudo" : "voz pronta") : "sem microfone"}</small></p><i /></div>{connected && <div><span className="peer-avatar remote">P2</span><p><strong>amigo</strong><small>voz conectada</small></p><i /></div>}</div>
          <div className="chat-log">{messages.length === 0 ? <div className="empty-chat">-- nenhuma mensagem --<br />o histórico não é salvo no servidor</div> : messages.map((item) => <article key={item.id} className={item.mine ? "mine" : "theirs"}><header>&lt;{item.name}&gt; <time>{item.time}</time></header><p>{item.text}</p></article>)}</div>
          <form className="retro-chat-form" onSubmit={sendMessage}><label htmlFor="chat-input">mensagem:</label><div><span>&gt;</span><input id="chat-input" value={message} onChange={(event) => setMessage(event.target.value)} placeholder={connected ? "digite para seu amigo" : "conecte o p2p para enviar"} maxLength={500} /><button>ENVIAR</button></div></form>
          <footer><span>sem cookies de rastreamento</span><span>sem banco de mensagens</span><span>canal de dados criptografado</span></footer>
        </aside>
      </section>

      {vote && <div className="retro-modal"><section><div className="window-title"><span>vote_pause.exe</span><button onClick={() => setVote(null)}>X</button></div><div className="modal-body"><pre>[ || ]</pre><h2>PAUSAR O VÍDEO?</h2><p>Para duas pessoas, os dois votos precisam aprovar.</p><div className="vote-meter"><span style={{ width: `${vote.yes * 50}%` }} /></div><small>SIM: {vote.yes} // NÃO: {vote.no}</small><div><button onClick={() => castVote("yes")} disabled={Boolean(vote.choice)}>SIM, PAUSAR</button><button onClick={() => castVote("no")} disabled={Boolean(vote.choice)}>NÃO</button></div></div></section></div>}
      {notice && <div className="retro-toast">:: {notice}</div>}
    </main>
  );
}

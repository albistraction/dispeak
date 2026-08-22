"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type Message = { name: string; text: string; time: string; color: string };

const initialMessages: Message[] = [
  { name: "Bia", text: "Cheguei! Pode dar o play 🍿", time: "21:03", color: "#ff9d6c" },
  { name: "Rafa", text: "O áudio tá perfeito aqui", time: "21:04", color: "#6fb7ff" },
  { name: "Nina", text: "Essa abertura é linda demais", time: "21:05", color: "#b8a1ff" },
];

const members = [
  { name: "Lucas", initials: "LU", role: "Anfitrião", color: "#e9c86b" },
  { name: "Bia", initials: "BI", role: "Assistindo", color: "#ff9d6c" },
  { name: "Rafa", initials: "RA", role: "Assistindo", color: "#6fb7ff" },
  { name: "Nina", initials: "NI", role: "Assistindo", color: "#b8a1ff" },
];

export default function Home() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const [providerConnected, setProviderConnected] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [message, setMessage] = useState("");
  const [voteOpen, setVoteOpen] = useState(false);
  const [voteChoice, setVoteChoice] = useState<"yes" | "no" | null>(null);
  const [votes, setVotes] = useState({ yes: 2, no: 0 });
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function startSharing() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice("Este navegador não oferece compartilhamento de tela.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1920, max: 1920 },
          height: { ideal: 1080, max: 1080 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: true,
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setStreaming(true);
      setProviderConnected(true);
      setNotice("Transmissão iniciada em até 1080p · 30 fps.");
      stream.getVideoTracks()[0]?.addEventListener("ended", () => setStreaming(false));
    } catch {
      setNotice("Compartilhamento cancelado. Escolha a aba da Paramount+ para continuar.");
    }
  }

  function stopSharing() {
    const stream = videoRef.current?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreaming(false);
    setNotice("Transmissão encerrada.");
  }

  function requestPauseVote() {
    setVotes({ yes: 2, no: 0 });
    setVoteChoice(null);
    setVoteOpen(true);
  }

  function castVote(choice: "yes" | "no") {
    if (voteChoice) return;
    setVoteChoice(choice);
    const next = { ...votes, [choice]: votes[choice] + 1 };
    setVotes(next);
    if (next.yes >= 3) {
      videoRef.current?.pause();
      window.setTimeout(() => {
        setVoteOpen(false);
        setNotice("Maioria alcançada. O vídeo foi pausado para todos.");
      }, 700);
    }
  }

  function sendMessage(event: FormEvent) {
    event.preventDefault();
    const clean = message.trim();
    if (!clean) return;
    setMessages((current) => [...current, {
      name: "Lucas", text: clean,
      time: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), color: "#e9c86b",
    }]);
    setMessage("");
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/sala/NORTE-27`);
      setCopied(true);
      setNotice("Link da sala copiado.");
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setNotice("Código da sala: NORTE-27");
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Círculo Party — início">
          <span className="brand-mark"><span>★</span></span>
          <span>CÍRCULO <em>party</em></span>
        </a>
        <div className="room-title"><span className="live-dot" /><span>Sala do Lucas</span><small>·</small><span className="room-code">NORTE–27</span></div>
        <div className="header-actions">
          <button className="invite-button" onClick={copyInvite}><span>{copied ? "✓" : "+"}</span>{copied ? "Copiado" : "Convidar"}</button>
          <button className="avatar-button" aria-label="Abrir perfil">LU</button>
        </div>
      </header>

      <section className="content-grid">
        <div className="watch-column">
          <div className="player" ref={playerRef}>
            <video ref={videoRef} className={streaming ? "screen-video visible" : "screen-video"} autoPlay playsInline />
            {!streaming && (
              <div className="player-placeholder">
                <div className="aurora aurora-one" /><div className="aurora aurora-two" />
                <div className="mountain-orbit"><div className="peak" /><span className="orbit-star s1">★</span><span className="orbit-star s2">★</span><span className="orbit-star s3">★</span><span className="orbit-star s4">★</span></div>
                <div className="placeholder-copy">
                  <span className="eyebrow">PRONTO PARA COMEÇAR</span>
                  <h1>Sua sessão, no tempo de todos.</h1>
                  <p>Abra a Paramount+ em outra aba e compartilhe apenas o player.</p>
                  <button className="primary-button" onClick={startSharing}><span className="screen-icon">▣</span> Compartilhar player</button>
                  <button className="text-button" onClick={() => { setProviderConnected(true); setNotice("Conta marcada como conectada para esta demonstração."); }}>
                    {providerConnected ? "✓ Paramount+ conectada" : "Conectar Paramount+ primeiro"}
                  </button>
                </div>
              </div>
            )}
            <div className="quality-badge"><span /> FULL HD <b>30</b> FPS</div>
            <div className="player-controls">
              <div className="now-playing"><span className="mini-poster">SNW</span><div><strong>Star Trek: Strange New Worlds</strong><small>T3 · E4 — A Seiva da Vida</small></div></div>
              <div className="control-actions">
                <button onClick={requestPauseVote} className="vote-trigger" title="Solicitar votação de pausa"><span>Ⅱ</span> Pedir pausa</button>
                <button onClick={() => playerRef.current?.requestFullscreen()} aria-label="Tela cheia" className="icon-button">⛶</button>
                {streaming && <button onClick={stopSharing} aria-label="Encerrar transmissão" className="icon-button stop">■</button>}
              </div>
            </div>
          </div>

          <div className="session-strip">
            <div className="session-status"><span className={streaming ? "pulse" : "pulse idle"} /><div><strong>{streaming ? "TRANSMITINDO AGORA" : "SALA PRONTA"}</strong><small>{streaming ? "1080p · 30 fps · Latência baixa" : "Aguardando o anfitrião compartilhar"}</small></div></div>
            <div className="member-stack" aria-label="4 participantes">{members.map((member) => <span key={member.name} style={{ background: member.color }}>{member.initials}</span>)}<b>4 na sala</b></div>
            <button className="dots-button" aria-label="Mais opções">•••</button>
          </div>

          <aside className="drm-note"><span>ⓘ</span><p><strong>Conteúdo protegido:</strong> alguns títulos podem aparecer como tela preta por causa do DRM da Paramount+. O Círculo não contorna essa proteção.</p></aside>
        </div>

        <aside className="side-panel">
          <div className="panel-tabs"><button className="active">Conversa <span>{messages.length}</span></button><button>Pessoas <span>4</span></button></div>
          <div className="members-row">
            {members.map((member) => <div className="member" key={member.name} title={`${member.name} — ${member.role}`}><span style={{ background: member.color }}>{member.initials}</span><i /><small>{member.name}</small></div>)}
            <button className="add-member" onClick={copyInvite} aria-label="Convidar participante">+</button>
          </div>
          <div className="chat-day"><span>Hoje · 21:03</span></div>
          <div className="messages" aria-live="polite">
            {messages.map((item, index) => <article className="message" key={`${item.time}-${index}`}><span className="message-avatar" style={{ background: item.color }}>{item.name.slice(0, 2).toUpperCase()}</span><div><div className="message-meta"><strong>{item.name}</strong><time>{item.time}</time></div><p>{item.text}</p></div></article>)}
            <div className="system-message"><span>★</span><p><strong>Sincronização ativa</strong><br />Todos estão no mesmo momento.</p></div>
          </div>
          <form className="chat-form" onSubmit={sendMessage}>
            <label htmlFor="message">Mensagem para a sala</label>
            <div><input id="message" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Escreva uma mensagem…" maxLength={180} /><button aria-label="Enviar mensagem">↗</button></div>
            <small>Enter para enviar <span>☺</span></small>
          </form>
        </aside>
      </section>

      {voteOpen && <div className="vote-backdrop" role="presentation"><section className="vote-card" role="dialog" aria-modal="true" aria-labelledby="vote-title">
        <button className="close-vote" onClick={() => setVoteOpen(false)} aria-label="Fechar votação">×</button><div className="vote-icon">Ⅱ</div><span className="eyebrow">VOTAÇÃO EM ANDAMENTO</span><h2 id="vote-title">Pausar o vídeo?</h2><p>Nina pediu uma pausa. A maioria decide e a sessão continua sincronizada.</p>
        <div className="vote-progress"><span style={{ width: `${(votes.yes / 4) * 100}%` }} /></div><div className="vote-count"><strong>{votes.yes} de 4 querem pausar</strong><span>3 votos para aprovar</span></div>
        <div className="vote-actions"><button className={voteChoice === "yes" ? "selected yes" : "yes"} onClick={() => castVote("yes")}>✓ Pausar <small>{votes.yes}</small></button><button className={voteChoice === "no" ? "selected no" : "no"} onClick={() => castVote("no")}>✕ Continuar <small>{votes.no}</small></button></div><small className="vote-timer">A votação termina em 18s</small>
      </section></div>}
      {notice && <div className="toast" role="status"><span>✓</span>{notice}</div>}
    </main>
  );
}

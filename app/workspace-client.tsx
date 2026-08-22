"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "./api-client";
import RoomClient from "./room-client";

export type User = { id: string; displayName: string; email: string; role: "admin" | "member"; status: string; createdAt: string };
type Channel = { id: string; serverId: string; name: string; kind: "text" | "voice"; createdBy: string; createdAt: string };
type Server = { id: string; name: string; ownerId: string; createdAt: string; channels: Channel[] };

export default function WorkspaceClient({ user, onLogout, adminPanel }: { user: User; onLogout: () => void; adminPanel?: React.ReactNode }) {
  const [servers, setServers] = useState<Server[]>([]);
  const [serverId, setServerId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [dialog, setDialog] = useState<"server" | "text" | "voice" | null>(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      const result = await api<{ servers: Server[] }>("/api/servers");
      setServers(result.servers);
      const hashChannel = new URLSearchParams(window.location.hash.slice(1)).get("channel");
      const target = result.servers.flatMap((server) => server.channels).find((channel) => channel.id === hashChannel);
      const nextServer = target?.serverId ?? serverId ?? result.servers[0]?.id ?? "";
      setServerId(nextServer);
      const available = result.servers.find((server) => server.id === nextServer)?.channels ?? [];
      setChannelId(target?.id ?? (available.some((channel) => channel.id === channelId) ? channelId : available[0]?.id ?? ""));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Falha ao carregar servidores."); }
  }

  useEffect(() => { void load(); }, []);
  const server = servers.find((item) => item.id === serverId) ?? null;
  const channel = server?.channels.find((item) => item.id === channelId) ?? server?.channels[0] ?? null;
  const grouped = useMemo(() => ({ text: server?.channels.filter((item) => item.kind === "text") ?? [], voice: server?.channels.filter((item) => item.kind === "voice") ?? [] }), [server]);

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

  return (
    <main className="community-shell">
      <header className="community-account"><span>Círculo Party &nbsp;|&nbsp; conectado como <b>{user.displayName}</b></span><span>{user.email} &nbsp; <button onClick={onLogout}>Sair</button></span></header>
      {adminPanel}
      <div className="community-layout">
        <aside className="channel-list">
          <div className="channel-server-title"><span><small>Servidor conectado</small><b>{server?.name ?? "Nenhum servidor"}</b></span></div>
          <div className="server-switcher">
            <label htmlFor="server-select">Trocar servidor:</label>
            <select id="server-select" value={serverId} onChange={(event) => { const selected = servers.find((item) => item.id === event.target.value); setServerId(event.target.value); setChannelId(selected?.channels[0]?.id ?? ""); }} disabled={servers.length === 0}>
              {servers.length === 0 ? <option value="">nenhum cadastrado</option> : servers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <button onClick={() => setDialog("server")}>Criar novo servidor…</button>
          </div>
          {servers.length === 0 ? <div className="no-server"><p>Você ainda não tem um servidor.</p><button onClick={() => setDialog("server")}>Criar o primeiro</button></div> : <>
            <section><div className="channel-heading"><h2>Salas de texto</h2><button onClick={() => setDialog("text")}>+ nova</button></div>{grouped.text.map((item) => <button key={item.id} className={item.id === channel?.id ? "active" : ""} onClick={() => setChannelId(item.id)}><span>#</span>{item.name}</button>)}</section>
            <section><div className="channel-heading"><h2>Salas de voz</h2><button onClick={() => setDialog("voice")}>+ nova</button></div>{grouped.voice.map((item) => <button key={item.id} className={item.id === channel?.id ? "active" : ""} onClick={() => setChannelId(item.id)}><span>◖</span>{item.name}</button>)}</section>
          </>}
          <footer><i className="online-dot"/><span><b>{user.displayName}</b><small>disponível</small></span></footer>
        </aside>
        <section className="community-content">
          {channel && server ? <RoomClient key={channel.id} user={user} serverName={server.name} channel={channel} /> : <div className="empty-community"><h1>Crie um servidor</h1><p>Depois você poderá adicionar salas de texto e de voz.</p></div>}
        </section>
      </div>
      {dialog && <div className="retro-modal"><section><div className="window-title"><span>{dialog === "server" ? "Criar servidor" : `Criar sala de ${dialog === "text" ? "texto" : "voz"}`}</span><button onClick={() => setDialog(null)}>Fechar</button></div><form className="classic-dialog" onSubmit={dialog === "server" ? createServer : createChannel}>
        <label>{dialog === "server" ? "Nome do servidor" : "Nome da sala"}<input name="name" minLength={2} maxLength={60} autoFocus required /></label>
        {error && <p className="form-error">{error}</p>}<button className="account-primary">Criar</button>
      </form></section></div>}
    </main>
  );
}

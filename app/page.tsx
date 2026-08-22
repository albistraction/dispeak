"use client";

import { FormEvent, useEffect, useState } from "react";
import RoomClient from "./room-client";

type User = {
  id: string;
  displayName: string;
  email: string;
  role: "admin" | "member";
  status: string;
  createdAt: string;
};

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080").replace(/\/$/, "");

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message ?? (response.status === 401 ? "E-mail ou senha incorretos." : "Não foi possível concluir a operação."));
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

function AdminPanel() {
  const [users, setUsers] = useState<User[]>([]);
  const [message, setMessage] = useState("");

  async function load() {
    try {
      const result = await api<{ users: User[] }>("/api/admin/pending");
      setUsers(result.users);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao carregar pedidos."); }
  }

  useEffect(() => { void load(); }, []);

  async function approve(userId: string) {
    try {
      await api("/api/admin/approve", { method: "POST", body: JSON.stringify({ userId }) });
      setUsers((current) => current.filter((user) => user.id !== userId));
      setMessage("Conta aprovada.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao aprovar."); }
  }

  return (
    <details className="admin-panel">
      <summary>Administração — {users.length} pedido(s) pendente(s)</summary>
      {message && <p>{message}</p>}
      {users.length === 0 ? <p>Nenhum cadastro aguardando aprovação.</p> : users.map((user) => (
        <div className="approval-row" key={user.id}>
          <span><b>{user.displayName}</b><small>{user.email}</small></span>
          <button onClick={() => approve(user.id)}>Aprovar conta</button>
        </div>
      ))}
    </details>
  );
}

export default function Page() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ user: User }>("/api/auth/me")
      .then((result) => setUser(result.user))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (registering) {
        const result = await api<{ status: string; user?: User }>("/api/auth/register", { method: "POST", body: JSON.stringify(values) });
        if (result.user) setUser(result.user);
        else setPending(true);
      } else {
        const result = await api<{ user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify(values) });
        setUser(result.user);
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Falha de conexão com o servidor."); }
    finally { setBusy(false); }
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
  }

  if (loading) return <main className="account-page"><section className="account-card"><header>Círculo <em>Party</em></header><div className="account-body"><p>Consultando o servidor…</p></div></section></main>;

  if (!user) return (
    <main className="account-page">
      <section className="account-card">
        <header>Círculo <em>Party</em></header>
        <div className="account-body">
          {pending ? <><h1>Pedido enviado</h1><p>O administrador recebeu seu cadastro. Depois que ele aprovar, volte aqui e entre com seu e-mail e senha.</p><button className="account-primary" onClick={() => { setPending(false); setRegistering(false); }}>Voltar ao login</button></> : <>
            <h1>{registering ? "Pedir uma conta" : "Entrada de membros"}</h1>
            <p>{registering ? "A primeira conta criada vira administradora. As próximas só entram após aprovação." : "Área reservada para o dono da sala e seus amigos aprovados."}</p>
            <form className="account-form" onSubmit={submit}>
              {registering && <label>Nome<input name="displayName" minLength={2} maxLength={80} autoComplete="name" required /></label>}
              <label>E-mail<input name="email" type="email" autoComplete="email" required /></label>
              <label>Senha<input name="password" type="password" minLength={12} maxLength={128} autoComplete={registering ? "new-password" : "current-password"} required /></label>
              {error && <p className="form-error">{error}</p>}
              <button className="account-primary" disabled={busy}>{busy ? "Aguarde…" : registering ? "Enviar pedido" : "Entrar"}</button>
            </form>
            <button className="account-switch" onClick={() => { setRegistering(!registering); setError(""); }}>{registering ? "Já tenho uma conta" : "Solicitar cadastro"}</button>
          </>}
        </div>
      </section>
    </main>
  );

  return <><div className="account-bar"><span>Conectado como <b>{user.displayName}</b> ({user.email})</span><button onClick={logout}>Sair</button></div>{user.role === "admin" && <AdminPanel />}<RoomClient /></>;
}

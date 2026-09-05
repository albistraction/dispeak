"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, ApiError, onSessionExpired } from "./api-client";
import WorkspaceClient, { User } from "./workspace-client";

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
          <span><b>{user.displayName}</b><small>@{user.username} · {user.email}</small></span>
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
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const saved = localStorage.getItem("concord-theme");
    setTheme(saved === "dark" || saved === "light" ? saved : (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  }, []);

  useEffect(() => {
    api<{ user: User }>("/api/auth/me")
      .then((result) => setUser(result.user))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    /* uma ação fora do login voltou 401: reconfirma a sessão em vez de deixar o erro só no modal aberto */
    onSessionExpired(() => {
      api<{ user: User }>("/api/auth/me")
        .then((result) => setUser(result.user))
        .catch(() => { setUser(null); setError("Sua sessão expirou. Entre novamente."); });
    });
    return () => onSessionExpired(null);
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
    } catch (caught) { setError(caught instanceof ApiError && caught.status === 401 ? "E-mail ou senha incorretos." : caught instanceof Error ? caught.message : "Falha de conexão com o servidor."); }
    finally { setBusy(false); }
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
  }

  if (loading) return <main className="account-page" data-theme={theme}><section className="account-card"><header><img src="/concord-mark.png" alt="" /><span>Concord</span></header><div className="account-body"><p>Consultando o servidor…</p></div></section></main>;

  if (!user) return (
    <main className="account-page" data-theme={theme}>
      <section className="account-card">
        <header><img src="/concord-mark.png" alt="" /><span>Concord</span></header>
        <div className="account-body">
          {pending ? <><h1>Pedido enviado</h1><p>O administrador recebeu seu cadastro. Depois que ele aprovar, volte aqui e entre com seu e-mail e senha.</p><button className="account-primary" onClick={() => { setPending(false); setRegistering(false); }}>Voltar ao login</button></> : <>
            <h1>{registering ? "Pedir uma conta" : "Entrada de membros"}</h1>
            <p>{registering ? "A primeira conta criada vira administradora. As próximas só entram após aprovação." : "Área reservada para o dono da sala e seus amigos aprovados."}</p>
            <form className="account-form app-form" onSubmit={submit}>
              {registering && <><label>Nome de exibição<input name="displayName" minLength={2} maxLength={80} autoComplete="name" required /></label><label>Nome de usuário <small>Seu @nome permanente</small><span className="username-field"><b>@</b><input name="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" autoComplete="username" required /></span></label></>}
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

  return <WorkspaceClient user={user} onLogout={logout} adminPanel={user.role === "admin" ? <AdminPanel /> : undefined} />;
}

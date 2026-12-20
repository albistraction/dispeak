"use client";

import { useEffect, useState } from "react";
import { api } from "../../api-client";
import { Button } from "../../ui";
import type { User } from "../../workspace-client";

export function AdminPanel() {
  const [users, setUsers] = useState<User[]>([]);
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    api<{ users: User[] }>("/api/admin/pending")
      .then((result) => { if (active) setUsers(result.users); })
      .catch((error) => { if (active) setMessage(error instanceof Error ? error.message : "Falha ao carregar pedidos."); });
    return () => { active = false; };
  }, []);

  async function approve(userId: string) {
    try {
      await api("/api/admin/approve", { method: "POST", body: JSON.stringify({ userId }) });
      setUsers((current) => current.filter((user) => user.id !== userId));
      setMessage("Conta aprovada. A pessoa já pode entrar.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao aprovar."); }
  }

  // sem cadastro esperando a faixa não ocupa espaço; aberta, fica até a pessoa fechar (a mensagem de "Conta aprovada" aparece nela)
  if (users.length === 0 && !open) return null;

  return (
    <div className="border-b border-stone-200 bg-stone-100 px-4 py-1.5 text-xs dark:border-stone-800 dark:bg-stone-900">
      <button type="button" className="flex min-h-8 w-full items-center gap-2 font-medium text-stone-700 dark:text-stone-300" onClick={() => setOpen((current) => !current)} aria-expanded={open}>
        <i className={`h-1.5 w-1.5 rounded-full ${users.length ? "bg-warn-500" : "bg-brand-500"}`} aria-hidden="true" />
        <span>Administração</span>
        <span className="tabular-nums text-stone-500 dark:text-stone-400">{users.length === 0 ? "nenhum cadastro esperando aprovação" : users.length === 1 ? "1 cadastro esperando aprovação" : `${users.length} cadastros esperando aprovação`}</span>
        <span className="ml-auto text-xs text-brand-700 dark:text-brand-300">{open ? "Ocultar cadastros" : "Ver cadastros"}</span>
      </button>
      {open && <div className="mt-2 grid gap-2">
        {message && <p className="text-stone-600 dark:text-stone-300">{message}</p>}
        {users.length === 0 ? <p className="text-stone-500 dark:text-stone-400">Nenhum cadastro aguardando aprovação.</p> : users.map((user) => (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-white/70 px-3 py-2 dark:bg-white/5" key={user.id}>
            <span><b className="text-stone-800 dark:text-stone-100">{user.displayName}</b><small className="ml-2 text-stone-500 dark:text-stone-400">@{user.username} · {user.email}</small></span>
            <Button size="sm" variant="primary" onClick={() => approve(user.id)}>Aprovar conta</Button>
          </div>
        ))}
      </div>}
    </div>
  );
}

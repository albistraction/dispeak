"use client";

import { FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import { api, ApiError, onSessionExpired, prefetch } from "./api-client";
import { AdminPanel } from "./features/account/admin-panel";
import { Button, FormError, TextInput } from "./ui";
import WorkspaceClient, { User } from "./workspace-client";
import { readTheme, subscribeTheme, type Theme } from "./workspace-client/local-preferences";

type AccountMode = "login" | "register" | "forgot" | "reset";
type AccountCompletion = "registration" | "recovery" | "reset" | "";

/* Esta página é renderizada no servidor: tema e link de redefinição só existem no navegador, então entram por
   useSyncExternalStore (o servidor e a hidratação veem o padrão; logo depois vale o valor real), não por setState
   num efeito de montagem. */
const serverTheme = (): Theme => "light";
const subscribeHash = (onChange: () => void) => { window.addEventListener("hashchange", onChange); return () => window.removeEventListener("hashchange", onChange); };
const readResetToken = () => new URLSearchParams(window.location.hash.slice(1)).get("reset-password")?.trim() ?? "";
const serverResetToken = () => "";

export default function Page() {
  const [user, setUser] = useState<User | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [chosenMode, setChosenMode] = useState<AccountMode | null>(null);
  const [completion, setCompletion] = useState<AccountCompletion>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  // O link #reset-password=… abre direto em "Criar nova senha", sem checar sessão; escolher outro modo (ou concluir) fixa o modo.
  const resetToken = useSyncExternalStore(subscribeHash, readResetToken, serverResetToken);
  const accountMode: AccountMode = chosenMode ?? (resetToken ? "reset" : "login");
  const loading = !sessionChecked && !resetToken && chosenMode === null;

  useEffect(() => {
    /* app montou de verdade — o splash estático de app/layout.tsx (visível no primeiro
       paint, antes do JS carregar) não é mais necessário, o próprio app já mostra a
       mesma animação de carregamento enquanto `loading` for true. */
    document.getElementById("boot-splash")?.remove();
  }, []);

  useEffect(() => {
    /* espelha no <html> para que conteúdo portalizado (createPortal para document.body)
       também fique dentro do escopo [data-theme] usado pelas variantes dark: do Tailwind */
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (readResetToken()) return;
    /* dispara em paralelo com a checagem de sessão — se o login for confirmado,
       workspace-client.tsx reaproveita essas mesmas requisições (ver prefetch() em
       api-client.ts) em vez de só começar a buscar depois que a sessão responder */
    prefetch("/api/servers").catch(() => undefined);
    prefetch("/api/friends").catch(() => undefined);
    prefetch("/api/direct").catch(() => undefined);
    api<{ user: User }>("/api/auth/me")
      .then((result) => setUser(result.user))
      .catch(() => undefined)
      .finally(() => setSessionChecked(true));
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
      if (accountMode === "forgot") {
        await api("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email: values.email }) });
        setCompletion("recovery");
      } else if (accountMode === "reset") {
        if (values.password !== values.confirmPassword) throw new Error("As senhas não coincidem.");
        await api("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ token: resetToken, password: values.password }) });
        setChosenMode("reset"); // o hash sai logo abaixo: o modo continua "reset" para mostrar a conclusão
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
        setCompletion("reset");
      } else if (accountMode === "register") {
        const result = await api<{ status: string; user?: User }>("/api/auth/register", { method: "POST", body: JSON.stringify(values) });
        if (result.user) setUser(result.user);
        else setCompletion("registration");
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

  function showAccountMode(mode: AccountMode) {
    setChosenMode(mode);
    setCompletion("");
    setError("");
  }

  const heading = accountMode === "register" ? "Pedir uma conta" : accountMode === "forgot" ? "Recuperar senha" : accountMode === "reset" ? "Criar nova senha" : "Entrada de membros";
  const subheading = accountMode === "register" ? "A primeira conta criada vira administradora. As próximas só entram após aprovação." : accountMode === "forgot" ? "Informe o e-mail da sua conta. Enviaremos um link seguro para você." : accountMode === "reset" ? "Escolha uma senha nova com pelo menos 12 caracteres." : "Área reservada para o dono da sala e seus amigos aprovados.";

  if (loading) return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-stone-100 dark:bg-stone-950" data-theme={theme}>
      <img src="/concord-mark.png" alt="" className="h-14 w-14 animate-brand-breathe object-contain" />
      <p className="text-sm text-stone-500 dark:text-stone-400">Consultando o servidor…</p>
    </main>
  );

  if (!user) return (
    <main className="grid min-h-screen place-items-center bg-gradient-to-br from-brand-50 via-stone-100 to-brand-100 px-4 py-10 dark:from-stone-950 dark:via-stone-950 dark:to-brand-950" data-theme={theme}>
      <div className="grid w-full max-w-4xl gap-0 overflow-hidden rounded-3xl bg-white shadow-2xl md:grid-cols-2 dark:bg-stone-900">
        <section className="hidden flex-col justify-between bg-brand-700 p-10 text-brand-50 md:flex">
          <span className="flex items-center gap-2.5 text-lg font-semibold"><img src="/concord-mark.png" alt="" className="h-9 w-9 object-contain" />Concord</span>
          <div className="grid gap-3">
            <h1 className="text-3xl font-semibold leading-tight text-white">Uma sala privada para assistir junto.</h1>
            <p className="text-sm text-brand-100/90">Voz, chat e votação de pausa entre amigos — sem servidor de mídia, sem analytics, sem terceiros.</p>
          </div>
          <p className="text-xs text-brand-200/70">Convite apenas. Sem anúncios.</p>
        </section>
        <section className="flex flex-col justify-center gap-6 p-8 sm:p-10">
          <span className="flex items-center gap-2 text-sm font-semibold text-stone-800 md:hidden dark:text-stone-100"><img src="/concord-mark.png" alt="" className="h-7 w-7 object-contain" />Concord</span>
          {completion === "registration" ? <CompletionPanel title="Pedido enviado" body="O administrador recebeu seu cadastro. Depois que ele aprovar, volte aqui e entre com seu e-mail e senha." action={() => showAccountMode("login")} actionLabel="Voltar ao login" />
          : completion === "recovery" ? <CompletionPanel title="Confira seu e-mail" body="Se existir uma conta aprovada com esse endereço, você receberá um link válido por 30 minutos." action={() => showAccountMode("login")} actionLabel="Voltar ao login" />
          : completion === "reset" ? <CompletionPanel title="Senha redefinida" body="Sua nova senha já está ativa. Por segurança, as sessões anteriores foram encerradas." action={() => showAccountMode("login")} actionLabel="Entrar novamente" />
          : <>
            <div className="grid gap-1.5">
              <h1 className="text-2xl font-semibold text-stone-900 dark:text-stone-50">{heading}</h1>
              <p className="text-sm text-stone-500 dark:text-stone-400">{subheading}</p>
            </div>
            <form className="grid gap-3.5" onSubmit={submit}>
              {accountMode === "register" && <>
                <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Nome de exibição<TextInput name="displayName" minLength={2} maxLength={80} autoComplete="name" required /></label>
                <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Nome de usuário <span className="font-normal text-stone-400">Seu @nome permanente</span>
                  <span className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white pl-3 focus-within:border-brand-500 dark:border-stone-700 dark:bg-stone-950">
                    <b className="text-stone-400">@</b>
                    <TextInput name="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" autoComplete="username" required className="border-0 bg-transparent px-1 focus-visible:border-transparent" />
                  </span>
                </label>
              </>}
              {accountMode !== "reset" && <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">E-mail<TextInput name="email" type="email" autoComplete="email" required /></label>}
              {accountMode !== "forgot" && <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Senha<TextInput name="password" type="password" minLength={12} maxLength={128} autoComplete={accountMode === "login" ? "current-password" : "new-password"} required /></label>}
              {accountMode === "reset" && <label className="grid gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">Confirmar nova senha<TextInput name="confirmPassword" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>}
              <FormError>{error}</FormError>
              <Button type="submit" variant="primary" size="md" disabled={busy} className="mt-1 w-full">{busy ? "Aguarde…" : accountMode === "register" ? "Enviar pedido" : accountMode === "forgot" ? "Enviar link" : accountMode === "reset" ? "Salvar nova senha" : "Entrar"}</Button>
            </form>
            <div className="flex flex-wrap justify-between gap-2 text-xs">
              {accountMode === "login" ? <>
                <button type="button" className="font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => showAccountMode("forgot")}>Esqueci minha senha</button>
                <button type="button" className="font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => showAccountMode("register")}>Solicitar cadastro</button>
              </> : <button type="button" className="font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => showAccountMode("login")}>Voltar ao login</button>}
            </div>
          </>}
        </section>
      </div>
    </main>
  );

  return <WorkspaceClient user={user} onLogout={logout} adminPanel={user.role === "admin" ? <AdminPanel /> : undefined} />;
}

function CompletionPanel({ title, body, action, actionLabel }: { title: string; body: string; action(): void; actionLabel: string }) {
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <h1 className="text-2xl font-semibold text-stone-900 dark:text-stone-50">{title}</h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">{body}</p>
      </div>
      <Button variant="primary" onClick={action}>{actionLabel}</Button>
    </div>
  );
}

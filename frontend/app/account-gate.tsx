"use client";

import { FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import { api, ApiError, onSessionExpired, prefetch } from "./api-client";
import { AdminPanel } from "./features/account/admin-panel";
import { sessionHintCookie } from "./landing/landing-route";
import { BrandMark, Button, FormError, ShellSkeleton, TextInput } from "./ui";
import WorkspaceClient, { User } from "./workspace-client";
import { readLoginTheme, subscribeTheme, type Theme } from "./workspace-client/local-preferences";

type AccountMode = "login" | "register" | "forgot" | "reset";
type AccountCompletion = "registration" | "recovery" | "reset" | "";

/* Esta página é renderizada no servidor: tema e link de redefinição só existem no navegador, então entram por
   useSyncExternalStore (o servidor e a hidratação veem o padrão; logo depois vale o valor real), não por setState
   num efeito de montagem. */
const serverTheme = (): Theme => "dark"; // login abre escuro por padrão (readLoginTheme)
const subscribeHash = (onChange: () => void) => { window.addEventListener("hashchange", onChange); return () => window.removeEventListener("hashchange", onChange); };
const readResetToken = () => new URLSearchParams(window.location.hash.slice(1)).get("reset-password")?.trim() ?? "";
const serverResetToken = () => "";

export default function AccountGate() {
  const [user, setUser] = useState<User | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [chosenMode, setChosenMode] = useState<AccountMode | null>(null);
  const [completion, setCompletion] = useState<AccountCompletion>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const theme = useSyncExternalStore(subscribeTheme, () => readLoginTheme(), serverTheme);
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
    /* marcador legível para o servidor decidir em "/" (page.tsx): logado não vê a landing; sem sessão, volta a ver */
    if (sessionChecked || user) document.cookie = sessionHintCookie(user !== null);
  }, [user, sessionChecked]);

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

  const heading = accountMode === "register" ? "Pedir uma conta" : accountMode === "forgot" ? "Recuperar senha" : accountMode === "reset" ? "Criar nova senha" : "Entrar no Dispeak";
  const subheading = accountMode === "register" ? "A primeira conta criada vira administradora. As próximas só entram após aprovação." : accountMode === "forgot" ? "Informe o e-mail da sua conta. Enviaremos um link seguro para você." : accountMode === "reset" ? "Escolha uma senha nova com pelo menos 12 caracteres." : "Use o e-mail e a senha da sua conta.";

  if (loading) return <main data-theme={theme}><ShellSkeleton /></main>;

  const fieldLabel = "grid gap-1.5";
  const labelText = "text-sm font-semibold text-stone-700 dark:text-stone-200";
  const fieldControl = "h-11 !text-base";
  const required = <span className="ml-0.5 text-danger-500" aria-hidden="true">*</span>;
  /* Link de texto com área de toque de 44 (min-h-11) e sublinhado sempre visível: não depende só da cor. */
  const link = "inline-flex min-h-11 items-center rounded-md font-semibold text-stone-900 underline decoration-stone-300 underline-offset-4 hover:decoration-stone-900 dark:text-stone-50 dark:decoration-stone-600 dark:hover:decoration-stone-50";
  const busyLabel = accountMode === "register" ? "Enviando pedido…" : accountMode === "forgot" ? "Enviando link…" : accountMode === "reset" ? "Salvando…" : "Entrando…";

  if (!user) return (
    <main className="flex min-h-svh flex-col bg-stone-50 dark:bg-stone-900" data-theme={theme}>
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-5 sm:px-8"><span className="flex items-center gap-2.5"><BrandMark className="h-7 w-9" /><b className="text-xl font-extrabold tracking-[-0.02em] text-stone-900 dark:text-stone-50">Dispeak</b></span></header>
      {/* Cartão alinhado à esquerda do mesmo eixo do logo no celular; centralizado só como bloco no desktop. Sem
          desenho de fundo: a tarefa aqui é entrar. */}
      <div className="flex flex-1 items-start justify-center px-5 pb-16 pt-6 sm:items-center sm:px-8 sm:pt-0">
      <div className="w-full max-w-[420px] rounded-2xl border border-stone-200 bg-white p-6 shadow-[0_1px_2px_color-mix(in_oklab,var(--color-stone-900)_5%,transparent),0_24px_48px_-24px_color-mix(in_oklab,var(--color-stone-900)_20%,transparent)] motion-safe:animate-[dispeak-pop-in_220ms_var(--ease-out)] sm:p-8 dark:border-stone-700 dark:bg-stone-800 dark:shadow-none">
        <section className="flex min-w-0 flex-col gap-6">
          {completion === "registration" ? <CompletionPanel title="Pedido enviado" body="A administração recebeu seu pedido. Depois da aprovação, volte aqui e entre com seu e-mail e senha." action={() => showAccountMode("login")} actionLabel="Voltar ao login" />
          : completion === "recovery" ? <CompletionPanel title="Confira seu e-mail" body="Se existir uma conta aprovada com esse endereço, você receberá um link válido por 30 minutos." action={() => showAccountMode("login")} actionLabel="Voltar ao login" />
          : completion === "reset" ? <CompletionPanel title="Senha redefinida" body="Sua nova senha já está ativa. Por segurança, as sessões anteriores foram encerradas." action={() => showAccountMode("login")} actionLabel="Entrar novamente" />
          : <>
            <div className="grid gap-1.5">
              <h1 className="text-balance text-2xl/8 font-bold tracking-[-0.01em] text-stone-900 dark:text-stone-50">{heading}</h1>
              <p className="text-pretty text-base text-stone-600 dark:text-stone-300">{subheading}</p>
            </div>
            <form className="grid gap-4" onSubmit={submit}>
              {accountMode === "register" && <>
                <label className={fieldLabel}><span className={labelText}>Nome de exibição{required}</span><TextInput name="displayName" minLength={2} maxLength={80} autoComplete="name" required className={fieldControl} /></label>
                <label className={fieldLabel}><span className={labelText}>Nome de usuário{required} <span className="font-normal text-stone-500 dark:text-stone-400">Seu @nome permanente</span></span>
                  {/* o @ é só um prefixo visual dentro do mesmo campo padrão — sem caixa própria */}
                  <span className="relative block">
                    <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-base font-semibold text-stone-500 dark:text-stone-400" aria-hidden="true">@</span>
                    <TextInput name="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" autoComplete="username" required className={`${fieldControl} !pl-8`} />
                  </span>
                </label>
              </>}
              {accountMode !== "reset" && <label className={fieldLabel}><span className={labelText}>E-mail{required}</span><TextInput name="email" type="email" autoComplete="email" required className={fieldControl} /></label>}
              {accountMode !== "forgot" && <div className="grid gap-1.5">
                <label className={fieldLabel}><span className={labelText}>{accountMode === "reset" ? "Nova senha" : "Senha"}{required}</span><TextInput name="password" type="password" minLength={12} maxLength={128} autoComplete={accountMode === "login" ? "current-password" : "new-password"} required className={fieldControl} /></label>
                {accountMode === "login" && <button type="button" className={`w-fit text-sm ${link}`} onClick={() => showAccountMode("forgot")}>Esqueceu sua senha?</button>}
              </div>}
              {accountMode === "reset" && <label className={fieldLabel}><span className={labelText}>Confirmar nova senha{required}</span><TextInput name="confirmPassword" type="password" minLength={12} maxLength={128} autoComplete="new-password" required className={fieldControl} /></label>}
              <FormError>{error}</FormError>
              <div className="mt-1 grid gap-2.5">
                <Button type="submit" variant="primary" size="md" disabled={busy} className="h-11 w-full !text-base">{busy ? busyLabel : accountMode === "register" ? "Enviar pedido" : accountMode === "forgot" ? "Enviar link" : accountMode === "reset" ? "Salvar nova senha" : "Entrar"}</Button>
                <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-stone-600 dark:text-stone-300">
                  {accountMode === "login" ? <>Ainda não tem conta? <button type="button" className={link} onClick={() => showAccountMode("register")}>Pedir uma conta</button></>
                  : accountMode === "register" ? <>Já tem uma conta? <button type="button" className={link} onClick={() => showAccountMode("login")}>Entrar</button></>
                  : <button type="button" className={link} onClick={() => showAccountMode("login")}>Voltar ao login</button>}
                </p>
              </div>
            </form>
          </>}
        </section>
      </div>
      </div>
    </main>
  );

  return <WorkspaceClient user={user} onLogout={logout} adminPanel={user.role === "admin" ? <AdminPanel /> : undefined} />;
}

function CompletionPanel({ title, body, action, actionLabel }: { title: string; body: string; action(): void; actionLabel: string }) {
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <h1 className="text-2xl/8 font-bold text-stone-900 dark:text-stone-50">{title}</h1>
        <p className="text-pretty text-base text-stone-600 dark:text-stone-300">{body}</p>
      </div>
      <Button variant="primary" onClick={action}>{actionLabel}</Button>
    </div>
  );
}


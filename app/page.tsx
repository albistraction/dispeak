"use client";

import { FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import { api, ApiError, onSessionExpired, prefetch } from "./api-client";
import { AdminPanel } from "./features/account/admin-panel";
import { BrandMark, Button, FormError, TextInput } from "./ui";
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

export default function Page() {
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

  const heading = accountMode === "register" ? "Pedir uma conta" : accountMode === "forgot" ? "Recuperar senha" : accountMode === "reset" ? "Criar nova senha" : "Boas-vindas de volta!";
  const subheading = accountMode === "register" ? "A primeira conta criada vira administradora. As próximas só entram após aprovação." : accountMode === "forgot" ? "Informe o e-mail da sua conta. Enviaremos um link seguro para você." : accountMode === "reset" ? "Escolha uma senha nova com pelo menos 12 caracteres." : "Que bom ver você de novo por aqui!";

  if (loading) return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-stone-100 dark:bg-stone-950" data-theme={theme}>
      <BrandMark className="h-14 w-14 animate-brand-breathe" />
      <p className="text-sm text-stone-500 dark:text-stone-400">Consultando o servidor…</p>
    </main>
  );

  const fieldLabel = "grid gap-2";
  const labelText = "text-xs font-bold uppercase tracking-wide text-stone-600 dark:text-stone-300";
  const required = <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>;

  if (!user) return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-brand-700 px-4 py-10 sm:px-6 dark:bg-stone-950" data-theme={theme}>
      {/* fundo: trama de pontos discreta nos tokens da marca, no lugar da ilustração de tela cheia */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,rgb(255_255_255/0.10)_1px,transparent_1.5px)] bg-[length:22px_22px] dark:bg-[radial-gradient(circle,rgb(255_255_255/0.05)_1px,transparent_1.5px)]" aria-hidden="true" />
      <span className="absolute left-6 top-6 hidden items-center gap-2 text-lg font-bold text-white sm:flex"><BrandMark className="h-8 w-8" />Concord</span>
      <div className="relative flex w-full max-w-[784px] rounded-md bg-stone-50 p-6 shadow-2xl sm:p-8 dark:bg-stone-800">
        <section className="flex min-w-0 flex-1 flex-col gap-5">
          <span className="flex items-center justify-center gap-2 text-sm font-semibold text-stone-800 sm:hidden dark:text-stone-100"><BrandMark className="h-7 w-7" />Concord</span>
          {completion === "registration" ? <CompletionPanel title="Pedido enviado" body="O administrador recebeu seu cadastro. Depois que ele aprovar, volte aqui e entre com seu e-mail e senha." action={() => showAccountMode("login")} actionLabel="Voltar ao login" />
          : completion === "recovery" ? <CompletionPanel title="Confira seu e-mail" body="Se existir uma conta aprovada com esse endereço, você receberá um link válido por 30 minutos." action={() => showAccountMode("login")} actionLabel="Voltar ao login" />
          : completion === "reset" ? <CompletionPanel title="Senha redefinida" body="Sua nova senha já está ativa. Por segurança, as sessões anteriores foram encerradas." action={() => showAccountMode("login")} actionLabel="Entrar novamente" />
          : <>
            <div className="grid gap-2 text-center">
              <h1 className="text-2xl font-semibold text-stone-900 dark:text-stone-50">{heading}</h1>
              <p className="text-base text-stone-500 dark:text-stone-400">{subheading}</p>
            </div>
            <form className="grid gap-5" onSubmit={submit}>
              {accountMode === "register" && <>
                <label className={fieldLabel}><span className={labelText}>Nome de exibição{required}</span><TextInput name="displayName" minLength={2} maxLength={80} autoComplete="name" required className="h-10 !rounded-[3px] !text-base" /></label>
                <label className={fieldLabel}><span className={labelText}>Nome de usuário{required} <span className="font-normal normal-case tracking-normal text-stone-400">Seu @nome permanente</span></span>
                  <span className="flex h-10 items-center gap-1 rounded-[3px] border border-stone-300 bg-white pl-3 focus-within:border-brand-500 dark:border-stone-700 dark:bg-stone-950">
                    <b className="text-stone-400">@</b>
                    <TextInput name="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" autoComplete="username" required className="border-0 bg-transparent px-1 !text-base focus-visible:border-transparent" />
                  </span>
                </label>
              </>}
              {accountMode !== "reset" && <label className={fieldLabel}><span className={labelText}>E-mail{required}</span><TextInput name="email" type="email" autoComplete="email" required className="h-10 !rounded-[3px] !text-base" /></label>}
              {accountMode !== "forgot" && <div className="grid gap-1">
                <label className={fieldLabel}><span className={labelText}>{accountMode === "reset" ? "Nova senha" : "Senha"}{required}</span><TextInput name="password" type="password" minLength={12} maxLength={128} autoComplete={accountMode === "login" ? "current-password" : "new-password"} required className="h-10 !rounded-[3px] !text-base" /></label>
                {accountMode === "login" && <button type="button" className="w-fit text-sm font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => showAccountMode("forgot")}>Esqueceu sua senha?</button>}
              </div>}
              {accountMode === "reset" && <label className={fieldLabel}><span className={labelText}>Confirmar nova senha{required}</span><TextInput name="confirmPassword" type="password" minLength={12} maxLength={128} autoComplete="new-password" required className="h-10 !rounded-[3px] !text-base" /></label>}
              <FormError>{error}</FormError>
              <div className="grid gap-2">
                <Button type="submit" variant="primary" size="md" disabled={busy} className="h-11 w-full !rounded-[3px] !text-base">{busy ? "Aguarde…" : accountMode === "register" ? "Enviar pedido" : accountMode === "forgot" ? "Enviar link" : accountMode === "reset" ? "Salvar nova senha" : "Entrar"}</Button>
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  {accountMode === "login" ? <>Precisa de uma conta? <button type="button" className="font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => showAccountMode("register")}>Solicitar cadastro</button></>
                  : <button type="button" className="font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => showAccountMode("login")}>{accountMode === "register" ? "Já tem uma conta?" : "Voltar ao login"}</button>}
                </p>
              </div>
            </form>
          </>}
        </section>
        <aside className="ml-8 hidden w-60 shrink-0 flex-col items-center justify-center gap-6 border-l border-stone-200 pl-8 text-center md:flex dark:border-stone-700">
          <span className="grid h-44 w-44 place-items-center rounded-lg bg-brand-50 dark:bg-stone-900"><BrandMark className="h-24 w-24" /></span>
          <div className="grid gap-2">
            <h2 className="text-2xl font-semibold text-stone-900 dark:text-stone-50">Uma sala para assistir junto</h2>
            <p className="text-base text-stone-500 dark:text-stone-400">Voz, chat e votação de pausa entre amigos. Só entra quem foi <b className="font-semibold text-stone-700 dark:text-stone-200">convidado</b>.</p>
          </div>
        </aside>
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

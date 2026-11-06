"use client";

import { FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import { RiComputerFill, RiHeadphoneFill, RiMicFill } from "@remixicon/react";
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

  const fieldLabel = "grid gap-1.5";
  const labelText = "text-sm font-semibold text-stone-700 dark:text-stone-200";
  const fieldControl = "h-11 !rounded-md !text-base";
  const required = <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>;
  const link = "font-semibold text-brand-600 hover:underline dark:text-brand-300";

  if (!user) return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-brand-50 px-4 py-24 sm:px-6 dark:bg-brand-950" data-theme={theme}>
      <ConvergingLegs />
      <span className="absolute left-5 top-5 flex items-center gap-2.5 sm:left-8 sm:top-7"><BrandMark className="h-10 w-[52px]" /><b className="text-3xl font-bold tracking-tight text-brand-900 dark:text-brand-50">Concord</b></span>
      <div className="relative flex w-full max-w-[784px] rounded-lg bg-white p-6 shadow-[0_24px_60px_-20px_rgb(22_28_23/0.45)] sm:p-8 dark:bg-stone-900 dark:shadow-[0_24px_60px_-20px_rgb(0_0_0/0.8)]">
        <section className="flex min-w-0 flex-1 flex-col gap-6">
          {completion === "registration" ? <CompletionPanel title="Pedido enviado" body="O administrador recebeu seu cadastro. Depois que ele aprovar, volte aqui e entre com seu e-mail e senha." action={() => showAccountMode("login")} actionLabel="Voltar ao login" />
          : completion === "recovery" ? <CompletionPanel title="Confira seu e-mail" body="Se existir uma conta aprovada com esse endereço, você receberá um link válido por 30 minutos." action={() => showAccountMode("login")} actionLabel="Voltar ao login" />
          : completion === "reset" ? <CompletionPanel title="Senha redefinida" body="Sua nova senha já está ativa. Por segurança, as sessões anteriores foram encerradas." action={() => showAccountMode("login")} actionLabel="Entrar novamente" />
          : <>
            <div className="grid gap-1.5 text-center">
              <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-50">{heading}</h1>
              <p className="text-base text-stone-500 dark:text-stone-400">{subheading}</p>
            </div>
            <form className="grid gap-4" onSubmit={submit}>
              {accountMode === "register" && <>
                <label className={fieldLabel}><span className={labelText}>Nome de exibição{required}</span><TextInput name="displayName" minLength={2} maxLength={80} autoComplete="name" required className={fieldControl} /></label>
                <label className={fieldLabel}><span className={labelText}>Nome de usuário{required} <span className="font-normal text-stone-400">Seu @nome permanente</span></span>
                  {/* o @ é só um prefixo visual dentro do mesmo campo padrão — sem caixa própria */}
                  <span className="relative block">
                    <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-base font-semibold text-stone-400" aria-hidden="true">@</span>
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
                <Button type="submit" variant="primary" size="md" disabled={busy} className="h-11 w-full !rounded-md !text-base">{busy ? "Aguarde…" : accountMode === "register" ? "Enviar pedido" : accountMode === "forgot" ? "Enviar link" : accountMode === "reset" ? "Salvar nova senha" : "Entrar"}</Button>
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  {accountMode === "login" ? <>Precisa de uma conta? <button type="button" className={link} onClick={() => showAccountMode("register")}>Solicitar cadastro</button></>
                  : accountMode === "register" ? <>Já tem uma conta? <button type="button" className={link} onClick={() => showAccountMode("login")}>Entrar</button></>
                  : <button type="button" className={link} onClick={() => showAccountMode("login")}>Voltar ao login</button>}
                </p>
              </div>
            </form>
          </>}
        </section>
        <aside className="ml-8 hidden w-[240px] shrink-0 flex-col justify-center gap-4 border-l border-stone-200 pl-8 md:flex dark:border-stone-800">
          <CallPreview />
          <div className="grid gap-1 text-center">
            <h2 className="text-lg font-bold tracking-tight text-stone-900 dark:text-stone-50">Chamadas, canais e conversas</h2>
            <p className="text-sm text-stone-500 dark:text-stone-400">Entre para voltar aos seus servidores e amigos.</p>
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

/* Fundo do login: as três pernas da marca ampliadas, convergindo da esquerda para trás do cartão.
   Mesma geometria do logo (coordenadas do PNG da marca), tons da marca em baixo contraste. */
function ConvergingLegs() {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="60 180 1320 720" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
      <polygon className="fill-brand-200/70 dark:fill-brand-900/70" points="90,810 637,382 703,382 873,212 1358,212 1207,353 896,354 702,497" />
      <polygon className="fill-brand-300/50 dark:fill-brand-900" points="90,810 746,582 937,454 1351,454 1191,593 921,593 735,709" />
      <polygon className="fill-brand-400/40 dark:fill-black/40" points="90,810 764,782 951,689 1314,689 1170,814 934,815 732,881" />
    </svg>
  );
}

/* Painel lateral (onde o Discord põe o QR code): miniatura de uma chamada do Concord — tela compartilhada,
   quem está na voz (um falando) e os controles. Puramente ilustrativo. */
function CallPreview() {
  const people: [string, string, boolean][] = [["LM", "bg-brand-500", true], ["AN", "bg-brand-700", false], ["RF", "bg-stone-500", false]];
  const controls = [RiMicFill, RiHeadphoneFill, RiComputerFill];
  return (
    <figure className="grid gap-3 rounded-lg bg-stone-100 p-3 dark:bg-stone-950" aria-hidden="true">
      <div className="grid aspect-video place-items-center rounded-md bg-stone-200 dark:bg-stone-800"><BrandMark className="h-12 w-16" /></div>
      <div className="flex justify-center gap-2">{people.map(([initials, color, speaking]) => <span key={initials} className={`grid h-9 w-9 place-items-center rounded-full text-[11px] font-bold text-white ring-2 ring-offset-2 ring-offset-stone-100 dark:ring-offset-stone-950 ${speaking ? "ring-brand-400" : "ring-transparent"} ${color}`}>{initials}</span>)}</div>
      <div className="flex justify-center gap-1.5">{controls.map((Icon, index) => <span key={index} className="grid h-8 w-8 place-items-center rounded-full bg-white text-stone-600 dark:bg-stone-800 dark:text-stone-300"><Icon className="h-4 w-4" /></span>)}</div>
    </figure>
  );
}

import { BrandMark } from "../ui/brand-mark";
import { ENTER_PARAM, LANDING_GATE_SCRIPT } from "./landing-route";
import { LandingDownload } from "./landing-download";
import { LandingMount } from "./landing-mount";
import { PauseDemo } from "./pause-demo";

/* Landing pública de "/" (visitante sem sessão, fora do app desktop). Server component; LandingDownload (manifesto do
   app) e PauseDemo (a votação de pausa, dados fictícios) têm estado.
   Desenho (2026-12-18): diz o que o Dispeak faz em palavras simples, alinhado à esquerda, um botão principal. O único
   momento com cor e movimento é o produto funcionando na demonstração. Fundo neutro (sem a sálvia de fundo, ver
   feedback de 2026-11-18), sem grade de recursos com ícones, sem faixa de números nem depoimentos. */
const enterHref = `/?${ENTER_PARAM}=1`;
const frame = "mx-auto w-full max-w-6xl px-5 sm:px-8";
const muted = "text-stone-600 dark:text-stone-300";
const textLink = "inline-flex min-h-11 items-center rounded-lg font-semibold text-stone-900 underline decoration-stone-300 underline-offset-4 transition-[text-decoration-color] duration-160 hover:decoration-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-stone-50 dark:decoration-stone-600 dark:hover:decoration-stone-50";

export function Landing() {
  return (
    <div suppressHydrationWarning className="min-h-svh overflow-x-clip bg-stone-50 text-stone-900 dark:bg-stone-900 dark:text-stone-50">
      {/* o splash do layout cobriria a landing até o JS carregar; aqui o HTML já é o conteúdo */}
      <style>{"#boot-splash{display:none}"}</style>
      <script dangerouslySetInnerHTML={{ __html: LANDING_GATE_SCRIPT }} />
      <LandingMount />

      <header className={`${frame} flex h-16 items-center justify-between`}>
        <span className="flex items-center gap-2.5"><BrandMark className="h-7 w-9" /><b className="text-xl font-extrabold tracking-[-0.02em]">Dispeak</b></span>
        <a href={enterHref} className={`${textLink} px-1 text-base no-underline`}>Entrar</a>
      </header>

      <main>
        <section className={`${frame} grid items-center gap-12 pb-20 pt-10 sm:pt-16 lg:grid-cols-[minmax(0,11fr)_minmax(0,13fr)] lg:gap-14 lg:pb-28 lg:pt-20`}>
          <div>
            <h1 className="max-w-[17ch] text-balance text-[2.5rem]/[1.05] font-extrabold tracking-[-0.03em] sm:text-[3.5rem]/[1.03]">Assista junto com seus amigos, conversando por voz.</h1>
            <p className={`mt-6 max-w-[46ch] text-pretty text-lg/relaxed ${muted}`}>Uma sala privada para grupos pequenos, com voz, chat, tela compartilhada e o vídeo no mesmo ponto para todos. Ninguém pausa o filme sozinho: a sala vota.</p>
            <div className="mt-8"><LandingDownload align="start" /></div>
          </div>
          <PauseDemo />
        </section>

        <section aria-labelledby="servidor" className="border-t border-stone-200 dark:border-stone-700">
          <div className={`${frame} grid gap-6 py-16 sm:py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}>
            <h2 id="servidor" className="max-w-[18ch] text-balance text-3xl/tight font-bold tracking-[-0.02em]">O que passa pelo servidor, e o que não passa</h2>
            <div className={`grid max-w-[60ch] gap-4 text-pretty text-lg/relaxed ${muted}`}>
              <p>Contas, salas e mensagens do chat ficam no servidor do Dispeak. Gente nova só entra depois que a administração aprova.</p>
              <p>A voz vai direto entre vocês. Tela e câmera passam por um repetidor da Cloudflare, cifradas no seu navegador: ele repassa sem conseguir ver.</p>
              <p>Não tem anúncio nem analytics. O único envio automático é um relatório técnico quando a chamada ou uma transmissão dá problema, só com números da conexão, e dá para desligar nas configurações.</p>
            </div>
          </div>
        </section>

        <section aria-labelledby="onde" className="border-t border-stone-200 dark:border-stone-700">
          <div className={`${frame} grid gap-6 py-16 sm:py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}>
            <h2 id="onde" className="max-w-[18ch] text-balance text-3xl/tight font-bold tracking-[-0.02em]">No Windows, no Linux ou no navegador</h2>
            <div className="max-w-[60ch]">
              <dl className="grid gap-5 text-lg/relaxed">
                <div><dt className="font-semibold">Windows 10 e 11</dt><dd className={muted}>Mostra só a janela do jogo, com o som dele, e se atualiza sozinho.</dd></div>
                <div><dt className="font-semibold">Linux</dt><dd className={muted}>Ubuntu, Nobara e outras. Precisa do Chrome ou do Chromium instalado.</dd></div>
                <div><dt className="font-semibold">Navegador</dt><dd className={muted}>Sem instalar nada: voz, chat e tela funcionam direto.</dd></div>
              </dl>
              <div className="mt-8"><LandingDownload align="start" /></div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 dark:border-stone-700">
        <div className={`${frame} flex flex-wrap items-center justify-between gap-4 py-8 text-sm text-stone-500 dark:text-stone-400`}>
          <span className="flex items-center gap-2"><BrandMark className="h-5 w-7" /><b className="font-bold text-stone-800 dark:text-stone-100">Dispeak</b></span>
          <a href={enterHref} className={`${textLink} text-sm`}>Entrar na sua conta</a>
        </div>
      </footer>
    </div>
  );
}

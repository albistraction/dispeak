import type { RemixiconComponentType } from "@remixicon/react";
import { RiCastFill, RiComputerFill, RiEyeOffFill, RiGroupFill, RiLinksFill, RiMoonFill, RiMovieFill, RiServerFill, RiShieldUserFill, RiSoundModuleFill, RiUserAddFill, RiVideoOnFill, RiVoiceprintFill } from "@remixicon/react";
import { BrandMark } from "../ui/brand-mark";
import { ENTER_PARAM, LANDING_GATE_SCRIPT } from "./landing-route";
import { LandingDownload } from "./landing-download";
import { LandingMount } from "./landing-mount";
import { RoomScene } from "./room-scene";
import { Showcase } from "./showcase";

/* Landing pública de "/" (visitante sem sessão, fora do app desktop). Server component; as partes com estado são
   LandingDownload (manifesto do app) e Showcase (abas). Cores do produto: neutros stone, verde só em destaque. */
const enterHref = `/?${ENTER_PARAM}=1`;
const frame = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8";
const muted = "text-stone-600 dark:text-stone-300";

const highlights: { icon: RemixiconComponentType; title: string; text: string }[] = [
  { icon: RiShieldUserFill, title: "Tela cifrada", text: "de ponta a ponta" },
  { icon: RiVoiceprintFill, title: "Voz direta", text: "sem servidor no meio" },
  { icon: RiEyeOffFill, title: "Zero analytics", text: "nem anúncio" },
];

const audiences: { icon: RemixiconComponentType; title: string; text: string }[] = [
  { icon: RiMovieFill, title: "Para assistir junto", text: "Vídeo no mesmo ponto para todo mundo e pausa só quando a sala vota." },
  { icon: RiCastFill, title: "Para mostrar o jogo", text: "O app de Windows transmite a janela do jogo com o som dela, pela placa de vídeo." },
  { icon: RiGroupFill, title: "Para a turma conversar", text: "Canais de texto e de voz num servidor só de vocês, com tudo guardado." },
  { icon: RiServerFill, title: "Para quem administra", text: "A primeira conta cuida do Dispeak. As próximas entram depois de aprovadas." },
];

const features: { icon: RemixiconComponentType; title: string; text: string }[] = [
  { icon: RiSoundModuleFill, title: "Soundboard", text: "Clipes curtos que tocam para a sala inteira, no canal de voz." },
  { icon: RiVideoOnFill, title: "Webcam", text: "Liga a câmera ao lado da tela compartilhada, com a mesma cifra." },
  { icon: RiLinksFill, title: "Convite por link", text: "Mande um link e a pessoa cai direto no servidor certo." },
  { icon: RiUserAddFill, title: "Lista de amigos", text: "Veja quem está online e chame para a sala." },
  { icon: RiComputerFill, title: "Windows e Linux", text: "Apps para os dois sistemas; no Windows ele se atualiza sozinho." },
  { icon: RiMoonFill, title: "Claro ou escuro", text: "O tema segue o seu sistema, ou o que você escolher." },
];

export function Landing() {
  return (
    <div suppressHydrationWarning className="min-h-screen overflow-x-clip bg-white text-stone-900 dark:bg-stone-900 dark:text-stone-50">
      {/* o splash do layout cobriria a landing até o JS carregar; aqui o HTML já é o conteúdo */}
      <style>{"#boot-splash{display:none}"}</style>
      <script dangerouslySetInnerHTML={{ __html: LANDING_GATE_SCRIPT }} />
      <LandingMount />

      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/85 backdrop-blur dark:border-stone-700/60 dark:bg-stone-900/85">
        <div className={`${frame} flex h-16 items-center gap-8`}>
          <a href="#topo" className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-brand-500"><BrandMark className="h-7 w-9" /><b className="font-display text-xl font-bold tracking-tight">Dispeak</b></a>
          <nav aria-label="Seções" className="hidden gap-6 text-sm font-medium text-stone-600 md:flex dark:text-stone-300">
            <a href="#recursos" className="hover:text-stone-900 dark:hover:text-white">Recursos</a>
            <a href="#privacidade" className="hover:text-stone-900 dark:hover:text-white">Privacidade</a>
            <a href="#baixar" className="hover:text-stone-900 dark:hover:text-white">Baixar</a>
          </nav>
          <a href={enterHref} className="ml-auto inline-flex h-9 items-center rounded-lg bg-stone-100 px-4 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:bg-stone-800 dark:text-stone-100 dark:hover:bg-stone-700">Entrar</a>
        </div>
      </header>

      <main id="topo">
        <section className="relative">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[38rem] bg-gradient-to-b from-stone-100 to-transparent dark:from-stone-950" />
          <div className={`${frame} relative pt-16 text-center sm:pt-24`}>
            <h1 className="mx-auto max-w-4xl text-balance text-5xl font-extrabold leading-[1.02] tracking-[-0.035em] sm:text-7xl lg:text-[5.25rem]">Sua sala. Sua turma. Ninguém de fora.</h1>
            <p className={`mx-auto mt-6 max-w-2xl text-lg leading-relaxed sm:text-xl ${muted}`}>Voz, tela compartilhada e vídeo sincronizado para um grupo pequeno de amigos. A conversa vai direta entre vocês, e a tela sai cifrada do seu computador.</p>
            <div className="mt-9"><LandingDownload /></div>
            <div className="mt-16 sm:mt-20"><RoomScene /></div>
            <ul className="mx-auto mt-10 grid max-w-3xl grid-cols-3 gap-4 sm:gap-8">
              {highlights.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex flex-col items-center gap-1.5 sm:flex-row sm:justify-center sm:gap-3 sm:text-left">
                  <Icon className="h-6 w-6 shrink-0 text-brand-500 dark:text-brand-300" aria-hidden />
                  <span className="text-sm leading-tight"><b className="block font-semibold">{title}</b><span className="text-stone-500 dark:text-stone-400">{text}</span></span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="para-quem" className={`${frame} py-24 sm:py-32`}>
          <h2 id="para-quem" className="text-center text-3xl font-extrabold tracking-tight sm:text-5xl">Feito para grupos pequenos</h2>
          <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {audiences.map(({ icon: Icon, title, text }) => (
              <li key={title} className="rounded-xl border border-stone-200 p-6 dark:border-stone-700">
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-brand-500 text-white dark:bg-brand-400 dark:text-stone-950"><Icon className="h-5 w-5" aria-hidden /></span>
                <h3 className="mt-5 text-lg font-bold">{title}</h3>
                <p className={`mt-2 leading-relaxed ${muted}`}>{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="recursos" aria-labelledby="recursos-titulo" className="scroll-mt-16 bg-stone-50 py-24 sm:py-32 dark:bg-stone-950">
          <div className={frame}>
            <h2 id="recursos-titulo" className="text-center text-3xl font-extrabold tracking-tight sm:text-5xl">Tudo o que acontece na sala</h2>
            <p className={`mx-auto mt-4 max-w-xl text-center text-lg ${muted}`}>Escolha uma parte para ver como funciona.</p>
            <div className="mt-12"><Showcase /></div>
          </div>
        </section>

        <section aria-labelledby="mais" className={`${frame} py-24 sm:py-32`}>
          <h2 id="mais" className="text-center text-3xl font-extrabold tracking-tight sm:text-5xl">E ainda vem junto</h2>
          <dl className="mt-14 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-stone-100 text-brand-600 dark:bg-stone-800 dark:text-brand-300"><Icon className="h-5 w-5" aria-hidden /></span>
                <div><dt className="font-bold">{title}</dt><dd className={`mt-1 leading-relaxed ${muted}`}>{text}</dd></div>
              </div>
            ))}
          </dl>
        </section>

        <section id="privacidade" aria-labelledby="privacidade-titulo" className="scroll-mt-16 px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl overflow-hidden rounded-2xl bg-stone-100 px-6 py-16 sm:px-14 sm:py-20 dark:bg-stone-950 dark:ring-1 dark:ring-stone-700">
            <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
              <div>
                <h2 id="privacidade-titulo" className="text-4xl font-extrabold tracking-tight sm:text-5xl">O servidor não vê a sua mídia.</h2>
                <p className="mt-5 text-lg leading-relaxed text-stone-600 dark:text-stone-300">O Dispeak guarda contas, servidores e conversas. Voz, webcam e tela não passam por ele, e os quadros da transmissão são cifrados no seu navegador antes de sair. Sem analytics, sem anúncio.</p>
              </div>
              <ul className="grid gap-3 text-stone-800 dark:text-stone-200">
                {["Voz de computador para computador", "Tela e webcam cifradas antes de sair", "Ninguém entra sem aprovação", "Nada de rastreamento"].map((item) => (
                  <li key={item} className="flex items-center gap-3 rounded-lg bg-white px-4 py-3.5 font-medium dark:bg-white/5"><RiShieldUserFill className="h-5 w-5 shrink-0 text-brand-500 dark:text-brand-300" aria-hidden />{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="baixar" aria-labelledby="baixar-titulo" className={`${frame} scroll-mt-16 py-24 text-center sm:py-32`}>
          <h2 id="baixar-titulo" className="text-4xl font-extrabold tracking-tight sm:text-6xl">Chame a turma.</h2>
          <p className={`mx-auto mt-5 max-w-xl text-lg ${muted}`}>Baixe o app ou entre pelo navegador. Contas novas entram depois que a administração aprova.</p>
          <div className="mt-9"><LandingDownload /></div>
        </section>
      </main>

      <footer className="border-t border-stone-200 dark:border-stone-700">
        <div className={`${frame} flex flex-col items-start justify-between gap-4 py-10 text-sm text-stone-500 sm:flex-row sm:items-center dark:text-stone-400`}>
          <span className="flex items-center gap-2.5"><BrandMark className="h-6 w-8" /><b className="font-display text-base font-bold text-stone-800 dark:text-stone-100">Dispeak</b></span>
          <nav aria-label="Rodapé" className="flex gap-6">
            <a href="#recursos" className="hover:text-stone-900 dark:hover:text-white">Recursos</a>
            <a href="#privacidade" className="hover:text-stone-900 dark:hover:text-white">Privacidade</a>
            <a href={enterHref} className="hover:text-stone-900 dark:hover:text-white">Entrar</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

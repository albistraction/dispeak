import type { RemixiconComponentType } from "@remixicon/react";
import { RiChat3Fill, RiComputerFill, RiMicFill, RiPauseFill, RiPlayListFill, RiShieldUserFill, RiSoundModuleFill, RiTvFill } from "@remixicon/react";
import { BrandMark } from "../ui/brand-mark";
import { ENTER_PARAM, LANDING_GATE_SCRIPT } from "./landing-route";
import { LandingMount } from "./landing-mount";
import { RoomScene } from "./room-scene";

/* Landing pública de "/" (visitante sem sessão, fora do app desktop). Server component: sem estado. O único movimento
   é o da maquete da sala no hero (room-scene.tsx); o resto da página é tipografia e lista. */
const enterHref = `/?${ENTER_PARAM}=1`;
const frame = "mx-auto max-w-6xl px-4 sm:px-6 lg:px-10";
const enterButton = "inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-brand-600 font-semibold text-white transition-colors hover:bg-brand-700 active:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:bg-brand-300 dark:text-brand-950 dark:hover:bg-brand-200 dark:active:bg-brand-100";

const features: { icon: RemixiconComponentType; term: string; text: string }[] = [
  { icon: RiMicFill, term: "Voz direta", text: "A conversa vai de navegador para navegador, sem passar pelo servidor. Quem está falando aparece destacado." },
  { icon: RiTvFill, term: "Tela com áudio", text: "Compartilhe a tela inteira ou a janela de um programa, com o som dela. Os quadros saem cifrados do seu navegador." },
  { icon: RiPlayListFill, term: "Vídeo no mesmo ponto", text: "Vídeos do YouTube e do catálogo tocam sincronizados para todo mundo da sala." },
  { icon: RiPauseFill, term: "Pausa por votação", text: "Quem quer parar abre uma votação, e a sala decide junto." },
  { icon: RiChat3Fill, term: "Chat ao lado da chamada", text: "Mensagens, imagens, GIFs, figurinhas e notas de voz ficam nos canais do servidor." },
  { icon: RiSoundModuleFill, term: "Soundboard", text: "Clipes curtos que tocam para a sala inteira, no canal de voz." },
  { icon: RiComputerFill, term: "Apps para Windows e Linux", text: "No Windows, o app transmite a janela de um jogo junto com o áudio dele, usando a placa de vídeo." },
  { icon: RiShieldUserFill, term: "Entrada aprovada", text: "A primeira conta administra o Dispeak. As próximas entram depois de aprovadas." },
];

export function Landing() {
  return (
    <div suppressHydrationWarning className="min-h-screen overflow-x-clip bg-brand-50 text-brand-950 dark:bg-brand-950 dark:text-brand-50">
      {/* o splash do layout cobriria a landing até o JS carregar; aqui o HTML já é o conteúdo */}
      <style>{"#boot-splash{display:none}"}</style>
      <script dangerouslySetInnerHTML={{ __html: LANDING_GATE_SCRIPT }} />
      <LandingMount />

      <header className={`${frame} flex h-16 items-center justify-between sm:h-20`}>
        <span className="flex items-center gap-2.5"><BrandMark className="h-8 w-[42px]" /><b className="font-display text-2xl font-bold tracking-tight">Dispeak</b></span>
        <a href={enterHref} className="rounded-lg px-3 py-2 text-sm font-semibold text-brand-800 transition-colors hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-brand-200 dark:hover:bg-brand-900">Entrar</a>
      </header>

      <main>
        <section className={`${frame} pb-20 pt-10 sm:pt-16 lg:pb-28`}>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-16">
            <h1 className="max-w-[11ch] text-balance font-display text-[3.25rem] font-bold leading-[0.98] tracking-[-0.025em] sm:text-7xl lg:text-[5.75rem]">Uma sala privada para assistir juntos.</h1>
            <div className="flex max-w-md flex-col items-start gap-6 lg:pb-3">
              <p className="text-lg leading-relaxed text-brand-800 dark:text-brand-200">Voz, chat, tela compartilhada e vídeos sincronizados para um grupo pequeno de amigos. Ninguém de fora entra sem aprovação.</p>
              <a href={enterHref} className={`${enterButton} h-12 px-7 text-base`}>Entrar no Dispeak</a>
            </div>
          </div>
          <div className="mt-14 sm:mt-20">
            <RoomScene />
          </div>
        </section>

        <section aria-labelledby="sala" className="border-t border-brand-200 dark:border-brand-800">
          <div className={`${frame} grid gap-10 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16 lg:py-28`}>
            <div>
              <h2 id="sala" className="max-w-[12ch] font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl lg:sticky lg:top-10">O que cabe numa sessão</h2>
            </div>
            <dl className="grid gap-x-12 gap-y-10 sm:grid-cols-2">
              {features.map(({ icon: Icon, term, text }) => (
                <div key={term} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-4">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-100 text-brand-600 dark:bg-brand-900 dark:text-brand-300"><Icon className="h-5 w-5" /></span>
                  <dt className="self-center text-lg font-semibold leading-snug">{term}</dt>
                  <dd className="col-start-2 mt-1.5 max-w-[42ch] leading-relaxed text-brand-800 dark:text-brand-200">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="privacidade" className="bg-brand-100 dark:bg-brand-900">
          <div className={`${frame} py-20 lg:py-28`}>
            <h2 id="privacidade" className="max-w-[18ch] text-balance font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">O servidor não vê a sua mídia.</h2>
            <p className="mt-8 max-w-[58ch] text-lg leading-relaxed text-brand-800 sm:text-xl dark:text-brand-200">O Dispeak guarda contas, servidores e conversas. Voz, webcam e tela não passam por ele, e os quadros da transmissão são cifrados no seu navegador antes de sair. Não há analytics.</p>
          </div>
        </section>

        <section aria-labelledby="entrar" className={`${frame} flex flex-col items-start gap-8 py-20 lg:flex-row lg:items-end lg:justify-between lg:py-24`}>
          <div>
            <h2 id="entrar" className="font-display text-4xl font-bold tracking-tight sm:text-5xl">A sala está montada.</h2>
            <p className="mt-4 max-w-[48ch] leading-relaxed text-brand-800 dark:text-brand-200">Entre com a sua conta ou crie uma nova. Contas novas ficam esperando a aprovação da administração.</p>
          </div>
          <a href={enterHref} className={`${enterButton} h-12 px-7 text-base`}>Entrar no Dispeak</a>
        </section>
      </main>

      <footer className="border-t border-brand-200 dark:border-brand-800">
        <div className={`${frame} flex items-center gap-2.5 py-8 text-sm text-brand-700 dark:text-brand-300`}>
          <BrandMark className="h-6 w-8" /><span>Dispeak</span>
        </div>
      </footer>
    </div>
  );
}

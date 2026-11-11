import { BrandMark } from "../ui/brand-mark";
import { ENTER_PARAM, LANDING_GATE_SCRIPT } from "./landing-route";
import { LandingMount } from "./landing-mount";
import { RoomScene } from "./room-scene";

/* Landing pública de "/" (visitante sem sessão, fora do app desktop). Server component: sem estado; o único
   movimento próprio é o hero (três vozes ligadas a uma tela, CSS em globals.css .lp-*) e a cena rolável da sala. */
const enterHref = `/?${ENTER_PARAM}=1`;
const gutter = "px-4 sm:px-6 lg:px-10";
const enterButton = "inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-brand-500 font-medium text-white shadow-sm transition-colors hover:bg-brand-600 active:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";

export function Landing() {
  return (
    <div suppressHydrationWarning className="min-h-screen bg-brand-50 text-brand-950 dark:bg-brand-950 dark:text-brand-50">
      {/* o splash do layout cobriria a landing até o JS carregar; aqui o HTML já é o conteúdo */}
      <style>{"#boot-splash{display:none}"}</style>
      <script dangerouslySetInnerHTML={{ __html: LANDING_GATE_SCRIPT }} />
      <LandingMount />

      <header className={`mx-auto flex h-16 max-w-6xl items-center justify-between ${gutter}`}>
        <span className="flex items-center gap-2.5"><BrandMark className="h-8 w-[42px]" /><b className="font-display text-2xl font-bold tracking-tight">Dispeak</b></span>
        <a href={enterHref} className={`${enterButton} h-9 px-4 text-sm`}>Entrar</a>
      </header>

      <main>
        <section className={`mx-auto grid max-w-6xl items-center gap-10 pb-16 pt-8 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-6 lg:pb-20 lg:pt-0 ${gutter}`}>
          <div className="flex flex-col items-start gap-6">
            <h1 className="font-display text-[2.75rem] font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-[4.25rem]">Uma sala privada para assistir juntos.</h1>
            <p className="max-w-[34ch] text-lg leading-relaxed text-brand-800 dark:text-brand-200">Voz, chat, tela compartilhada e vídeos sincronizados para um grupo pequeno de amigos.</p>
            <div className="flex flex-col items-start gap-3">
              <a href={enterHref} className={`${enterButton} h-12 px-7 text-base`}>Entrar</a>
              <p className="text-sm text-brand-700 dark:text-brand-300">Novas contas entram depois que a administração aprova.</p>
            </div>
          </div>
          <HeroScene />
        </section>

        <RoomScene />

        <section aria-labelledby="mais" className={`mx-auto max-w-6xl py-20 lg:py-28 ${gutter}`}>
          <h2 id="mais" className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Além da chamada</h2>
          <dl className="mt-10 grid gap-x-10 md:grid-cols-2">
            <Fact term="Sessões sincronizadas" text="Vídeos do YouTube e do catálogo tocam no mesmo ponto para todo mundo da sala." />
            <Fact term="Soundboard" text="Clipes curtos que tocam para a sala inteira, no canal de voz." />
            <Fact term="App para Windows" text="Transmite a janela de um jogo ou programa junto com o áudio dele, com codificação por hardware." />
            <Fact term="Acesso" text="A primeira conta vira administradora. As próximas entram depois de aprovadas." />
            <div className="border-t-2 border-brand-900 py-6 md:col-span-2 dark:border-brand-200">
              <dt className="font-display text-2xl font-bold tracking-tight sm:text-3xl">O servidor não vê a sua mídia</dt>
              <dd className="mt-3 max-w-[60ch] text-lg leading-relaxed text-brand-800 dark:text-brand-200">O Dispeak guarda contas, servidores e conversas. Voz, webcam e tela não passam por ele, e os quadros da transmissão são cifrados no seu navegador antes de sair. Não há analytics.</dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="entrar" className="border-t border-brand-200 bg-brand-100 dark:border-brand-800 dark:bg-brand-900">
          <div className={`mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 py-14 sm:flex-row sm:items-center ${gutter}`}>
            <h2 id="entrar" className="font-display text-3xl font-bold tracking-tight">Já tem conta?</h2>
            <a href={enterHref} className={`${enterButton} h-12 px-7 text-base`}>Entrar</a>
          </div>
        </section>
      </main>

      <footer className={`mx-auto flex max-w-6xl items-center gap-2.5 py-8 text-sm text-brand-700 dark:text-brand-300 ${gutter}`}>
        <BrandMark className="h-6 w-8" /><span>Dispeak</span>
      </footer>
    </div>
  );
}

function Fact({ term, text }: { term: string; text: string }) {
  return (
    <div className="border-t border-brand-300 py-6 dark:border-brand-700">
      <dt className="text-lg font-semibold">{term}</dt>
      <dd className="mt-1.5 max-w-[46ch] leading-relaxed text-brand-800 dark:text-brand-200">{text}</dd>
    </div>
  );
}

/* Momento do hero: a tela compartilhada à esquerda e três pessoas ligadas a ela por três pernas, como na marca.
   As pernas se desenham uma vez; depois, pacotes de voz correm por elas e cada pessoa ganha o anel de quem fala. */
function HeroScene() {
  const legs = ["M244 170 H380 L452 60 H520", "M244 220 H520", "M244 270 H380 L452 380 H520"];
  const legColors = ["stroke-brand-300 dark:stroke-brand-600", "stroke-brand-500 dark:stroke-brand-400", "stroke-brand-800 dark:stroke-brand-200"];
  const people: { letter: string; y: number }[] = [{ letter: "A", y: 12 }, { letter: "B", y: 172 }, { letter: "C", y: 332 }];
  return (
    <svg viewBox="0 0 640 440" role="img" aria-label="Três pessoas ligadas a uma mesma tela compartilhada" className="h-auto w-full">
      {legs.map((d, i) => (
        <path key={`leg-${i}`} d={d} pathLength={1} fill="none" strokeWidth={24} strokeLinejoin="miter" className={`lp-draw ${legColors[i]}`} style={{ animationDelay: `${0.25 + i * 0.18}s` }} />
      ))}
      {legs.map((d, i) => (
        <path key={`flow-${i}`} d={d} pathLength={100} fill="none" strokeWidth={5} className="lp-flow stroke-brand-50 dark:stroke-brand-950" style={{ animationDelay: `${i * -0.8}s` }} />
      ))}
      <rect x={8} y={120} width={236} height={200} rx={16} className="fill-white stroke-brand-300 dark:fill-brand-900 dark:stroke-brand-600" strokeWidth={3} />
      <polygon points="108,170 108,226 156,198" className="fill-brand-500 dark:fill-brand-300" />
      <rect x={30} y={266} width={192} height={8} rx={4} className="fill-brand-100 dark:fill-brand-800" />
      <rect x={30} y={266} width={192} height={8} rx={4} className="lp-progress fill-brand-500 dark:fill-brand-300" />
      {people.map(({ letter, y }, i) => (
        <g key={letter}>
          <rect x={520} y={y} width={96} height={96} rx={18} className="fill-brand-200 dark:fill-brand-800" />
          <text x={568} y={y + 64} textAnchor="middle" fontSize={44} fontWeight={700} className="fill-brand-900 dark:fill-brand-50" style={{ fontFamily: "var(--font-display)" }}>{letter}</text>
          <rect x={514} y={y - 6} width={108} height={108} rx={23} fill="none" strokeWidth={4} className="lp-speak stroke-brand-500 dark:stroke-brand-300" data-first={i === 0 ? "" : undefined} style={{ animationDelay: `${i * 2.4}s` }} />
        </g>
      ))}
    </svg>
  );
}

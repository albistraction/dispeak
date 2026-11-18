import { RiChat3Fill, RiMicFill, RiMicOffFill, RiPauseFill, RiTvFill } from "@remixicon/react";

/* Maquete da sala no hero da landing (server component, sem estado). Um único momento orquestrado por CSS (.lp-* em
   globals.css): Beto pede uma pausa no chat, a votação aparece, os três votos entram e o vídeo pausa. O HTML já é o
   estado final (pausado, três votos); o movimento só entra com prefers-reduced-motion: no-preference. */
const people = [
  { name: "Ana", initial: "A", tone: "bg-brand-200 text-brand-900 dark:bg-brand-700 dark:text-brand-50", muted: false },
  { name: "Beto", initial: "B", tone: "bg-brand-300 text-brand-950 dark:bg-brand-600 dark:text-brand-50", muted: false, speaks: true },
  { name: "Caio", initial: "C", tone: "bg-brand-400 text-brand-950 dark:bg-brand-500 dark:text-brand-50", muted: true },
];

export function RoomScene() {
  return (
    <div aria-hidden="true" className="relative">
      {/* a luz que a tela joga na sala; esmaece quando o vídeo pausa */}
      <div className="lp-glow pointer-events-none absolute -inset-x-10 -top-16 bottom-0 bg-[radial-gradient(60%_55%_at_38%_40%,color-mix(in_oklab,var(--color-brand-300)_45%,transparent),transparent_70%)] dark:bg-[radial-gradient(60%_55%_at_38%_40%,color-mix(in_oklab,var(--color-brand-500)_30%,transparent),transparent_70%)]" />

      <div className="relative overflow-hidden rounded-2xl border border-brand-200 bg-white shadow-[0_40px_80px_-40px_rgb(22_28_23/0.45)] dark:border-brand-800 dark:bg-brand-900 dark:shadow-[0_40px_80px_-40px_rgb(0_0_0/0.9)]">
        <div className="flex h-11 items-center gap-2.5 border-b border-brand-100 px-4 text-sm dark:border-brand-800">
          <RiTvFill className="h-4 w-4 text-brand-500 dark:text-brand-300" />
          <b className="font-semibold">Sala de sexta</b>
          <span className="ml-auto flex items-center gap-2 text-xs text-brand-700 dark:text-brand-300">
            <span className="flex -space-x-1.5">
              {people.map((p) => <i key={p.name} className={`grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold not-italic ring-2 ring-white dark:ring-brand-900 ${p.tone}`}>{p.initial}</i>)}
            </span>
            3 na chamada
          </span>
        </div>

        <div className="grid md:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="grid gap-3 p-3 sm:p-4">
            <Screen />
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {people.map((p) => (
                <div key={p.name} className="relative flex items-center gap-2.5 rounded-xl bg-brand-50 p-2 sm:p-2.5 dark:bg-brand-950">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg font-display text-base font-bold sm:h-10 sm:w-10 sm:text-lg ${p.tone}`}>{p.initial}</span>
                  <span className="min-w-0 truncate text-xs font-medium sm:text-sm">{p.name}</span>
                  {p.muted
                    ? <RiMicOffFill className="ml-auto hidden h-4 w-4 shrink-0 text-brand-500 sm:block dark:text-brand-400" />
                    : <RiMicFill className="ml-auto hidden h-4 w-4 shrink-0 text-brand-400 sm:block dark:text-brand-500" />}
                  {p.speaks && <span className="lp-speak absolute -inset-px rounded-xl border-2 border-brand-500 dark:border-brand-300" />}
                </div>
              ))}
            </div>
          </div>

          <div className="hidden flex-col border-l border-brand-100 md:flex dark:border-brand-800">
            <div className="flex h-10 items-center gap-2 border-b border-brand-100 px-4 text-xs font-semibold text-brand-700 dark:border-brand-800 dark:text-brand-300">
              <RiChat3Fill className="h-3.5 w-3.5" />Chat da sala
            </div>
            <ol className="mt-auto flex flex-col gap-3 p-4 text-sm">
              <Message who="Caio" text="liguei a tela, entra aí" />
              <Message who="Ana" text="tô vendo, o som chegou junto" />
              <Message who="Beto" text="começou?" />
              <Message who="Caio" text="agora sim, tá sincronizado" />
              <Message who="Beto" text="pausa rapidinho, vou pegar a pipoca" className="lp-msg" />
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

function Message({ who, text, className = "" }: { who: string; text: string; className?: string }) {
  return (
    <li className={className}>
      <b className="block text-xs font-semibold text-brand-700 dark:text-brand-300">{who}</b>
      <span className="leading-snug">{text}</span>
    </li>
  );
}

function Screen() {
  return (
    <div className="relative aspect-video overflow-hidden rounded-xl bg-brand-950">
      {/* o filme: uma paisagem noturna nos tons da marca (é conteúdo de tela, escuro nos dois temas) */}
      <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <circle cx={232} cy={52} r={18} className="fill-brand-200" />
        <circle cx={232} cy={52} r={34} className="fill-brand-200" opacity={0.08} />
        <polygon points="0,180 0,112 54,84 104,108 158,72 214,104 262,88 320,110 320,180" className="fill-brand-800" />
        <polygon points="0,180 0,132 70,118 128,136 196,116 260,134 320,124 320,180" className="fill-brand-900" />
        <rect x={92} y={122} width={22} height={14} className="fill-brand-950" />
        <polygon points="88,123 103,112 118,123" className="fill-brand-950" />
        <rect x={99} y={126} width={5} height={5} className="fill-brand-300" />
      </svg>

      <div className="lp-dim absolute inset-0 grid place-items-center bg-brand-950/45">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-white/90 text-brand-950 sm:h-16 sm:w-16"><RiPauseFill className="h-7 w-7 sm:h-8 sm:w-8" /></span>
      </div>

      <div className="absolute inset-x-3 bottom-3 flex items-center gap-3 text-[11px] font-medium tabular-nums text-white/80 sm:inset-x-4 sm:bottom-4 sm:text-xs">
        <span>1:12:40</span>
        <span className="h-1 flex-1 rounded-full bg-white/25"><span className="lp-progress block h-full w-full rounded-full bg-white" /></span>
        <span>1:58:02</span>
      </div>

      <div className="lp-vote absolute left-3 top-3 flex items-center gap-3 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-brand-950 shadow-lg sm:left-4 sm:top-4 sm:text-sm dark:bg-brand-100">
        <span className="grid">
          <span className="lp-asking col-start-1 row-start-1">Pausar o vídeo?</span>
          <span className="lp-paused col-start-1 row-start-1">Pausado pela sala</span>
        </span>
        <span className="flex gap-1">
          <i className="h-2.5 w-2.5 rounded-full border-2 border-brand-600 bg-brand-600" />
          <i className="lp-vote-2 h-2.5 w-2.5 rounded-full border-2 border-brand-600 bg-brand-600" />
          <i className="lp-vote-3 h-2.5 w-2.5 rounded-full border-2 border-brand-600 bg-brand-600" />
        </span>
      </div>
    </div>
  );
}

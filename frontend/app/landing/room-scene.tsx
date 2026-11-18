import type { ReactNode } from "react";
import { BrandMark } from "../ui/brand-mark";
import { RiAddFill, RiChat3Fill, RiCompass3Fill, RiHashtag, RiHeadphoneFill, RiMicFill, RiMicOffFill, RiPhoneFill, RiSettings3Fill, RiTvFill, RiVolumeUpFill } from "@remixicon/react";

/* "Captura" do app no hero da landing, em HTML (server component, sem estado): barra de servidores, canais com a
   chamada de voz aberta, palco com a tela compartilhada e chat. Segue o tema da página com a mesma escala stone do
   shell (950 trilho, 900 lateral, 800 conteúdo no escuro). Só quem fala tem movimento (.lp-speak em globals.css). */
const people = [
  { name: "Ana", initial: "A", tone: "bg-brand-300 text-brand-950", speaking: true },
  { name: "Beto", initial: "B", tone: "bg-stone-300 text-stone-900 dark:bg-stone-600 dark:text-stone-50" },
  { name: "Caio", initial: "C", tone: "bg-brand-600 text-white", muted: true },
  { name: "Duda", initial: "D", tone: "bg-stone-400 text-stone-950 dark:bg-stone-500 dark:text-stone-950" },
];

const servers = ["F", "J", "C"];

export function RoomScene() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-xl border border-stone-200 bg-white text-left text-stone-900 shadow-[0_30px_80px_-30px_rgb(0_0_0/0.35)] dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100 dark:shadow-[0_30px_80px_-30px_rgb(0_0_0/0.9)]">
      <div className="flex h-[min(42rem,70vw)] min-h-[22rem]">
        {/* barra de servidores */}
        <div className="hidden w-16 shrink-0 flex-col items-center gap-2 bg-stone-100 py-3 sm:flex dark:bg-stone-950">
          <BrandMark className="h-10 w-10 rounded-xl bg-white p-1.5 dark:bg-stone-800" />
          <i className="my-1 h-px w-8 bg-stone-300 dark:bg-stone-700" />
          {servers.map((s, i) => (
            <span key={s} className="relative grid h-10 w-10 place-items-center rounded-xl bg-white text-sm font-bold not-italic text-stone-700 dark:bg-stone-800 dark:text-stone-200">
              {s}
              {i === 0 && <i className="absolute -left-3 h-6 w-1 rounded-r-full bg-stone-900 dark:bg-white" />}
            </span>
          ))}
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-brand-600 dark:bg-stone-800 dark:text-brand-300"><RiAddFill className="h-5 w-5" /></span>
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-stone-500 dark:bg-stone-800 dark:text-stone-400"><RiCompass3Fill className="h-5 w-5" /></span>
        </div>

        {/* canais */}
        <div className="hidden w-56 shrink-0 flex-col bg-stone-50 md:flex dark:bg-stone-900">
          <div className="flex h-12 items-center border-b border-stone-200 px-4 text-sm font-semibold dark:border-stone-700">Filme de sexta</div>
          <div className="flex-1 space-y-4 px-2 py-3 text-sm">
            <div>
              <p className="px-2 pb-1 text-xs font-semibold text-stone-500 dark:text-stone-400">Texto</p>
              <Channel icon={<RiHashtag className="h-4 w-4" />} name="geral" />
              <Channel icon={<RiHashtag className="h-4 w-4" />} name="indicações" active />
            </div>
            <div>
              <p className="px-2 pb-1 text-xs font-semibold text-stone-500 dark:text-stone-400">Voz</p>
              <Channel icon={<RiVolumeUpFill className="h-4 w-4" />} name="Sala de cinema" />
              <ul className="ml-7 mt-1 space-y-1">
                {people.map((p) => (
                  <li key={p.name} className="flex items-center gap-2 py-0.5 text-stone-600 dark:text-stone-300">
                    <span className={`relative grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold ${p.tone}`}>
                      {p.initial}
                      {p.speaking && <i className="lp-speak absolute -inset-[3px] rounded-full border-2 border-brand-500" />}
                    </span>
                    {p.name}
                    {p.muted && <RiMicOffFill className="ml-auto h-3.5 w-3.5 text-stone-400" />}
                  </li>
                ))}
              </ul>
              <Channel icon={<RiVolumeUpFill className="h-4 w-4" />} name="Jogatina" />
            </div>
          </div>
          <div className="flex items-center gap-2 border-t border-stone-200 bg-stone-100 px-3 py-2.5 dark:border-stone-700 dark:bg-stone-950">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-300 text-xs font-bold text-brand-950">A</span>
            <span className="min-w-0 flex-1 text-xs"><b className="block font-semibold">Ana</b><span className="text-brand-600 dark:text-brand-300">Na chamada</span></span>
            <RiMicFill className="h-4 w-4 text-stone-500" /><RiHeadphoneFill className="h-4 w-4 text-stone-500" /><RiSettings3Fill className="h-4 w-4 text-stone-500" />
          </div>
        </div>

        {/* palco */}
        <div className="flex min-w-0 flex-1 flex-col bg-stone-950 p-2 sm:p-3">
          <div className="flex items-center gap-2 px-1 pb-2 text-xs text-stone-300 sm:text-sm">
            <RiVolumeUpFill className="h-4 w-4" /><b className="font-semibold text-white">Sala de cinema</b>
            <span className="ml-auto flex items-center gap-1.5 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-white sm:text-xs"><RiTvFill className="h-3.5 w-3.5" />Ana está transmitindo</span>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg">
            <Scene />
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {people.map((p) => (
              <div key={p.name} className="relative flex h-14 items-center justify-center rounded-lg bg-stone-800 sm:h-20">
                <span className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold sm:h-11 sm:w-11 sm:text-base ${p.tone}`}>{p.initial}</span>
                <span className="absolute bottom-1 left-1.5 flex items-center gap-1 rounded bg-black/50 px-1.5 text-[10px] font-medium text-white sm:text-[11px]">{p.muted && <RiMicOffFill className="h-3 w-3" />}{p.name}</span>
                {p.speaking && <i className="lp-speak absolute inset-0 rounded-lg border-2 border-brand-400" />}
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-center gap-2">
            {[RiMicFill, RiHeadphoneFill, RiTvFill].map((Icon, i) => <span key={i} className="grid h-9 w-9 place-items-center rounded-full bg-stone-800 text-stone-200"><Icon className="h-4 w-4" /></span>)}
            <span className="grid h-9 w-12 place-items-center rounded-full bg-red-600 text-white"><RiPhoneFill className="h-4 w-4 rotate-[135deg]" /></span>
          </div>
        </div>

        {/* chat */}
        <div className="hidden w-72 shrink-0 flex-col border-l border-stone-200 lg:flex dark:border-stone-700">
          <div className="flex h-12 items-center gap-2 border-b border-stone-200 px-4 text-sm font-semibold dark:border-stone-700"><RiChat3Fill className="h-4 w-4 text-stone-500" />Chat da sala</div>
          <ol className="mt-auto space-y-4 p-4 text-sm">
            <Message who="Beto" tone={people[1].tone} text="som tá chegando certinho aqui" />
            <Message who="Caio" tone={people[2].tone} text="mutei, tô comendo kkk" />
            <Message who="Duda" tone={people[3].tone} text="alguém volta 10s? perdi a fala" />
            <Message who="Ana" tone={people[0].tone} text="abre votação de pausa que eu volto" />
          </ol>
          <div className="m-3 rounded-lg bg-stone-100 px-3 py-2.5 text-sm text-stone-400 dark:bg-stone-900">Conversar em #sala-de-cinema</div>
        </div>
      </div>
    </div>
  );
}

function Channel({ icon, name, active = false }: { icon: ReactNode; name: string; active?: boolean }) {
  return <p className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 ${active ? "bg-stone-200 font-medium text-stone-900 dark:bg-white/10 dark:text-white" : "text-stone-500 dark:text-stone-400"}`}>{icon}{name}</p>;
}

function Message({ who, tone, text }: { who: string; tone: string; text: string }) {
  return (
    <li className="flex gap-2.5">
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${tone}`}>{who[0]}</span>
      <span className="min-w-0"><b className="block text-xs font-semibold">{who}</b><span className="text-stone-700 dark:text-stone-300">{text}</span></span>
    </li>
  );
}

/** Quadro do "filme" transmitido: paisagem noturna em neutros (conteúdo de tela, escuro nos dois temas). */
export function Scene() {
  return (
    <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      <rect width={320} height={180} className="fill-stone-800" />
      <rect width={320} height={100} className="fill-stone-700" opacity={0.6} />
      <circle cx={226} cy={70} r={20} className="fill-stone-100" />
      <circle cx={226} cy={70} r={38} className="fill-stone-100" opacity={0.08} />
      <polygon points="0,180 0,108 50,82 98,104 150,70 206,102 256,86 320,108 320,180" className="fill-stone-600" />
      <polygon points="0,180 0,130 66,116 124,134 192,114 258,132 320,122 320,180" className="fill-brand-800" />
      <rect x={88} y={120} width={24} height={15} className="fill-stone-950" />
      <polygon points="84,121 100,109 116,121" className="fill-stone-950" />
      <rect x={96} y={124} width={6} height={6} className="fill-brand-200" />
    </svg>
  );
}

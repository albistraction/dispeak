"use client";

import type { RemixiconComponentType } from "@remixicon/react";
import { RiChat3Fill, RiCheckFill, RiImageFill, RiMicFill, RiMicOffFill, RiPauseFill, RiPlayFill, RiPlayListFill, RiTvFill, RiVoiceprintFill } from "@remixicon/react";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { Scene } from "./room-scene";

/* Abas de recursos da landing: cada aba troca a maquete e o texto ao lado. Tablist acessível (setas, Home, End). */
type Tab = { id: string; icon: RemixiconComponentType; label: string; title: string; text: string; points: string[]; mock: ReactNode };

const tabs: Tab[] = [
  {
    id: "voz", icon: RiMicFill, label: "Voz", title: "Voz direta entre vocês",
    text: "A conversa vai de computador para computador, sem passar pelo servidor. Quem fala aparece destacado na hora.",
    points: ["Supressão de ruído que roda no seu navegador, com o perfil Forte para ambiente barulhento", "Mutar e ensurdecer com um clique", "Entra e sai da chamada sem derrubar ninguém"],
    mock: <VoiceMock />,
  },
  {
    id: "tela", icon: RiTvFill, label: "Tela", title: "Compartilhe a tela com o som",
    text: "Mostre a tela inteira ou só a janela de um programa. No app de Windows, o áudio do jogo vai junto e a placa de vídeo faz o trabalho pesado.",
    points: ["Os quadros saem cifrados do seu computador", "Cada um escolhe se quer assistir", "Webcam ao lado da tela, se quiser"],
    mock: <ScreenMock />,
  },
  {
    id: "video", icon: RiPlayListFill, label: "Vídeo junto", title: "O vídeo no mesmo ponto para todos",
    text: "Coloque um vídeo do YouTube ou do catálogo da sala e ele toca sincronizado para todo mundo. Ninguém fica dois minutos atrás.",
    points: ["Catálogo de vídeos da sala, além do YouTube", "Avançar e voltar vale para todos", "Volume de cada um fica com cada um"],
    mock: <SyncMock />,
  },
  {
    id: "pausa", icon: RiPauseFill, label: "Pausa", title: "Pausa é decisão da sala",
    text: "Quem quer parar abre uma votação. Quando a sala concorda, o vídeo pausa para todo mundo ao mesmo tempo.",
    points: ["Cada voto aparece na hora", "Ninguém pausa o filme sozinho", "Retoma do mesmo ponto"],
    mock: <PauseMock />,
  },
  {
    id: "chat", icon: RiChat3Fill, label: "Chat", title: "O chat fica ao lado da chamada",
    text: "Canais de texto com imagens, GIFs, figurinhas e notas de voz. A conversa continua depois que a chamada acaba.",
    points: ["Canais por assunto em cada servidor", "Notas de voz gravadas no próprio chat", "Soundboard para a sala inteira ouvir"],
    mock: <ChatMock />,
  },
];

export function Showcase() {
  const [active, setActive] = useState(tabs[0].id);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = tabs.find((t) => t.id === active) ?? tabs[0];

  function onKey(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const next = event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0) return;
    event.preventDefault();
    setActive(tabs[next].id);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <div role="tablist" aria-label="Recursos do Dispeak" className="flex gap-1 overflow-x-auto rounded-xl bg-stone-100 p-1 sm:mx-auto sm:w-fit dark:bg-stone-800">
        {tabs.map((tab, i) => {
          const selected = tab.id === active;
          return (
            <button key={tab.id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`tab-${tab.id}`} aria-selected={selected} aria-controls={`painel-${tab.id}`} tabIndex={selected ? 0 : -1}
              onClick={() => setActive(tab.id)} onKeyDown={(e) => onKey(e, i)}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-brand-500 ${selected ? "bg-white text-stone-900 shadow-sm dark:bg-stone-600 dark:text-white" : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"}`}>
              <tab.icon className={`h-4 w-4 ${selected ? "text-brand-500 dark:text-brand-300" : ""}`} aria-hidden />{tab.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`painel-${current.id}`} aria-labelledby={`tab-${current.id}`} className="mt-10 grid items-center gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
        <div aria-hidden="true" className="relative aspect-[4/3] overflow-hidden rounded-xl border border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-900 sm:aspect-[16/10]">{current.mock}</div>
        <div>
          <h3 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{current.title}</h3>
          <p className="mt-4 text-lg leading-relaxed text-stone-600 dark:text-stone-300">{current.text}</p>
          <ul className="mt-6 space-y-3">
            {current.points.map((point) => (
              <li key={point} className="flex gap-3 text-stone-700 dark:text-stone-200">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-500/15 text-brand-600 dark:bg-brand-400/15 dark:text-brand-300"><RiCheckFill className="h-3.5 w-3.5" aria-hidden /></span>{point}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

const avatar = "grid place-items-center rounded-full font-bold";

function VoiceMock() {
  const people = [
    { n: "Ana", t: "bg-brand-300 text-brand-950", speaking: true },
    { n: "Beto", t: "bg-stone-300 text-stone-900 dark:bg-stone-600 dark:text-stone-50" },
    { n: "Caio", t: "bg-brand-600 text-white", muted: true },
    { n: "Duda", t: "bg-stone-400 text-stone-950 dark:bg-stone-500" },
  ];
  return (
    <div className="absolute inset-0 grid grid-cols-2 gap-3 bg-stone-950 p-4 sm:p-6">
      {people.map((p) => (
        <div key={p.n} className="relative grid place-items-center rounded-lg bg-stone-800">
          <span className={`${avatar} h-14 w-14 text-xl sm:h-20 sm:w-20 sm:text-3xl ${p.t}`}>{p.n[0]}</span>
          <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/50 px-2 py-0.5 text-xs font-medium text-white">{p.muted && <RiMicOffFill className="h-3.5 w-3.5" />}{p.n}</span>
          {p.speaking && <>
            <i className="lp-speak absolute inset-0 rounded-lg border-2 border-brand-400" />
            <span className="absolute right-2 top-2 flex items-center gap-1 rounded bg-brand-500 px-2 py-0.5 text-xs font-semibold text-white"><RiVoiceprintFill className="h-3.5 w-3.5" />Falando</span>
          </>}
        </div>
      ))}
    </div>
  );
}

function ScreenMock() {
  return (
    <div className="absolute inset-0 flex flex-col gap-3 bg-stone-950 p-4 sm:p-6">
      <div className="relative flex-1 overflow-hidden rounded-lg"><Scene />
        <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-black/55 px-2 py-1 text-xs font-medium text-white"><RiTvFill className="h-3.5 w-3.5" />Ana está transmitindo</span>
      </div>
      <div className="flex gap-3">
        <div className="grid h-16 w-28 place-items-center rounded-lg bg-stone-800 sm:h-20 sm:w-36"><span className={`${avatar} h-10 w-10 bg-brand-300 text-brand-950`}>A</span></div>
        <div className="grid h-16 w-28 place-items-center rounded-lg bg-stone-800 sm:h-20 sm:w-36"><span className={`${avatar} h-10 w-10 bg-stone-600 text-stone-50`}>B</span></div>
      </div>
    </div>
  );
}

function SyncMock() {
  const queue = ["Trailer da estreia", "Bastidores, parte 2", "Curta de animação"];
  return (
    <div className="absolute inset-0 grid gap-4 p-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:p-6">
      <div className="relative overflow-hidden rounded-lg bg-stone-950"><Scene />
        <div className="absolute inset-x-3 bottom-3 flex items-center gap-2 text-xs font-medium tabular-nums text-white">
          <RiPlayFill className="h-4 w-4" />0:42<span className="h-1 flex-1 rounded-full bg-white/25"><span className="block h-full w-1/3 rounded-full bg-white" /></span>3:10
        </div>
        <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-brand-500 px-2 py-1 text-xs font-semibold text-white"><RiCheckFill className="h-3.5 w-3.5" />Todos em 0:42</span>
      </div>
      <ol className="hidden flex-col gap-2 sm:flex">
        <li className="px-1 text-xs font-semibold text-stone-500 dark:text-stone-400">Catálogo da sala</li>
        {queue.map((q, i) => (
          <li key={q} className="flex items-center gap-3 rounded-lg bg-white p-2 text-sm dark:bg-stone-800">
            <span className="grid h-10 w-16 shrink-0 place-items-center rounded bg-stone-200 text-stone-500 dark:bg-stone-700 dark:text-stone-300"><RiPlayFill className="h-4 w-4" /></span>
            <span className="min-w-0"><b className="block truncate font-semibold">{q}</b><span className="text-xs text-stone-500 dark:text-stone-400">{["3:10", "12:48", "1:05"][i]}</span></span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function PauseMock() {
  return (
    <div className="absolute inset-0 bg-stone-950 p-4 sm:p-6">
      <div className="relative h-full overflow-hidden rounded-lg"><Scene />
        <div className="absolute inset-0 bg-stone-950/40" />
        <div className="absolute inset-x-4 bottom-4 mx-auto max-w-sm rounded-xl bg-white p-4 text-stone-900 shadow-xl sm:inset-x-auto sm:left-1/2 sm:w-80 sm:-translate-x-1/2 dark:bg-stone-800 dark:text-stone-50">
          <p className="flex items-center gap-2 font-semibold"><RiPauseFill className="h-5 w-5 text-brand-500 dark:text-brand-300" />Pausar o vídeo?</p>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">Ana abriu a votação</p>
          <div className="mt-3 flex items-center gap-2">
            {["A", "B", "D"].map((l) => <span key={l} className={`${avatar} h-7 w-7 bg-brand-500 text-xs text-white`}>{l}</span>)}
            <span className={`${avatar} h-7 w-7 border-2 border-dashed border-stone-300 text-xs text-stone-400 dark:border-stone-600`}>C</span>
            <span className="ml-auto text-sm font-semibold">3 de 4</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ChatMock() {
  return (
    <ol className="absolute inset-0 flex flex-col justify-end gap-4 p-4 text-sm sm:p-6">
      <Msg who="Beto" tone="bg-stone-300 text-stone-900 dark:bg-stone-600 dark:text-stone-50"><span>olha o pôster que eu achei</span>
        <span className="mt-2 grid h-24 w-40 place-items-center rounded-lg bg-brand-200 text-brand-700 dark:bg-brand-800 dark:text-brand-300"><RiImageFill className="h-8 w-8" /></span>
      </Msg>
      <Msg who="Duda" tone="bg-stone-400 text-stone-950 dark:bg-stone-500"><span>já salvei como figurinha</span></Msg>
      <Msg who="Caio" tone="bg-brand-600 text-white">
        <span className="mt-0.5 flex w-56 items-center gap-2 rounded-full bg-white px-2 py-1.5 dark:bg-stone-800">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-500 text-white"><RiPlayFill className="h-4 w-4" /></span>
          <span className="flex h-5 flex-1 items-center gap-[3px]">{[5, 9, 14, 8, 17, 11, 6, 13, 18, 9, 5, 12, 15, 7, 10, 4].map((h, i) => <i key={i} className="w-[3px] rounded-full bg-stone-400 dark:bg-stone-500" style={{ height: h }} />)}</span>
          <span className="pr-1 text-xs tabular-nums text-stone-500">0:08</span>
        </span>
      </Msg>
    </ol>
  );
}

function Msg({ who, tone, children }: { who: string; tone: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={`${avatar} h-9 w-9 shrink-0 text-sm ${tone}`}>{who[0]}</span>
      <span className="flex min-w-0 flex-col items-start"><b className="text-xs font-semibold">{who}</b>{children}</span>
    </li>
  );
}

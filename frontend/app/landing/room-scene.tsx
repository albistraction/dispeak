"use client";

import { RiChat3Fill, RiMicFill, RiPauseFill } from "@remixicon/react";
import { useEffect, useRef, useState } from "react";

type Step = "voz" | "tela" | "chat" | "pausa";

const steps: { id: Step; title: string; text: string }[] = [
  { id: "voz", title: "Voz entre vocês", text: "A conversa de voz vai direto entre os participantes, sem passar pelo servidor. Quem está falando aparece destacado." },
  { id: "tela", title: "Tela compartilhada", text: "Transmita a tela inteira ou a janela de um programa, com o áudio dele. Os quadros são cifrados no seu navegador antes de sair." },
  { id: "chat", title: "Chat ao lado", text: "Mensagens, imagens, GIFs, figurinhas e notas de voz ficam nos canais do servidor, junto da chamada." },
  { id: "pausa", title: "Pausa por votação", text: "Pausar é decisão da sala: quem quer parar abre uma votação, e todo mundo responde." },
];

/* Cena rolável: a maquete da sala fica fixa e o passo que cruza o meio da janela acende a parte correspondente.
   Sem JS ou sem rolagem, o passo inicial ("voz") já deixa tudo legível. */
export function RoomScene() {
  const [step, setStep] = useState<Step>("voz");
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-step]") ?? []);
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) setStep((entry.target as HTMLElement).dataset.step as Step);
    }, { rootMargin: "-45% 0px -50% 0px" });
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, []);

  return (
    <section aria-labelledby="sala" className="border-y border-brand-200 bg-white dark:border-brand-800 dark:bg-brand-950">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:grid lg:grid-cols-[minmax(0,6fr)_minmax(0,4fr)] lg:gap-14 lg:px-10">
        <div className="sticky top-0 z-10 -mx-4 bg-white px-4 pb-4 pt-5 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex lg:h-screen lg:items-center lg:bg-transparent lg:p-0 dark:bg-brand-950 lg:dark:bg-transparent">
          <Mock step={step} />
        </div>
        <div className="lg:py-[18vh]">
          <h2 id="sala" className="pt-8 font-display text-3xl font-bold tracking-tight sm:text-4xl lg:pt-0">Dentro da sala</h2>
          <ol ref={listRef} className="mt-2 list-none">
            {steps.map(({ id, title, text }) => (
              <li key={id} data-step={id} className={`flex min-h-[46vh] flex-col justify-center border-l-4 py-8 pl-5 transition-colors duration-300 lg:min-h-[58vh] ${step === id ? "border-brand-500 dark:border-brand-300" : "border-brand-200 dark:border-brand-800"}`}>
                <h3 className="text-xl font-semibold">{title}</h3>
                <p className="mt-2 max-w-[42ch] leading-relaxed text-brand-800 dark:text-brand-200">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

const pane = "transition-opacity duration-500 opacity-40";

function Mock({ step }: { step: Step }) {
  const people = ["A", "B", "C"];
  return (
    <div data-step={step} aria-hidden="true" className="group/room w-full overflow-hidden rounded-xl border border-brand-200 bg-brand-50 shadow-[0_24px_60px_-28px_rgb(22_28_23/0.5)] dark:border-brand-700 dark:bg-brand-950 dark:shadow-[0_24px_60px_-28px_rgb(0_0_0/0.9)]">
      <div className="flex h-9 items-center gap-2 border-b border-brand-200 px-3 text-xs font-semibold text-brand-700 dark:border-brand-800 dark:text-brand-300"><RiMicFill className="h-3.5 w-3.5" />Sala de sexta</div>
      <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] sm:grid-cols-[minmax(0,1fr)_10rem]">
        <div className="grid gap-2 p-2 sm:gap-3 sm:p-3">
          <div className={`relative aspect-video overflow-hidden rounded-lg bg-brand-900 dark:bg-black ${pane} group-data-[step=tela]/room:opacity-100 group-data-[step=pausa]/room:opacity-100`}>
            <svg viewBox="0 0 160 90" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice"><polygon points="0,90 0,58 46,36 84,56 120,28 160,50 160,90" className="fill-brand-700" /><polygon points="0,90 0,70 40,60 90,74 160,62 160,90" className="fill-brand-800" /></svg>
            <div className="absolute inset-x-3 bottom-3 h-1 rounded-full bg-white/25"><div className="lp-progress h-full w-full rounded-full bg-white" /></div>
            <div className="absolute inset-x-3 bottom-6 flex translate-y-2 items-center gap-2 rounded-md bg-white px-2.5 py-1.5 text-[11px] font-semibold text-brand-950 opacity-0 transition-all duration-500 group-data-[step=pausa]/room:translate-y-0 group-data-[step=pausa]/room:opacity-100 sm:text-xs">
              <RiPauseFill className="h-4 w-4 shrink-0" />Pausar o vídeo?
              <span className="ml-auto flex gap-1"><i className="h-2.5 w-2.5 rounded-full bg-brand-600" /><i className="h-2.5 w-2.5 rounded-full bg-brand-600" /><i className="h-2.5 w-2.5 rounded-full border-2 border-brand-400" /></span>
            </div>
          </div>
          <div className={`flex gap-2 ${pane} group-data-[step=voz]/room:opacity-100`}>
            {people.map((letter, i) => (
              <span key={letter} className="relative grid h-10 flex-1 place-items-center rounded-lg bg-brand-200 font-display text-lg font-bold text-brand-900 dark:bg-brand-800 dark:text-brand-50">
                {letter}
                <span className="lp-speak absolute -inset-1 rounded-xl border-2 border-brand-500 dark:border-brand-300" data-first={i === 0 ? "" : undefined} style={{ animationDelay: `${i * 2.4}s` }} />
              </span>
            ))}
          </div>
        </div>
        <div className={`flex flex-col gap-2 border-l border-brand-200 p-2 text-[11px] sm:p-3 sm:text-xs dark:border-brand-800 ${pane} group-data-[step=chat]/room:opacity-100`}>
          <RiChat3Fill className="h-4 w-4 text-brand-500 dark:text-brand-300" />
          <p className="rounded-lg bg-brand-200 px-2 py-1.5 text-brand-900 dark:bg-brand-800 dark:text-brand-50">começou?</p>
          <p className="self-end rounded-lg bg-brand-500 px-2 py-1.5 text-white">agora</p>
          <p className="rounded-lg bg-brand-200 px-2 py-1.5 text-brand-900 dark:bg-brand-800 dark:text-brand-50">volta um pouco</p>
        </div>
      </div>
    </div>
  );
}

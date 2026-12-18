"use client";

import { RiMicFill, RiMicOffFill, RiPauseFill, RiPlayFill } from "@remixicon/react";
import { useEffect, useRef, useState } from "react";

/* Demonstração da landing: a votação de pausa, a coisa que só o Dispeak faz. Tudo aqui é fictício e está rotulado
   assim. Pedir pausa abre a votação; os amigos de mentira votam um depois do outro; com a maioria, o vídeo para para
   todo mundo no mesmo segundo. É o único momento com cor e movimento da página (pico e fim). Com movimento reduzido,
   os votos chegam juntos e nada anima. Timers em useRef, limpos ao desmontar (FE-03). */

type Person = { id: string; name: string; accent: string };
const PEOPLE: Person[] = [
  { id: "ana", name: "Ana", accent: "bg-brand-300 text-brand-950" },
  { id: "beto", name: "Beto", accent: "bg-stone-300 text-stone-900 dark:bg-stone-600 dark:text-stone-50" },
  { id: "caio", name: "Caio", accent: "bg-brand-700 text-white" },
  { id: "voce", name: "Você", accent: "bg-stone-800 text-white dark:bg-stone-200 dark:text-stone-900" },
];
/* Beto não vota: 3 de 4 já é maioria, e a demonstração fica mais parecida com uma sala de verdade. */
const VOTE_ORDER = [{ id: "ana", after: 700 }, { id: "caio", after: 1400 }];
const MAJORITY = Math.floor(PEOPLE.length / 2) + 1;
const START = 42 * 60 + 10;
const DURATION = 91 * 60;
const SPEAKERS = ["ana", "beto", "ana", "caio", null] as const;

function timecode(total: number) {
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

type Phase = { kind: "playing" } | { kind: "voting"; votes: string[] } | { kind: "paused"; at: number };

export function PauseDemo() {
  const [elapsed, setElapsed] = useState(START);
  const [phase, setPhase] = useState<Phase>({ kind: "playing" });
  const [micOn, setMicOn] = useState(true);
  const [turn, setTurn] = useState<string | null>("ana");
  const voteTimers = useRef<number[]>([]);
  const elapsedRef = useRef(START);
  useEffect(() => { elapsedRef.current = elapsed; }, [elapsed]);

  const playing = phase.kind !== "paused";

  useEffect(() => {
    if (!playing) return;
    const tick = window.setInterval(() => setElapsed((value) => (value + 1) % DURATION), 1000);
    return () => window.clearInterval(tick);
  }, [playing]);

  /* Quem fala troca devagar enquanto o vídeo roda: o anel acende e apaga por opacidade, nunca pulsa. */
  useEffect(() => {
    if (!playing) return;
    let index = 0;
    const timer = window.setInterval(() => { index = (index + 1) % SPEAKERS.length; setTurn(SPEAKERS[index]); }, 2600);
    return () => window.clearInterval(timer);
  }, [playing]);

  /* Com o vídeo pausado ninguém fala na demonstração. */
  const speaker = playing ? turn : null;

  useEffect(() => () => { voteTimers.current.forEach((id) => window.clearTimeout(id)); }, []);

  function clearVoteTimers() {
    voteTimers.current.forEach((id) => window.clearTimeout(id));
    voteTimers.current = [];
  }

  function castVote(id: string) {
    setPhase((current) => {
      if (current.kind !== "voting" || current.votes.includes(id)) return current;
      const votes = [...current.votes, id];
      if (votes.length >= MAJORITY) {
        clearVoteTimers();
        return { kind: "paused", at: elapsedRef.current };
      }
      return { kind: "voting", votes };
    });
  }

  function requestPause() {
    clearVoteTimers();
    setPhase({ kind: "voting", votes: ["voce"] });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    voteTimers.current = VOTE_ORDER.map(({ id, after }) => window.setTimeout(() => castVote(id), reduce ? 0 : after));
  }

  function cancelVote() {
    clearVoteTimers();
    setPhase({ kind: "playing" });
  }

  function resume() {
    setPhase({ kind: "playing" });
  }

  const votes = phase.kind === "voting" ? phase.votes : phase.kind === "paused" ? PEOPLE.filter((p) => p.id !== "beto").map((p) => p.id) : [];
  const shown = phase.kind === "paused" ? phase.at : elapsed;
  const status = phase.kind === "voting"
    ? `${phase.votes.length} de ${PEOPLE.length} votaram para pausar. Pausa com ${MAJORITY}.`
    : phase.kind === "paused"
      ? `Pausado para todos em ${timecode(phase.at)}`
      : speaker ? `${PEOPLE.find((p) => p.id === speaker)?.name} está falando` : "Ninguém falando agora";

  return (
    <section aria-label="Demonstração com dados fictícios" className="rounded-2xl border border-stone-200 bg-white p-3 shadow-[0_1px_2px_color-mix(in_oklab,var(--color-stone-900)_5%,transparent),0_24px_48px_-24px_color-mix(in_oklab,var(--color-stone-900)_25%,transparent)] sm:p-4 dark:border-stone-700 dark:bg-stone-800 dark:shadow-none">
      <p className="px-1 pb-3 text-sm text-stone-500 dark:text-stone-400">Demonstração com dados fictícios</p>

      {/* O vídeo: um quadro abstrato desenhado com os tokens, sem filme de verdade. Escuro nos dois temas (é tela). */}
      <div className="relative overflow-hidden rounded-xl bg-stone-950">
        <svg viewBox="0 0 320 180" className={`block aspect-video w-full transition-[filter,opacity] duration-300 ease-out ${playing ? "" : "opacity-60 saturate-50"}`} aria-hidden="true">
          <rect width="320" height="180" fill="var(--color-brand-950)" />
          <circle cx="236" cy="52" r="16" fill="var(--color-brand-200)" opacity=".85" />
          <path d="M0 128 C60 98 110 104 160 120 S260 140 320 112 V180 H0Z" fill="var(--color-brand-800)" />
          <path d="M0 148 C70 132 130 138 190 150 S280 162 320 146 V180 H0Z" fill="var(--color-brand-900)" />
          <path d="M120 150 l6 -22 l6 22 Z M134 152 l5 -16 l5 16Z" fill="var(--color-brand-950)" />
        </svg>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-linear-to-t from-black/70 via-black/35 to-transparent px-3 pb-2.5 pt-8 text-xs text-white">
          {playing ? <RiPlayFill className="h-4 w-4 shrink-0" aria-hidden /> : <RiPauseFill className="h-4 w-4 shrink-0" aria-hidden />}
          <span className="tabular-nums">{timecode(shown)}</span>
          <span className="relative h-1 flex-1 overflow-hidden rounded-full bg-white/25">
            <span className="absolute inset-0 origin-left rounded-full bg-white transition-transform duration-1000 ease-linear" style={{ transform: `scaleX(${shown / DURATION})` }} />
          </span>
          <span className="tabular-nums text-white/70">{timecode(DURATION)}</span>
        </div>
        <p className="absolute left-3 top-2.5 text-xs font-medium text-white/80">Travessia, episódio 3</p>
      </div>

      {/* Quem está na sala de voz + a ação. */}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 px-1">
        <ul className="flex items-center gap-3" aria-label="Na sala de voz">
          {PEOPLE.map((person) => {
            const voted = votes.includes(person.id);
            const speaking = speaker === person.id;
            return (
              <li key={person.id} className="flex flex-col items-center gap-1">
                <span className="relative">
                  <span className={`grid h-10 w-10 place-items-center rounded-full text-sm font-bold ${person.accent}`} aria-hidden="true">{person.name[0]}</span>
                  <i className={`pointer-events-none absolute -inset-1 rounded-full border-2 border-brand-500 transition-opacity duration-160 ease-out dark:border-brand-400 ${speaking ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
                  {person.id === "voce" && !micOn && <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-danger-600 text-white ring-2 ring-white dark:ring-stone-800" aria-hidden="true"><RiMicOffFill className="h-3 w-3" /></span>}
                  {voted && (
                    <span className="absolute -right-1 -top-1 grid h-5 w-5 animate-menu-in place-items-center rounded-full bg-brand-600 text-white ring-2 ring-white dark:ring-stone-800" aria-hidden="true">
                      <svg viewBox="0 0 12 12" className="h-3 w-3"><path d="M2.5 6.2 5 8.6 9.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="demo-check" /></svg>
                    </span>
                  )}
                </span>
                <span className="text-xs text-stone-600 dark:text-stone-300">{person.name}{voted ? <span className="sr-only">, votou para pausar</span> : null}</span>
              </li>
            );
          })}
        </ul>

        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => setMicOn((on) => !on)} aria-pressed={!micOn} aria-label={micOn ? "Desligar seu microfone" : "Ligar seu microfone"} className={`grid h-11 w-11 place-items-center rounded-lg transition-[background-color,color,transform] duration-100 ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${micOn ? "bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-700 dark:text-stone-100 dark:hover:bg-stone-600" : "bg-danger-50 text-danger-700 hover:bg-danger-100 dark:bg-danger-950/60 dark:text-danger-300"}`}>
            {micOn ? <RiMicFill className="h-5 w-5" aria-hidden /> : <RiMicOffFill className="h-5 w-5" aria-hidden />}
          </button>
          {phase.kind === "playing" && <DemoButton onClick={requestPause}><RiPauseFill className="h-5 w-5" aria-hidden />Pedir pausa</DemoButton>}
          {phase.kind === "voting" && <DemoButton secondary onClick={cancelVote}>Cancelar votação</DemoButton>}
          {phase.kind === "paused" && <DemoButton onClick={resume}><RiPlayFill className="h-5 w-5" aria-hidden />Retomar</DemoButton>}
        </div>
      </div>

      {/* Linha de estado: o que a sala está vendo agora. É aqui que mora o fim do pico. */}
      <p className="mt-3 flex min-h-6 items-center gap-2 px-1 text-sm" role="status" aria-live={phase.kind === "playing" ? "off" : "polite"}>
        {phase.kind === "paused" && (
          <svg viewBox="0 0 20 20" className="h-5 w-5 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true">
            <circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.6" pathLength={1} className="demo-ring" />
            <path d="M6.2 10.4 8.8 13 13.8 7.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="demo-check demo-check-late" />
          </svg>
        )}
        <span key={phase.kind} className={`tabular-nums ${phase.kind === "paused" ? "font-semibold text-stone-900 dark:text-stone-50" : "text-stone-600 dark:text-stone-300"}`}>{status}</span>
      </p>

      <ol className="mt-3 grid gap-1.5 border-t border-stone-200 px-1 pt-3 text-sm dark:border-stone-700" aria-label="Chat da sala">
        <li><b className="font-semibold">Beto</b> <span className="text-stone-600 dark:text-stone-300">alguém lembra o nome do barqueiro?</span></li>
        <li><b className="font-semibold">Ana</b> <span className="text-stone-600 dark:text-stone-300">Teodoro. Aparece no primeiro episódio</span></li>
        {phase.kind === "paused" && <li className="animate-menu-in origin-left text-stone-500 dark:text-stone-400">A sala pausou o vídeo em <span className="tabular-nums">{timecode(phase.at)}</span>.</li>}
      </ol>
    </section>
  );
}

function DemoButton({ children, onClick, secondary = false }: { children: React.ReactNode; onClick(): void; secondary?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`inline-flex h-11 select-none items-center gap-2 whitespace-nowrap rounded-lg px-4 text-base font-semibold transition-[background-color,transform] duration-100 ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${secondary ? "bg-stone-100 text-stone-800 hover:bg-stone-200 dark:bg-stone-700 dark:text-stone-100 dark:hover:bg-stone-600" : "bg-brand-600 text-white hover:bg-brand-700"}`}>
      {children}
    </button>
  );
}

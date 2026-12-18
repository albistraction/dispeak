"use client";

import { useSyncExternalStore } from "react";
import { formatCallElapsed } from "./voice-roster";

// Um ÚNICO setInterval de 1s para todos os cronômetros de chamada da tela
// (um por sala ocupada + o da ligação privada): liga com o primeiro
// cronômetro montado e desliga quando o último desmonta — sem sala ocupada
// visível, nenhum timer roda. Só os <CallTimer> re-renderizam a cada segundo,
// nunca a casca inteira do workspace.
const callClockListeners = new Set<() => void>();
let callClockInterval: number | null = null;

function subscribeCallClock(listener: () => void) {
  callClockListeners.add(listener);
  if (callClockInterval === null) callClockInterval = window.setInterval(() => { for (const notify of callClockListeners) notify(); }, 1000);
  return () => {
    callClockListeners.delete(listener);
    if (callClockListeners.size === 0 && callClockInterval !== null) { window.clearInterval(callClockInterval); callClockInterval = null; }
  };
}

// Resolução de segundo: o snapshot só muda quando o segundo vira, então o
// React não re-renderiza à toa entre um tique e outro.
const currentSecond = () => Math.floor(Date.now() / 1000);
const serverSecond = () => 0;

/** Tempo DA CHAMADA (desde `startedAt`, igual para todos), em mono pequeno na cor de "conectado". */
export function CallTimer({ startedAt, className = "" }: { startedAt: number; className?: string }) {
  const second = useSyncExternalStore(subscribeCallClock, currentSecond, serverSecond);
  const label = second ? formatCallElapsed(second * 1000 - startedAt) : "";
  return <time className={`shrink-0 text-xs font-medium tabular-nums text-brand-600 dark:text-brand-300 ${className}`} dateTime={new Date(startedAt).toISOString()} title="Tempo da chamada" aria-label={`Chamada em andamento há ${label}`}>{label}</time>;
}

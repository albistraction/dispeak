"use client";

import { useEffect, useState, type RefObject } from "react";
import { RiLoader4Fill, RiWindow2Fill } from "@remixicon/react";
import { streamMinimizedMessage, streamStallMessage, streamStallPhase, type StreamStallPhase } from "./stream-health";

const STALL_CHECK_MS = 250;

/** Fase do vídeo de uma transmissão remota pelo requestVideoFrameCallback: sem quadro novo por mais de 1,5 s = "loading" (a captura parada do navegador manda 1 quadro/s), por mais de 4 s = "stalled".
 *  Só mede com `stream` (assistindo), aba visível e vídeo tocando; sem requestVideoFrameCallback fica sempre "playing". O estado muda só na troca de fase. */
function useVideoStall(videoRef: RefObject<HTMLVideoElement | null>, stream: MediaStream | null): StreamStallPhase {
  // A fase vale para o stream em que foi medida: trocar de transmissão volta a "playing" sem setState no efeito.
  const [measured, setMeasured] = useState<{ stream: MediaStream | null; phase: StreamStallPhase }>({ stream: null, phase: "playing" });
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream || !("requestVideoFrameCallback" in video)) return;
    let active = true;
    let current: StreamStallPhase | null = null;
    let lastFrameAt = performance.now();
    let handle = 0;
    const show = (next: StreamStallPhase) => { if (next !== current) { current = next; setMeasured({ stream, phase: next }); } };
    const onFrame = () => { if (!active) return; lastFrameAt = performance.now(); show("playing"); handle = video.requestVideoFrameCallback(onFrame); };
    handle = video.requestVideoFrameCallback(onFrame);
    const check = () => {
      // pausado ou aba oculta: o navegador não pinta quadro, e isso não é a transmissão travando
      if (video.paused || document.hidden) { lastFrameAt = performance.now(); show("playing"); return; }
      show(streamStallPhase(performance.now() - lastFrameAt));
    };
    const interval = window.setInterval(check, STALL_CHECK_MS);
    return () => { active = false; window.clearInterval(interval); video.cancelVideoFrameCallback(handle); };
  }, [videoRef, stream]);
  return stream && measured.stream === stream ? measured.phase : "playing";
}

/** Por cima do vídeo de uma transmissão remota (tile da grade e tela em foco): carregando quando falta quadro e, depois de ~4 s, "A transmissão travou — aguardando imagem de {nome}".
 *  Superfície de vídeo: escura nos dois temas, como o palco da chamada. O giro só com motion-safe; com movimento reduzido aparece o texto "Carregando…". */
export function StreamStallIndicator({ videoRef, stream, displayName, sourceMinimized = false, compact = false }: { videoRef: RefObject<HTMLVideoElement | null>; stream: MediaStream | null; displayName: string; sourceMinimized?: boolean; compact?: boolean }) {
  const phase = useVideoStall(videoRef, stream);
  // Janela minimizada no app desktop: o motivo é conhecido, então aviso parado em vez de girar "carregando" sem fim.
  if (stream && sourceMinimized) return <div className="stream-stall pointer-events-none absolute inset-0 grid place-items-center bg-black/50 p-3" data-phase="minimized" role="status" aria-live="polite">
    <div className={`grid max-w-[min(22rem,100%)] justify-items-center text-center ${compact ? "gap-1.5" : "gap-2.5"}`}>
      <span className={`grid place-items-center rounded-full bg-black/60 text-brand-300 ${compact ? "h-8 w-8" : "h-12 w-12"}`} aria-hidden="true"><RiWindow2Fill className={compact ? "h-5 w-5" : "h-7 w-7"} /></span>
      <p className={`rounded-md bg-black/60 font-medium text-stone-100 ${compact ? "line-clamp-2 px-2 py-0.5 text-[11px] leading-4" : "px-3 py-1.5 text-sm"}`}>{streamMinimizedMessage(displayName)}</p>
      {!compact && <p className="rounded-md bg-black/60 px-3 py-1 text-xs text-stone-300">A imagem volta quando a janela for restaurada.</p>}
    </div>
  </div>;
  if (phase === "playing") return null;
  const stalled = phase === "stalled";
  return <div className={`stream-stall pointer-events-none absolute inset-0 grid place-items-center p-3 ${stalled ? "bg-black/50" : "bg-black/20"}`} data-phase={phase} role={stalled ? "status" : undefined} aria-live={stalled ? "polite" : undefined}>
    <div className={`grid max-w-[min(22rem,100%)] justify-items-center text-center ${compact ? "gap-1.5" : "gap-2.5"}`}>
      <span className={`grid place-items-center rounded-full bg-black/60 text-brand-300 ${compact ? "h-8 w-8" : "h-12 w-12"}`} aria-hidden="true"><RiLoader4Fill className={`${compact ? "h-5 w-5" : "h-7 w-7"} motion-safe:animate-spin`} /></span>
      {stalled ? <p className={`rounded-md bg-black/60 font-medium text-stone-100 ${compact ? "line-clamp-2 px-2 py-0.5 text-[11px] leading-4" : "px-3 py-1.5 text-sm"}`}>{streamStallMessage(displayName)}</p>
        : <span className={`sr-only rounded-md bg-black/60 font-medium text-stone-100 motion-reduce:not-sr-only ${compact ? "px-2 py-0.5 text-[11px] leading-4" : "px-3 py-1.5 text-sm"}`}>Carregando…</span>}
    </div>
  </div>;
}

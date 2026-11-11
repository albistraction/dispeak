"use client";

import { useRef, useState } from "react";
import type { SyntheticEvent } from "react";

export type ImageAnimation = "always" | "hover" | "never";

/* Imagem que pode ficar parada (Configurações → Acessibilidade: GIFs e figurinhas). Parada, mostra o primeiro quadro
   desenhado num <canvas> por cima da própria <img> (que continua no lugar para dar o tamanho); "hover" volta a animar
   enquanto o ponteiro ou o foco estiverem sobre ela. Desenhar uma imagem de outra origem só "suja" o canvas para
   leitura, o que não acontece aqui. Até o primeiro quadro ser desenhado (carregando), vale a <img> normal. */
export function AnimatedImage({ src, alt, animation, badge, className = "", loading }: { src: string; alt: string; animation: ImageAnimation; badge?: string; className?: string; loading?: "lazy" | "eager" }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [frameReady, setFrameReady] = useState(false);
  const [hovered, setHovered] = useState(false);
  if (animation === "always") return <img className={className} src={src} alt={alt} loading={loading} />;
  const playing = animation === "hover" && hovered;
  function drawFirstFrame(event: SyntheticEvent<HTMLImageElement>) {
    const image = event.currentTarget, canvas = canvasRef.current;
    if (!canvas || !image.naturalWidth) return;
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    try { canvas.getContext("2d")?.drawImage(image, 0, 0); setFrameReady(true); } catch { /* sem contexto 2D: segue animando, como antes */ setFrameReady(false); }
  }
  return <span className="relative inline-block max-w-full align-top" onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)} onFocus={() => setHovered(true)} onBlur={() => setHovered(false)}>
    <img className={`${className} ${playing || !frameReady ? "" : "invisible"}`} src={src} alt={alt} loading={loading} onLoad={drawFirstFrame} />
    <canvas ref={canvasRef} className={`${className} pointer-events-none absolute inset-0 h-full w-full ${playing || !frameReady ? "hidden" : ""}`} aria-hidden="true" />
    {badge && !playing && frameReady && <b className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-stone-950/70 px-1 text-[10px]/4 font-semibold tracking-wide text-white" aria-hidden="true">{badge}</b>}
  </span>;
}

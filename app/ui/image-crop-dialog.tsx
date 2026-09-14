"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { RiCropFill, RiRefreshLine } from "@remixicon/react";
import { Button } from "./button";
import { Dialog } from "./dialog";

type CropKind = "avatar" | "profile-banner" | "server-banner";

const OUTPUT_SIZE: Record<CropKind, { width: number; height: number }> = {
  avatar: { width: 768, height: 768 },
  "profile-banner": { width: 1200, height: 400 },
  "server-banner": { width: 1200, height: 300 },
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function paintCrop(canvas: HTMLCanvasElement, image: HTMLImageElement, zoom: number, positionX: number, positionY: number, size: { width: number; height: number }) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const baseScale = Math.max(size.width / image.naturalWidth, size.height / image.naturalHeight);
  const scale = baseScale * zoom;
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  const overflowX = Math.max(0, drawWidth - size.width);
  const overflowY = Math.max(0, drawHeight - size.height);
  const drawX = (size.width - drawWidth) / 2 + positionX * overflowX / 2;
  const drawY = (size.height - drawHeight) / 2 + positionY * overflowY / 2;

  context.clearRect(0, 0, size.width, size.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, drawX, drawY, drawWidth, drawHeight);
}

export function ImageCropDialog({ file, kind, onCancel, onConfirm }: { file: File; kind: CropKind; onCancel(): void; onConfirm(file: File): void | Promise<void> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; positionX: number; positionY: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [positionX, setPositionX] = useState(0);
  const [positionY, setPositionY] = useState(0);
  const [ready, setReady] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState("");
  const size = OUTPUT_SIZE[kind];
  const roundPreview = kind === "avatar";

  useEffect(() => {
    const source = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { imageRef.current = image; setReady(true); };
    image.onerror = () => setLoadError("Não foi possível abrir esta imagem.");
    image.src = source;
    return () => { imageRef.current = null; URL.revokeObjectURL(source); };
  }, [file]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image || !ready) return;
    paintCrop(canvas, image, zoom, positionX, positionY, size);
  }, [positionX, positionY, ready, size, zoom]);

  function resetCrop() {
    setZoom(1);
    setPositionX(0);
    setPositionY(0);
  }

  function startDrag(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!ready) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, positionX, positionY };
  }

  function moveDrag(event: ReactPointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    setPositionX(clamp(drag.positionX + (event.clientX - drag.x) / Math.max(1, bounds.width) * 2, -1, 1));
    setPositionY(clamp(drag.positionY + (event.clientY - drag.y) / Math.max(1, bounds.height) * 2, -1, 1));
  }

  async function applyCrop() {
    const canvas = canvasRef.current;
    if (!canvas || !ready || exporting) return;
    setExporting(true);
    const outputType = file.type === "image/png" ? "image/png" : "image/webp";
    const extension = outputType === "image/png" ? "png" : "webp";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "imagem";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outputType, outputType === "image/webp" ? 0.9 : undefined));
    if (!blob) { setLoadError("Não foi possível preparar a imagem."); setExporting(false); return; }
    await onConfirm(new File([blob], `${baseName}-concord.${extension}`, { type: outputType }));
  }

  return <Dialog open onClose={onCancel} closeDisabled={exporting} title={roundPreview ? "Enquadrar foto" : "Enquadrar capa"} className="max-w-xl">
    <div className="grid gap-4 p-5">
      <header className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><RiCropFill className="h-5 w-5" /></span>
        <span><b className="block text-sm">Ajuste antes de publicar</b><small className="text-xs text-stone-500 dark:text-stone-400">Arraste a imagem para reposicionar e use o zoom para definir o recorte.</small></span>
      </header>
      <div className={`mx-auto w-full overflow-hidden border border-stone-300 bg-stone-950 shadow-inner dark:border-stone-700 ${roundPreview ? "max-w-72 rounded-full" : "rounded-xl"}`} style={{ aspectRatio: `${size.width} / ${size.height}` }}>
        <canvas ref={canvasRef} width={size.width} height={size.height} className={`h-full w-full touch-none object-cover ${ready ? "cursor-grab active:cursor-grabbing" : "opacity-40"}`} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} aria-label="Prévia do enquadramento" />
      </div>
      {!ready && !loadError && <p className="text-center text-xs text-stone-400">Preparando imagem…</p>}
      {loadError && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">{loadError}</p>}
      <section className="grid gap-3 rounded-xl bg-stone-100 p-3.5 dark:bg-white/5" aria-label="Controles de enquadramento">
        <div className="grid gap-1.5 text-xs font-medium text-stone-600 dark:text-stone-300"><span className="flex justify-between"><label htmlFor="image-crop-zoom">Zoom</label><b>{Math.round(zoom * 100)}%</b></span><input id="image-crop-zoom" className="range-slider w-full text-brand-500" type="range" min={100} max={300} value={Math.round(zoom * 100)} onChange={(event) => setZoom(Number(event.target.value) / 100)} /></div>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-[11px] text-stone-500 dark:text-stone-400">Horizontal<input className="range-slider w-full text-brand-500" type="range" min={-100} max={100} value={Math.round(positionX * 100)} onChange={(event) => setPositionX(Number(event.target.value) / 100)} /></label>
          <label className="grid gap-1 text-[11px] text-stone-500 dark:text-stone-400">Vertical<input className="range-slider w-full text-brand-500" type="range" min={-100} max={100} value={Math.round(positionY * 100)} onChange={(event) => setPositionY(Number(event.target.value) / 100)} /></label>
        </div>
        {file.type === "image/gif" && <small className="text-amber-700 dark:text-amber-300">O recorte usa o primeiro quadro do GIF.</small>}
      </section>
      <footer className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button className="w-full sm:w-auto" size="sm" variant="ghost" onClick={resetCrop} disabled={!ready || exporting}><RiRefreshLine className="h-4 w-4" /> Restaurar</Button>
        <span className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto"><Button onClick={onCancel} disabled={exporting}>Cancelar</Button><Button variant="primary" onClick={() => void applyCrop()} disabled={!ready || exporting}>{exporting ? "Preparando…" : "Aplicar enquadramento"}</Button></span>
      </footer>
    </div>
  </Dialog>;
}

export type { CropKind };

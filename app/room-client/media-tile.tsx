import { useEffect, useRef } from "react";
import { RiCastFill, RiVideoOnFill } from "@remixicon/react";

export function MediaTile({ stream, label, kind, selected, onSelect, className = "w-36" }: { stream: MediaStream; label: string; kind: "screen" | "camera"; selected: boolean; onSelect(): void; className?: string }) {
  const previewRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    preview.srcObject = stream;
    void preview.play().catch(() => undefined);
    return () => { if (preview.srcObject === stream) preview.srcObject = null; };
  }, [stream]);
  return <button type="button" className={`relative aspect-video shrink-0 overflow-hidden rounded-lg border ${className} ${selected ? "border-brand-400 ring-2 ring-brand-400/40" : "border-stone-700"}`} onClick={onSelect}><video className="h-full w-full bg-black object-contain" ref={previewRef} autoPlay playsInline muted /><span className="absolute inset-x-0 bottom-0 flex items-center gap-1 truncate bg-black/70 px-1.5 py-1 text-[10px] text-white">{kind === "screen" ? <RiCastFill className="h-3 w-3 shrink-0" /> : <RiVideoOnFill className="h-3 w-3 shrink-0" />} {label}</span></button>;
}

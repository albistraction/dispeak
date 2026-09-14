import { RiPlayFill } from "@remixicon/react";

export function SourceTile({ label, selected, onSelect, className = "w-36" }: { label: string; selected: boolean; onSelect(): void; className?: string }) {
  return <button type="button" className={`grid aspect-video shrink-0 place-items-center gap-1 rounded-lg border bg-stone-900 text-stone-200 ${className} ${selected ? "border-brand-400 ring-2 ring-brand-400/40" : "border-stone-700"}`} onClick={onSelect}><span className="grid h-8 w-8 place-items-center rounded-full border border-stone-600 text-sm"><RiPlayFill className="h-3.5 w-3.5" /></span><span className="max-w-full truncate px-2 text-[10px]">◆ {label}</span></button>;
}

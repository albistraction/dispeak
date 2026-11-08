import { CallTile } from "./call-grid";

/** Miniatura de uma transmissão fora da grade (seletor "Ao vivo") — o mesmo quadradinho da grade da chamada. */
export function MediaTile({ stream, label, kind, selected, onSelect, className = "w-36" }: { stream: MediaStream; label: string; kind: "screen" | "camera"; selected: boolean; onSelect(): void; className?: string }) {
  return <CallTile tile={{ kind: "stream", id: stream.id, focusId: stream.id, source: { id: stream.id, userId: "", displayName: label, kind, stream, local: false } }} selected={selected} onSelect={() => onSelect()} avatarSize="md" className={`shrink-0 ${className}`} />;
}

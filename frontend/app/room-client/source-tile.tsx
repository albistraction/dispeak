import { CallTile } from "./call-grid";

/** Miniatura da sessão sincronizada fora da grade (seletor "Ao vivo") — o mesmo quadradinho da grade da chamada. */
export function SourceTile({ label, selected, onSelect, className = "w-36" }: { label: string; selected: boolean; onSelect(): void; className?: string }) {
  return <CallTile tile={{ kind: "sync", id: "sync", focusId: "sync", title: label }} selected={selected} onSelect={() => onSelect()} avatarSize="md" className={`shrink-0 ${className}`} />;
}

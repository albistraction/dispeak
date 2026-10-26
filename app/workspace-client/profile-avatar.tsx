import type { ReactNode } from "react";
import { profileMediaUrl } from "./media-cdn";
import type { PresenceStatus } from "./types";

export function ProfileAvatar({ name, url, accent, className = "" }: { name: string; url?: string | null; accent?: string; className?: string }) {
  return (
    <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-[11px] font-semibold text-white ${className}`} style={{ background: accent || "#68806e" }}>
      {url ? <img className="h-full w-full object-cover" src={profileMediaUrl(url)} alt="" /> : <span>{name.slice(0, 2).toUpperCase()}</span>}
    </span>
  );
}

export const PRESENCE_DOT_CLASS: Record<PresenceStatus, string> = { online: "bg-brand-500", away: "bg-amber-500", busy: "bg-red-500", do_not_disturb: "bg-red-600", invisible: "bg-stone-400" };

export function PresenceRing({ status, children, dotClassName = "" }: { status: PresenceStatus; children: ReactNode; dotClassName?: string }) {
  return <span className="relative inline-flex shrink-0">{children}<i className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-stone-900 ${PRESENCE_DOT_CLASS[status]} ${dotClassName}`} aria-hidden="true" /></span>;
}

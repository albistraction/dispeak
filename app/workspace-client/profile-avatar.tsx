import type { ReactNode } from "react";
import { profileMediaUrl } from "./media-cdn";
import type { PresenceStatus } from "./types";

/* tamanho só pela prop: h-8 somado ao h-9 padrão perdia para o 36 no CSS gerado */
const PROFILE_AVATAR_SIZES = { xs: "h-6 w-6 text-[9px]", sm: "h-8 w-8 text-[10px]", md: "h-9 w-9 text-[11px]", lg: "h-12 w-12 text-sm", xl: "h-14 w-14 text-base", "2xl": "h-16 w-16 text-lg", "3xl": "h-20 w-20 text-2xl", "4xl": "h-[120px] w-[120px] text-4xl" } as const;

export function ProfileAvatar({ name, url, accent, size = "md", className = "" }: { name: string; url?: string | null; accent?: string; size?: keyof typeof PROFILE_AVATAR_SIZES; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white ${PROFILE_AVATAR_SIZES[size]} ${className}`} style={{ background: accent || "#68806e" }}>
      {url ? <img className="h-full w-full object-cover" src={profileMediaUrl(url)} alt="" /> : <span>{name.slice(0, 2).toUpperCase()}</span>}
    </span>
  );
}

export const PRESENCE_DOT_CLASS: Record<PresenceStatus, string> = { online: "bg-brand-500", away: "bg-amber-500", busy: "bg-red-500", do_not_disturb: "bg-red-600", invisible: "bg-stone-400" };

export function PresenceRing({ status, children, dotClassName = "" }: { status: PresenceStatus; children: ReactNode; dotClassName?: string }) {
  return <span className="relative inline-flex shrink-0">{children}<i className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-stone-900 ${PRESENCE_DOT_CLASS[status]} ${dotClassName}`} aria-hidden="true" /></span>;
}

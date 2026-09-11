"use client";

const SIZES = { xs: "h-6 w-6 text-[9px]", sm: "h-8 w-8 text-[10px]", md: "h-10 w-10 text-xs", lg: "h-14 w-14 text-base", xl: "h-20 w-20 text-xl" } as const;

export function Avatar({ name, url, accent, size = "md", className = "" }: { name: string; url?: string | null; accent?: string; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white ring-2 ring-white/70 dark:ring-black/30 ${SIZES[size]} ${className}`}
      style={{ background: accent || "#68806e" }}
    >
      {url ? <img className="h-full w-full object-cover" src={url} alt="" /> : <span>{name.slice(0, 2).toUpperCase()}</span>}
    </span>
  );
}

const PRESENCE_DOT: Record<string, string> = { online: "bg-brand-500", away: "bg-amber-500", busy: "bg-red-500", do_not_disturb: "bg-red-600", invisible: "bg-stone-400" };

export function PresenceAvatar({ status, ...props }: Parameters<typeof Avatar>[0] & { status: string }) {
  return (
    <span className="relative inline-flex shrink-0">
      <Avatar {...props} />
      <i className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white dark:ring-stone-900 ${PRESENCE_DOT[status] ?? "bg-stone-400"}`} aria-hidden="true" />
    </span>
  );
}

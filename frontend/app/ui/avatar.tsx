"use client";

import { Avatar as HeroAvatar, Badge as HeroBadge } from "@heroui/react";

/* Avatar da HeroUI (ADR 0008) com a régua de tamanhos do Dispeak (xs–xl) e a cor de destaque do perfil no fallback. */
const SIZES = { xs: "h-6 w-6 text-[9px]", sm: "h-8 w-8 text-[10px]", md: "h-10 w-10 text-xs", lg: "h-14 w-14 text-base", xl: "h-20 w-20 text-xl" } as const;
const HERO_SIZE = { xs: "sm", sm: "sm", md: "md", lg: "lg", xl: "lg" } as const;

export function Avatar({ name, url, accent, size = "md", className = "" }: { name: string; url?: string | null; accent?: string; size?: keyof typeof SIZES; className?: string }) {
  return (
    <HeroAvatar size={HERO_SIZE[size]} className={`shrink-0 font-semibold ${SIZES[size]} ${className}`}>
      {url && <HeroAvatar.Image className="h-full w-full object-cover" src={url} alt="" />}
      <HeroAvatar.Fallback className="text-white" style={{ background: accent || "var(--color-brand-500)" }}>{name.slice(0, 2).toUpperCase()}</HeroAvatar.Fallback>
    </HeroAvatar>
  );
}

const PRESENCE_COLOR = { online: "accent", away: "warning", busy: "danger", do_not_disturb: "danger", invisible: "default" } as const;

export function PresenceAvatar({ status, ...props }: Parameters<typeof Avatar>[0] & { status: string }) {
  return (
    <HeroBadge.Anchor className="relative inline-flex shrink-0">
      <Avatar {...props} />
      <HeroBadge color={PRESENCE_COLOR[status as keyof typeof PRESENCE_COLOR] ?? "default"} size="sm" placement="bottom-right" aria-hidden="true" />
    </HeroBadge.Anchor>
  );
}

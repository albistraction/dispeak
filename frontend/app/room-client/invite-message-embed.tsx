"use client";

import { useEffect, useState } from "react";
import { RiVolumeUpFill } from "@remixicon/react";
import { api } from "../api-client";
import { Skeleton } from "../ui";
import { initials } from "../ui/initials";
import type { InvitePreviewServer } from "../workspace-client";
import { displayedMediaUrl } from "./media-cdn";

/** Convite do próprio Concord embutido no corpo da mensagem (copiado pelo
 * botão no cabeçalho da sidebar, em workspace-client.tsx) — extrai token/canal do link pra mostrar um cartão de preview ao
 * vivo em vez de deixar o link cru. */
export function extractInviteLink(body: string): { url: string; token: string; channelId: string | null } | null {
  const match = body.match(/(https?:\/\/\S*#invite=([A-Za-z0-9_-]{8,})(?:&channel=([0-9a-fA-F-]{36}))?)/);
  return match ? { url: match[1], token: match[2], channelId: match[3] ?? null } : null;
}

export function InviteMessageEmbed({ url, token, channelId }: { url: string; token: string; channelId: string | null }) {
  // O resultado guarda o convite a que pertence: trocou token/canal, o cartão volta a "Carregando" sem zerar estado num efeito.
  const inviteKey = `${token}|${channelId ?? ""}`;
  const [loaded, setLoaded] = useState<{ key: string; preview: InvitePreviewServer | null } | null>(null);
  const current = loaded?.key === inviteKey ? loaded : null;
  const preview = current?.preview ?? null;
  const failed = Boolean(current && !current.preview);
  useEffect(() => {
    let cancelled = false;
    const query = channelId ? `?channel=${channelId}` : "";
    api<{ server: InvitePreviewServer }>(`/api/invites/${encodeURIComponent(token)}/preview${query}`, { cache: "no-store" })
      .then((result) => { if (!cancelled) setLoaded({ key: inviteKey, preview: result.server }); })
      .catch(() => { if (!cancelled) setLoaded({ key: inviteKey, preview: null }); });
    return () => { cancelled = true; };
  }, [token, channelId, inviteKey]);

  if (failed) return null;
  if (!preview) return <div className="my-1.5 flex max-w-[432px] items-center gap-3 rounded-lg border border-stone-200 p-3 dark:border-stone-700" aria-busy="true"><span className="sr-only">Carregando convite</span><Skeleton className="h-12 w-12 shrink-0" /><span className="grid flex-1 gap-2"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-3 w-20" /></span></div>;

  const voiceChannel = preview.channel;
  return (
    <div className="my-1.5 grid max-w-sm gap-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 dark:border-stone-700 dark:bg-white/5">
      <div className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-500 text-xs font-semibold text-white">{preview.iconUrl ? <img className="h-full w-full object-cover" src={displayedMediaUrl(preview.iconUrl)} alt="" /> : <span>{initials(preview.name)}</span>}</span>
        <span className="min-w-0"><b className="block truncate text-sm">{preview.name}</b><small className="block truncate text-xs text-stone-500 dark:text-stone-400">{preview.description || `${preview.memberCount} membro${preview.memberCount === 1 ? "" : "s"}`}</small></span>
      </div>
      {voiceChannel ? <div className="grid gap-1.5">
        <div className="flex items-center gap-2 text-sm"><RiVolumeUpFill className="h-4 w-4" /><b>{voiceChannel.name}</b></div>
        <p className="text-xs text-stone-500 dark:text-stone-400">{voiceChannel.voiceMembers.length === 0 ? "Ninguém está em voz" : voiceChannel.voiceMembers.join(", ")}</p>
        <button type="button" className="flex items-center justify-center gap-2 rounded-lg bg-brand-500 py-2 text-xs font-semibold text-white hover:bg-brand-600" onClick={() => { window.location.href = url; }}><RiVolumeUpFill className="h-3.5 w-3.5" /> Entrar na chamada de voz</button>
      </div> : <button type="button" className="rounded-lg bg-brand-500 py-2 text-xs font-semibold text-white hover:bg-brand-600" onClick={() => { window.location.href = url; }}>Entrar</button>}
    </div>
  );
}

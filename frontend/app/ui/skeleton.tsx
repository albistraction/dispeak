"use client";

import { useEffect, useState, type ReactNode } from "react";

/* Esqueletos de carregamento. Só tokens stone-*: o claro usa stone-200, o escuro stone-700 (escala já sobrescrita
   em [data-theme="dark"]). O brilho que passa devagar vem de .skeleton em globals.css e some com movimento reduzido.
   Larguras variam por índice (listas fixas), nunca por Math.random: servidor e hidratação geram o mesmo markup. */

const BLOCK = "skeleton rounded-md bg-stone-200 dark:bg-stone-700";

/** Peça solta: bloco, linha (`h-3 w-32`) ou círculo (`circle`). Sempre aria-hidden. */
export function Skeleton({ className = "", circle = false }: { className?: string; circle?: boolean }) {
  return <span className={`inline-block ${BLOCK} ${circle ? "!rounded-full" : ""} ${className}`} aria-hidden="true" />;
}

/** Contêiner de um esqueleto: aria-busy e um rótulo só para leitores de tela; as peças ficam ocultas. */
export function SkeletonRegion({ label, className = "", as: Tag = "div", children }: { label: string; className?: string; as?: "div" | "ul" | "section"; children: ReactNode }) {
  return <Tag className={className} aria-busy="true">{label && <span className="sr-only">{label}</span>}{children}</Tag>;
}

/** true só depois de `delay` ms com `active` ligado; carregamento rápido não pisca esqueleto. Desligar zera. */
export function useDelayedFlag(active: boolean, delay = 150): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setElapsed(true), delay);
    return () => { window.clearTimeout(timer); setElapsed(false); };
  }, [active, delay]);
  return active && elapsed;
}

/** Mostra `children` (o esqueleto) só depois do atraso; antes disso, nada. Use no lugar da lista enquanto carrega. */
export function DeferredSkeleton({ delay = 150, children }: { delay?: number; children: ReactNode }) {
  return useDelayedFlag(true, delay) ? <>{children}</> : null;
}

const NAME_WIDTHS = ["w-24", "w-32", "w-20", "w-28", "w-36", "w-24"];
const LINE_WIDTHS: string[][] = [["w-[72%]"], ["w-[88%]", "w-[46%]"], ["w-[54%]"], ["w-[64%]", "w-[80%]"], ["w-[38%]"], ["w-[92%]", "w-[58%]", "w-[30%]"]];

/** Linhas de mensagem: avatar, nome e uma a três linhas de texto. */
export function MessageSkeleton({ rows = 6, label = "Carregando mensagens", className = "" }: { rows?: number; label?: string; className?: string }) {
  return (
    <SkeletonRegion label={label} className={`grid content-start gap-5 px-4 py-4 ${className}`}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex gap-4" aria-hidden="true">
          <Skeleton circle className="h-10 w-10 shrink-0" />
          <div className="grid min-w-0 flex-1 content-start gap-2 pt-0.5">
            <Skeleton className={`h-3.5 ${NAME_WIDTHS[index % NAME_WIDTHS.length]}`} />
            {LINE_WIDTHS[(index * 5 + 2) % LINE_WIDTHS.length].map((width, line) => <Skeleton key={line} className={`h-3 ${width}`} />)}
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}

const ROW_WIDTHS = ["w-28", "w-36", "w-24", "w-32", "w-20", "w-40"];
const SUB_WIDTHS = ["w-16", "w-24", "w-20", "w-14"];

/** Linhas de lista: avatar redondo (ou ícone quadrado) e nome, com subtítulo opcional. */
export function ListRowSkeleton({ rows = 5, label = "Carregando lista", avatar = "circle", subtitle = false, size = "md", className = "" }: { rows?: number; label?: string; avatar?: "circle" | "square" | "none"; subtitle?: boolean; size?: "sm" | "md"; className?: string }) {
  const box = size === "sm" ? "h-8 w-8" : "h-10 w-10";
  return (
    <SkeletonRegion label={label} className={`grid content-start gap-1 ${className}`}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={`flex items-center gap-3 px-2 ${subtitle ? "h-12" : "h-[42px]"}`} aria-hidden="true">
          {avatar !== "none" && <Skeleton circle={avatar === "circle"} className={`${box} shrink-0`} />}
          <span className="grid min-w-0 flex-1 gap-1.5">
            <Skeleton className={`h-3.5 ${ROW_WIDTHS[(index * 3 + 1) % ROW_WIDTHS.length]}`} />
            {subtitle && <Skeleton className={`h-3 ${SUB_WIDTHS[index % SUB_WIDTHS.length]}`} />}
          </span>
        </div>
      ))}
    </SkeletonRegion>
  );
}

/** Grade de peças (GIF, figurinha, catálogo, sons). `columns` é uma classe grid-cols-*; `tileClassName` define a proporção. */
export function TileGridSkeleton({ tiles = 12, columns = "grid-cols-3", tileClassName = "aspect-square", label = "Carregando", gap = "gap-2", className = "" }: { tiles?: number; columns?: string; tileClassName?: string; label?: string; gap?: string; className?: string }) {
  return (
    <SkeletonRegion label={label} className={`grid ${gap} ${columns} ${className}`}>
      {Array.from({ length: tiles }, (_, index) => <Skeleton key={index} className={`w-full ${tileClassName}`} />)}
    </SkeletonRegion>
  );
}

/** Lista de membros: títulos de grupo e linhas de 42px, como em MemberList. */
export function MemberListSkeleton({ label = "Carregando membros" }: { label?: string }) {
  const groups = [3, 5];
  return (
    <SkeletonRegion label={label}>
      {groups.map((count, group) => (
        <div key={group} aria-hidden="true">
          <div className="pb-2 pl-4 pr-2 pt-6"><Skeleton className="h-3 w-24" /></div>
          <div className="mx-2 grid">
            {Array.from({ length: count }, (_, index) => (
              <div key={index} className="flex h-[42px] items-center gap-3 px-2">
                <Skeleton circle className="h-8 w-8 shrink-0" />
                <Skeleton className={`h-3.5 ${ROW_WIDTHS[(index * 2 + group * 3) % ROW_WIDTHS.length]}`} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}

/** Lista de salas: duas categorias com ícone e nome. */
export function ChannelListSkeleton({ label = "Carregando salas" }: { label?: string }) {
  const groups = [4, 3];
  return (
    <SkeletonRegion label={label} className="px-2">
      {groups.map((count, group) => (
        <div key={group} className="pt-4" aria-hidden="true">
          <div className="px-1 pb-2"><Skeleton className="h-3 w-24" /></div>
          {Array.from({ length: count }, (_, index) => (
            <div key={index} className="flex h-8 items-center gap-2 px-2">
              <Skeleton className="h-4 w-4 shrink-0" />
              <Skeleton className={`h-3.5 ${ROW_WIDTHS[(index * 2 + group) % ROW_WIDTHS.length]}`} />
            </div>
          ))}
        </div>
      ))}
    </SkeletonRegion>
  );
}

/** Cartão de perfil: faixa, avatar, nome e algumas linhas. */
export function ProfileCardSkeleton({ label = "Carregando perfil" }: { label?: string }) {
  return (
    <SkeletonRegion label={label}>
      <div aria-hidden="true">
        <Skeleton className="h-[60px] w-full !rounded-none" />
        <div className="px-4 pb-4">
          <Skeleton circle className="-mt-10 h-[72px] w-[72px] border-[5px] border-white dark:border-stone-900" />
          <div className="mt-3 grid gap-2"><Skeleton className="h-4 w-36" /><Skeleton className="h-3 w-24" /></div>
          <div className="mt-4 grid gap-2 rounded-lg bg-stone-100 p-3 dark:bg-white/5"><Skeleton className="h-3 w-20" /><Skeleton className="h-3 w-[80%]" /><Skeleton className="h-3 w-[55%]" /></div>
        </div>
      </div>
    </SkeletonRegion>
  );
}

/** Casca do app inteira, para o boot: trilho de servidores, salas, chat, membros e o dock do usuário. */
export function ShellSkeleton({ label = "Consultando o servidor…" }: { label?: string }) {
  return (
    <div className="flex h-screen min-h-0 w-full overflow-hidden bg-stone-100 text-stone-900 dark:bg-stone-950 dark:text-stone-100" aria-busy="true">
      <span className="sr-only" role="status">{label}</span>
      <div className="flex min-h-0 w-full" aria-hidden="true">
        <div className="hidden w-[72px] shrink-0 flex-col items-center gap-2 bg-stone-200/70 py-3 sm:flex dark:bg-stone-950">
          <Skeleton circle className="h-12 w-12" />
          <span className="my-1 h-0.5 w-8 rounded bg-stone-300 dark:bg-stone-700" />
          {[0, 1, 2, 3].map((index) => <Skeleton key={index} circle className="h-12 w-12" />)}
        </div>
        <div className="relative hidden w-60 shrink-0 flex-col bg-stone-100 md:flex dark:bg-stone-900">
          <div className="flex h-[49px] shrink-0 items-center border-b border-stone-200 px-4 dark:border-stone-950/60"><Skeleton className="h-4 w-32" /></div>
          <ChannelListSkeleton label="" />
          <div className="absolute inset-x-2 bottom-2 flex h-[52px] items-center gap-2.5 rounded-lg border border-stone-300/80 bg-white px-2.5 dark:border-white/10 dark:bg-stone-800">
            <Skeleton circle className="h-8 w-8" /><Skeleton className="h-3.5 w-24" />
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col bg-white dark:bg-stone-800">
          <div className="flex h-[49px] shrink-0 items-center gap-2 border-b border-stone-200 px-4 dark:border-stone-950/60"><Skeleton className="h-5 w-5" /><Skeleton className="h-4 w-28" /></div>
          <div className="min-h-0 flex-1 overflow-hidden"><MessageSkeleton rows={7} label="" /></div>
          <div className="shrink-0 px-4 pb-6"><Skeleton className="h-11 w-full" /></div>
        </div>
        <div className="hidden w-60 shrink-0 flex-col border-l border-stone-200 bg-stone-100 lg:flex dark:border-stone-950/60 dark:bg-stone-900">
          <div className="flex h-[49px] shrink-0 items-center border-b border-stone-200 px-4 dark:border-stone-950/60"><Skeleton className="h-4 w-20" /></div>
          <MemberListSkeleton label="" />
        </div>
      </div>
    </div>
  );
}

/** Seletor de emojis ainda carregando (carga preguiçosa do pacote): grade de círculos. */
export function EmojiGridSkeleton({ label = "Carregando emojis" }: { label?: string }) {
  return <TileGridSkeleton label={label} columns="grid-cols-8" tiles={48} tileClassName="aspect-square !rounded-full" gap="gap-1.5" className="p-3" />;
}

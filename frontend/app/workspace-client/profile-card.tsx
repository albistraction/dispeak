"use client";

import type { ReactNode } from "react";
import { profileMediaUrl } from "./media-cdn";
import { PRESENCE_DOT_CLASS, ProfileAvatar } from "./profile-avatar";
import type { PresenceStatus } from "./types";

export const PRESENCE_LABELS: Record<PresenceStatus, string> = { online: "Disponível", away: "Ausente", busy: "Ocupado", do_not_disturb: "Não incomodar", invisible: "Offline" };

export type ProfileCardData = { displayName: string; username: string; bio?: string | null; avatarUrl?: string | null; bannerUrl?: string | null; accentColor?: string; presenceStatus: PresenceStatus; createdAt?: string };
type ProfileCardEditing = { onDisplayNameChange(value: string): void; onBioChange(value: string): void };

/* Mesma estrutura nos dois tamanhos — o popover que os outros abrem e a prévia ao vivo do editor de perfil (medido isolando só a imagem do banner).
   popover (geometria medida no miniperfil do Fluxer): moldura de 2,5 em volta de 300 de conteúdo (a moldura fica no popover), banner 105 dentro
   de um cabeçalho de 140, avatar 80 com anel de 3,2 no canto x=10 y=55 cruzando a borda do banner, conteúdo a 16 dos lados, gap 8, nome 20/24 peso 500, @usuário 14/18.
   preview: cartão de 400, banner 400x140 com raio 16 em cima, avatar 120 (anel de 9 = 138) com o canto em x=32 y=80, nome 24/32.
   Nos dois o conteúdo começa 16 abaixo do avatar (pt = topo + avatar + 16 − banner) e o ponto de status fica no canto inferior direito, proporcional (18 no 80, 26 no 120). */
const PROFILE_CARD_SIZES = {
  popover: { banner: "h-[105px]", avatarBox: "left-[10px] top-[55px]", avatar: "3xl", avatarRing: "ring-[3.2px]", dot: "bottom-0 right-0 h-[18px] w-[18px] ring-[3px]", body: "gap-2 px-4 pb-3 pt-[47px]", name: "text-xl/6 font-medium", handle: "text-sm/[18px]" },
  preview: { banner: "h-[140px] rounded-t-2xl", avatarBox: "left-[32px] top-[80px]", avatar: "4xl", avatarRing: "ring-[9px]", dot: "bottom-1 right-1 h-[26px] w-[26px] ring-[5px]", body: "gap-4 px-4 pb-6 pt-[76px]", name: "text-2xl/8 font-semibold", handle: "text-sm/[18px]" },
} as const;

const SECTION_LABEL = "text-xs/4 font-medium text-stone-500 dark:text-stone-400";
const SECTION_VALUE = "text-sm/[18px] text-stone-700 dark:text-stone-200";

export function formatMemberSince(createdAt?: string) {
  const date = createdAt ? new Date(createdAt) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" }) : "";
}

export function ProfileCard({ profile, size = "popover", editing, actions, extra }: { profile: ProfileCardData; size?: keyof typeof PROFILE_CARD_SIZES; editing?: ProfileCardEditing; actions?: ReactNode; /** seções a mais no fim do cartão (ex.: "Cargos" de um membro do servidor) */ extra?: ReactNode }) {
  const geometry = PROFILE_CARD_SIZES[size];
  const memberSince = formatMemberSince(profile.createdAt);
  return <article className="profile-card relative bg-white dark:bg-stone-900">
    <div className={`${geometry.banner} bg-cover bg-center`} style={{ backgroundColor: profile.accentColor ?? "#68806e", backgroundImage: profile.bannerUrl ? `linear-gradient(90deg,rgba(22,23,20,.22),rgba(22,23,20,.08)),url(${profileMediaUrl(profile.bannerUrl)})` : undefined }} />
    <span className={`absolute ${geometry.avatarBox} inline-flex rounded-full`}>
      <ProfileAvatar name={profile.displayName || "Você"} url={profile.avatarUrl} accent={profile.accentColor} size={geometry.avatar} className={`${geometry.avatarRing} ring-white dark:ring-stone-900`} />
      <i className={`absolute ${geometry.dot} rounded-full ring-white dark:ring-stone-900 ${PRESENCE_DOT_CLASS[profile.presenceStatus]}`} aria-hidden="true" />
    </span>
    <div className={`grid ${geometry.body}`}>
      <div className="grid gap-0.5">
        {editing
          ? <input className={`-mx-1 w-full min-w-0 rounded-md bg-transparent px-1 ${geometry.name} text-stone-900 outline-none hover:bg-stone-100 focus-visible:bg-stone-100 focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-stone-50 dark:hover:bg-white/5 dark:focus-visible:bg-white/5`} value={profile.displayName} minLength={2} maxLength={80} onChange={(event) => editing.onDisplayNameChange(event.target.value)} aria-label="Nome de exibição (editar na prévia)" placeholder="Seu nome" />
          : <h2 className={`${geometry.name} text-stone-900 dark:text-stone-50`}>{profile.displayName}</h2>}
        <small className={`${geometry.handle} text-stone-500 dark:text-stone-400`}>@{profile.username} · {PRESENCE_LABELS[profile.presenceStatus]}</small>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
      <section className="grid gap-1">
        <h3 className={SECTION_LABEL}>{editing ? "Sobre você" : "Sobre"}</h3>
        {editing
          ? <textarea className={`-mx-1 min-h-[54px] w-full resize-none rounded-md bg-transparent px-1 ${SECTION_VALUE} outline-none placeholder:text-stone-400 hover:bg-stone-100 focus-visible:bg-stone-100 focus-visible:ring-2 focus-visible:ring-brand-500 dark:placeholder:text-stone-500 dark:hover:bg-white/5 dark:focus-visible:bg-white/5`} rows={3} maxLength={280} value={profile.bio ?? ""} onChange={(event) => editing.onBioChange(event.target.value)} aria-label="Sobre você (editar na prévia)" placeholder="Conte um pouco sobre você — jogos, filmes, o que seus amigos devem saber." />
          : <p className={`whitespace-pre-wrap break-words ${SECTION_VALUE}`}>{profile.bio || "Sem apresentação por enquanto."}</p>}
      </section>
      {memberSince && <section className="grid gap-1"><h3 className={SECTION_LABEL}>Membro desde</h3><p className={SECTION_VALUE}>{memberSince}</p></section>}
      {extra}
    </div>
  </article>;
}

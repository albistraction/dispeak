import { Fragment } from "react";

/** `underlineLinks` (Configurações → Acessibilidade): desligado, o link só ganha sublinhado no hover. */
export function renderMessageBody(body: string, ownUsername: string, underlineLinks = true) {
  return body.split(/(@[a-z0-9][a-z0-9._-]{2,31}|https?:\/\/[^\s<]+)/gi).map((part, index) => {
    if (/^@[a-z0-9][a-z0-9._-]{2,31}$/i.test(part))
      return <mark className={`rounded px-1 font-medium not-italic ${part.slice(1).toLowerCase() === ownUsername.toLowerCase() ? "bg-brand-200 text-brand-900 dark:bg-brand-800 dark:text-brand-100" : "bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"}`} key={`${part}-${index}`}>{part}</mark>;
    if (/^https?:\/\//i.test(part))
      return <a className={`text-brand-600 hover:text-brand-700 hover:underline dark:text-brand-300 ${underlineLinks ? "underline" : ""}`} href={part} target="_blank" rel="noreferrer" key={`${part}-${index}`}>{part}</a>;
    return <Fragment key={`text-${index}`}>{part}</Fragment>;
  });
}

export function messageMentionsUsername(body: string, username: string) {
  return body.split(/[^a-z0-9._@-]+/i).some((part) => part.toLowerCase() === `@${username.toLowerCase()}`);
}

export function messageDayKey(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function formatMessageDay(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Data desconhecida";
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (messageDayKey(value) === messageDayKey(today.toISOString())) return "Hoje";
  if (messageDayKey(value) === messageDayKey(yesterday.toISOString())) return "Ontem";
  return date.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
}

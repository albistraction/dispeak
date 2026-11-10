"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { POPOUT_CLOSED_POLL_MS, popoutDocumentTitle } from "./stream-popout";

/** Prepara o about:blank aberto pela página: idioma, título, as mesmas folhas de estilo (link e <style>) e o tema
 *  (data-theme do <html>, acompanhado enquanto a janela existir). Devolve o contêiner do portal. */
function preparePopoutDocument(win: Window, title: string) {
  const doc = win.document;
  const source = document;
  doc.title = popoutDocumentTitle(title);
  doc.documentElement.lang = source.documentElement.lang || "pt-BR";
  // pode rodar duas vezes na mesma janela (StrictMode em desenvolvimento): estilos e contêiner entram uma vez só
  const existing = doc.body.querySelector<HTMLElement>("[data-dispeak-popout-root]");
  if (existing) return existing;
  for (const node of source.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')) {
    const copy = node.cloneNode(true) as HTMLElement;
    // about:blank herda a base da página, mas um href absoluto não depende disso
    if (node instanceof HTMLLinkElement) copy.setAttribute("href", node.href);
    doc.head.appendChild(copy);
  }
  doc.body.className = "m-0 h-screen overflow-hidden bg-stone-950 text-stone-100 antialiased";
  const container = doc.createElement("div");
  container.className = "h-full w-full";
  container.setAttribute("data-dispeak-popout-root", "");
  doc.body.replaceChildren(container);
  return container;
}

function copyTheme(win: Window) {
  const value = document.documentElement.getAttribute("data-theme");
  if (value === null) win.document.documentElement.removeAttribute("data-theme");
  else win.document.documentElement.setAttribute("data-theme", value);
}

function setPopoutTitle(win: Window, title: string) { if (!win.closed) win.document.title = popoutDocumentTitle(title); }

function openPopoutContainer(win: Window, title: string) {
  try { const container = preparePopoutDocument(win, title); copyTheme(win); return container; }
  catch { return null; }
}

/** Uma transmissão em outra janela (arrastável para outro monitor, tela cheia independente). A janela já vem aberta
 *  pelo clique (`window.open` precisa do gesto); aqui só se desenha nela por portal — o mesmo MediaStream, nenhum
 *  caminho novo de mídia. Fechar pela própria janela (X, Alt+F4) chama `onClosed`. Quem fecha a janela por código é o
 *  dono dela (room-client.tsx, `closeStreamPopout`), nunca a limpeza deste efeito — no StrictMode ele roda duas vezes. */
export function StreamPopoutWindow({ win, title, onClosed, children }: { win: Window; title: string; onClosed(): void; children: ReactNode }) {
  // a janela vale pela vida do componente (outra fonte = outra janela, com outra key)
  const [container] = useState(() => openPopoutContainer(win, title));
  const closed = useEffectEvent(() => onClosed());
  useEffect(() => {
    if (!container) { closed(); return; }
    let active = true;
    const themeObserver = new MutationObserver(() => { if (active && !win.closed) copyTheme(win); });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const finish = () => { if (!active) return; active = false; closed(); };
    win.addEventListener("pagehide", finish);
    // pagehide nem sempre chega quando a janela é fechada pelo sistema: confere `closed` também
    const poll = window.setInterval(() => { if (win.closed) finish(); }, POPOUT_CLOSED_POLL_MS);
    return () => {
      active = false;
      themeObserver.disconnect();
      window.clearInterval(poll);
      try { win.removeEventListener("pagehide", finish); } catch { /* janela já destruída */ }
    };
  }, [win, container]);
  useEffect(() => { setPopoutTitle(win, title); }, [win, title]);
  return container ? createPortal(children, container) : null;
}

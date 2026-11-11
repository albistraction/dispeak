"use client";

import { useEffect } from "react";
import { api } from "../api-client";
import { enterUrl, sessionHintCookie } from "./landing-route";

/* Tira o splash estático do layout quando a landing hidrata e confirma a sessão em silêncio: quem já estava logado antes
   do marcador `dispeak-session` existir vai direto para o app, sem clicar em Entrar. Backend fora do ar ou sem sessão:
   a landing continua como está. */
export function LandingMount() {
  useEffect(() => {
    document.getElementById("boot-splash")?.remove();
    let active = true;
    api("/api/auth/me")
      .then(() => {
        if (!active) return;
        document.cookie = sessionHintCookie(true);
        window.location.replace(enterUrl(window.location.hash));
      })
      .catch(() => { /* sem sessão ou sem backend: fica na landing */ });
    return () => { active = false; };
  }, []);
  return null;
}

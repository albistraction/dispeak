"use client";

import { RiDownloadFill, RiGlobalFill } from "@remixicon/react";
import { useEffect, useState } from "react";
import { api } from "../api-client";
import { DesktopDownloadDialog } from "../workspace-client/desktop-download-dialog";
import { desktopDownloadOptions, detectDesktopPlatform, type DesktopDownloadChoice } from "../workspace-client/desktop-version";
import { enterUrl } from "./landing-route";

const base = "inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-6 text-base font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";
const primary = `${base} bg-brand-500 text-white shadow-sm hover:bg-brand-600 active:bg-brand-700`;
const secondary = `${base} bg-stone-100 text-stone-800 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-100 dark:hover:bg-stone-700`;

/* Botões de entrada da landing: "Baixar o app" só aparece em Windows ou Linux com versão publicada no manifesto
   (o mesmo do botão da barra de servidores); sem ele, "Abrir no navegador" vira o botão principal. */
export function LandingDownload({ align = "center" }: { align?: "center" | "start" }) {
  const [choice, setChoice] = useState<DesktopDownloadChoice | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = detectDesktopPlatform(nav.userAgentData?.platform ?? navigator.platform ?? "", navigator.userAgent);
    if (!platform) return;
    api<{ downloadUrl?: string; linuxDownloadUrl?: string | null }>("/api/desktop/manifest")
      .then((manifest) => { if (active) setChoice(desktopDownloadOptions(manifest, platform)); })
      .catch(() => undefined /* sem versão publicada ou backend fora: fica só o navegador */);
    return () => { active = false; };
  }, []);

  const label = choice?.recommended === "linux" ? "Baixar para Linux" : "Baixar para Windows";
  return (
    <div className={`flex flex-wrap gap-3 ${align === "center" ? "justify-center" : "justify-start"}`}>
      {choice && (
        <button type="button" className={primary} onClick={() => setOpen(true)}>
          <RiDownloadFill className="h-5 w-5" aria-hidden />{label}
        </button>
      )}
      <a href={enterUrl()} className={choice ? secondary : primary}>
        <RiGlobalFill className="h-5 w-5" aria-hidden />Abrir no navegador
      </a>
      {choice && <DesktopDownloadDialog open={open} onClose={() => setOpen(false)} choice={choice} />}
    </div>
  );
}

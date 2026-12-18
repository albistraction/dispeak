"use client";

import { RiDownloadFill } from "@remixicon/react";
import { useEffect, useState } from "react";
import { api } from "../api-client";
import { DesktopDownloadDialog } from "../workspace-client/desktop-download-dialog";
import { desktopDownloadOptions, detectDesktopPlatform, type DesktopDownloadChoice } from "../workspace-client/desktop-version";
import { enterUrl } from "./landing-route";

const primary = "inline-flex h-12 select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-brand-600 px-6 text-base font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_4px_12px_-6px_color-mix(in_oklab,var(--color-brand-700)_45%,transparent)] transition-[background-color,transform] duration-100 ease-out hover:bg-brand-700 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";
const link = "inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-1 text-base font-semibold text-stone-900 underline decoration-stone-300 underline-offset-4 transition-[text-decoration-color] duration-160 hover:decoration-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-stone-50 dark:decoration-stone-600 dark:hover:decoration-stone-50";

/* Entrada da landing: um botão principal só. Em Windows ou Linux com versão publicada no manifesto (o mesmo do botão da
   barra de servidores), o principal é baixar e o navegador vira link; sem isso, "Abrir no navegador" é o principal. */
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
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-3 ${align === "center" ? "justify-center" : "justify-start"}`}>
      {choice ? (
        <>
          <button type="button" className={primary} onClick={() => setOpen(true)}>
            <RiDownloadFill className="h-5 w-5" aria-hidden />{label}
          </button>
          <a href={enterUrl()} className={link}>ou abrir no navegador</a>
          <DesktopDownloadDialog open={open} onClose={() => setOpen(false)} choice={choice} />
        </>
      ) : (
        <a href={enterUrl()} className={primary}>Abrir no navegador</a>
      )}
    </div>
  );
}
